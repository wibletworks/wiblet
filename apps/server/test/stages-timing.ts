// Measures the waits that 08a-stages.md sets a budget for, over HTTP, with the real programs, database and stages. Prints a table. Not a test: run it on purpose.
// No browser, so it can’t say how long typing takes. It uses and removes the copy of browser/setup.check.ts, so don’t run the two at once.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Agent, request } from 'node:http';
import { cpus, loadavg, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { compose, freePort } from '../src/checkout.ts';
import { readInstallation } from '../src/installation.ts';
import type { StageId } from '../src/releases/stages.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url)), dir = join(root, '.wiblet-local/setup-check/'), tool = join(root, 'apps/server/src/wiblet.ts');
const STAGES: StageId[] = ['dev', 'test', 'production'], LABEL = { dev: 'Development', test: 'Test site', production: 'Production' };
const MODES = { publish: 2, cold: 2, many: 300, weight: 0 }, mode = process.argv[2] as keyof typeof MODES, ROUNDS = Number(process.argv[3] ?? 50);
if (!Object.hasOwn(MODES, mode) || !Number.isInteger(ROUNDS) || ROUNDS < 1) { console.error(`Say one of ${Object.keys(MODES).join(', ')}, and how many rounds if not 50.`); process.exit(1); }
const work = mkdtempSync(join(tmpdir(), 'wiblet-timing-'));

const found = new Map<string, { budget: number | null; ms: number[] }>();
const note = (what: string, budget: number | null, ms: number) => { found.get(what)?.ms.push(ms) ?? found.set(what, { budget, ms: [ms] }); };
const shown = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`;
/** As browser/timing.ts counts it. */
const at = (sorted: number[], part: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))]!;

try { if (mode === 'weight') await weight(); else await timed(); } finally { rmSync(work, { recursive: true, force: true }); }

/** What each page of the two example projects weighs, as visitors get it with the content each brings to try its pages with. */
async function weight() {
  console.log('| Template | Pages | HTML with its styles | Scripts | Pictures on one page |\n| --- | --- | --- | --- | --- |');
  for (const name of ['gallery', 'quarry-steps']) {
    const out = join(work, name); await promisify(execFile)('node', [tool, 'build', join(root, 'projects', name), out], { cwd: root });
    const files = readdirSync(out, { recursive: true, encoding: 'utf8' }), pages = files.filter(f => f.endsWith('.html')).map(f => readFileSync(join(out, f), 'utf8'));
    // A build writes pictures into its pages. Visitors get each as a file, named by the SHA-256 of its bytes.
    const INSIDE = /data:image\/[\w+.-]+;base64,[A-Za-z0-9+/=]+/g, html = pages.map(p => Buffer.byteLength(p.replace(INSIDE, `/media/${'0'.repeat(64)}.svg`)));
    const pictures = pages.map(p => [...new Set(p.match(INSIDE) ?? [])].reduce((n, d) => n + Buffer.from(d.slice(d.indexOf(',') + 1), 'base64').length, 0)), scripts = pages.reduce((n, p) => n + [...p.matchAll(/<script\b|\son[a-z]+\s*=|javascript:/gi)].length, 0);
    const kb = (all: number[]) => `${(Math.min(...all) / 1000).toFixed(1)} to ${(Math.max(...all) / 1000).toFixed(1)} KB`;
    console.log(`| \`projects/${name}\` | ${pages.length} | ${kb(html)} | ${scripts} | ${kb(pictures)} |`);
  }
}

async function timed() {
  const ports = { PORT: await freePort(), COPIES_PORT: await freePort(), DEV_PORT: await freePort(), SITE_PORT: await freePort(), PRODUCTION_PORT: await freePort() };
  const env = { ...process.env, WIBLET_LOCAL_COPY: '1', ...Object.fromEntries(Object.entries(ports).map(([k, v]) => [k, String(v)])) }, here = `http://127.0.0.1:${ports.PORT}`;
  const site = { dev: `http://127.0.0.1:${ports.DEV_PORT}`, test: `http://127.0.0.1:${ports.SITE_PORT}`, production: `http://127.0.0.1:${ports.PRODUCTION_PORT}` };
  const wiblet = async (...args: string[]) => (await promisify(execFile)('node', [tool, ...args], { cwd: root, env, maxBuffer: 1e8 })).stdout;
  async function program(ready: string, ...args: string[]): Promise<ChildProcess> {
    const child = spawn('node', [tool, ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
    let said = ''; await new Promise<void>((ok, no) => { child.stdout!.on('data', d => { if ((said += d).includes(ready)) ok(); }); child.once('exit', code => no(new Error(`${args.join(' ')} ended with ${code}`))); });
    return child;
  }
  const end = async (child?: ChildProcess) => { if (!child || child.exitCode !== null || child.signalCode) return; const gone = once(child, 'exit'); child.kill('SIGINT'); await gone; };
  /** Only this copy, which nothing else uses. */
  const wipe = () => { const old = readInstallation<any>(dir); if (old) compose(old, 'down', '--volumes'); rmSync(dir, { recursive: true, force: true }); };

  let keep = new Agent({ keepAlive: true }), cookie = '';
  interface Got { status: number; text: string; release: string; cookies: string[]; location: string }
  const http = (url: string, { cookie: mine = '', body, agent = keep }: { cookie?: string; body?: object; agent?: Agent | false } = {}) => new Promise<Got>((ok, no) => {
    const text = body && JSON.stringify(body), { origin } = new URL(url);
    const req = request(url, { agent, method: text ? 'POST' : 'GET', headers: { ...(mine ? { cookie: mine } : {}), ...(text ? { origin, 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}) } }, res => {
      const got: Buffer[] = []; res.on('data', c => got.push(c)).on('end', () => ok({ status: res.statusCode!, text: Buffer.concat(got).toString(), release: String(res.headers['x-wiblet-release'] ?? ''), cookies: res.headers['set-cookie'] ?? [], location: res.headers.location ?? '' }));
    }).on('error', no); req.end(text);
  });
  const api = async (path: string, body?: object) => { const r = await http(here + path, { cookie, ...(body ? { body } : {}) }); if (r.status >= 300) throw new Error(`${path} answered ${r.status}: ${r.text.slice(0, 300)}`); return { ...r, json: JSON.parse(r.text || 'null') }; };
  const ask = async (name: string, body: object = {}) => (await api(`/api/release/${name}`, body)).json;
  const must = (r: { status: string }, status: string) => { if (r.status !== status) throw new Error(JSON.stringify(r).slice(0, 600)); return r as any; };

  /** What lets this person look at a private stage, for the release that is live there now. */
  const enter = async (s: StageId) => { if (s === 'production') return ''; const { url } = await ask('visit', { destinationId: s }), r = await http(url); if (r.status !== 303) throw new Error(`${s} let nobody in: ${r.status}`); return r.cookies[0]!.split(';')[0]!; };
  const intent = (c: any) => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: c.destination.id, expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
  const copy = async (r: { status: string }) => (await ask('candidate', { candidateId: must(r, 'frozen').candidateId })).candidate;
  const serving = async (s: StageId) => (await ask('compare', { destinationId: s })).serving;
  const freeze = async (s: StageId, generation: number, changes: object[], more: object = {}) => copy(await ask('freeze', { operationId: randomUUID(), destinationId: s, expectedGeneration: generation, note: '', changes, ...more }));
  const checked = async (c: any): Promise<string[]> => { await ask('check', { candidateId: c.id, generation: c.base.generation + 1 }); const { candidate } = await ask('candidate', { candidateId: c.id }); if (candidate.activation.check.state !== 'matched') throw new Error(`${candidate.activation.releaseId}: ${JSON.stringify(candidate.activation.check).slice(0, 600)}`); return candidate.activation.check.pages.map((p: any) => p.path); };
  const publish = async (c: any) => { must(await ask('approve', intent(c)), 'applied'); must(await ask('activate', intent(c)), 'applied'); return checked(c); };
  async function save(id: string, change: object) {
    const { draft } = (await api(`/api/exhibitions/${id}/draft`)).json;
    must((await api(`/api/exhibitions/${id}/draft`, { draftId: id, operationId: randomUUID(), baseRevision: draft.revision, body: { ...draft.body, ...change } })).json, 'saved');
  }
  const bring = async (from: StageId, to: StageId) => { const b = await ask('between', { from, to }); return copy(await ask('bring', { operationId: randomUUID(), from, to, releaseId: b.from.releaseId, expectedGeneration: b.to.generation, choices: [], drops: b.drops.map((d: any) => d.fieldId), removes: [], note: '' })); };

  let server: ChildProcess | undefined, sites: ChildProcess | undefined;
  const load = loadavg()[0]!, began = Date.now();
  wipe();
  try {
    server = await program('/workbench/', 'start');
    const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
    await api('/api/claim', { code: /^\S+/.exec(await wiblet('claim'))![0], ...ada });
    cookie = (await api('/api/auth/sign-in/email', { email: ada.email, password: ada.password })).cookies.map(c => c.split(';')[0]).join('; ');
    const gallery = join(root, 'projects/gallery'), size = MODES[mode], pictures = ['kite-field', 'lamp-window', 'stacked-bowls'];
    await wiblet('import', gallery);
    writeFileSync(join(work, 'content.json'), JSON.stringify({ format: 1, site: 'ninefold-yard', entries: Array.from({ length: size }, (_, n) => ({ from: `post/${n}`, fields: { title: `Exhibition ${n}`, artist: 'iris-calloway', opens: '2027-03-06', closes: '2027-05-16', room: `Room ${n % 9}`, cover: { asset: pictures[n % 3], alt: 'An invented drawing.' }, summary: `What there is to see in number ${n}. `.repeat(20).trim() } })) }));
    await wiblet('add-content', work, / ([0-9a-f]{8})\s*$/.exec(await wiblet('add-content', work))![1]!);
    await wiblet('stages', 'solo');
    sites = await program('Whole copies', 'site', 'all');

    const asked = performance.now(), { differences } = await ask('compare', { destinationId: 'test' }); note(`Listing what was never published, ${size} exhibitions`, null, performance.now() - asked);
    const all = differences.map((d: any) => ({ recordId: d.recordId, fieldId: d.fieldId, value: d.draft })), one = all.find((c: any) => c.value === 'Exhibition 0').recordId as string, page = `/exhibitions/${one}`;
    // Whole exhibitions only, and no more than one request may hold.
    const ids = [...new Set<string>(all.map((c: any) => c.recordId))];
    for (let n = 0; n < ids.length; n += 100) { const some = new Set(ids.slice(n, n + 100)); await publish(await freeze('test', (await serving('test')).generation, all.filter((c: any) => some.has(c.recordId)))); }
    const first = async (s: StageId) => { const since = performance.now(), c = await bring('test', s); note(`Making the copy that brings all of Test site to an empty stage, ${size} exhibitions`, null, performance.now() - since); return publish(c); };
    const addresses = (await first('production')).filter(p => !p.startsWith('/media/')); await first('dev');
    const with_ = `, ${size} exhibitions`;
    if (addresses.length < size + 2) throw new Error(`only ${addresses.length} pages`);
    console.error(`# ready after ${Math.round((Date.now() - began) / 1000)} s, with ${addresses.length} pages on each stage`);

    if (mode !== 'cold') {
      const now: { [s in StageId]?: number } = {};
      /** One change to one title, made and published by someone who may do it alone. */
      const round = async (s: StageId, words: string, every: boolean) => {
        const generation = now[s] ??= (await serving(s)).generation, had = await enter(s); now[s]!++;
        await save(one, { title: words });
        const press = performance.now(), c = await freeze(s, generation, [{ recordId: one, fieldId: 'title', value: words }]);
        must(await ask('approve', intent(c)), 'applied');
        const began = performance.now(), sent = ask('activate', intent(c)), where = `${LABEL[s]}${with_}`; sent.catch(() => {}); // Awaited below. Until then a failure mustn’t end the program before it has cleaned up.
        const visitor = async () => {
          let mine = had;
          for (;;) {
            const r = await http(site[s] + page, { cookie: mine });
            if (r.text.includes(`>${words}<`)) return { release: r.release, mine };
            // A visit is for one release, so whoever looks at a private stage opens it again from Wiblet.
            if (r.status === 401) mine = await enter(s); else await pause(2);
          }
        };
        const seen = visitor().then(r => { const now = performance.now(); note(`Publish to a visitor getting it, ${where}`, 250, now - began); note(`The whole press for someone alone, to a visitor getting it, ${where}`, null, now - press); return r; }); seen.catch(() => {});
        if (every) {
          const { release: its, mine } = await seen, left = [...addresses];
          await Promise.all(Array.from({ length: 24 }, async () => { for (let path; (path = left.shift());) for (;;) { const r = await http(site[s] + path, { cookie: mine }); if (r.status === 200 && r.release === its) break; await pause(2); } }));
          note(`Publish to every page giving the new release, ${where}`, 1000, performance.now() - began);
          must(await sent, 'applied');
        } else { must(await sent, 'applied'); await checked(c); note(`Publish to published and checked, ${where}`, 1000, performance.now() - began); await seen; }
      };
      const on: StageId[] = mode === 'publish' ? ['production', 'test', 'dev'] : ['production'];
      for (let n = 0; n < ROUNDS; n++) for (const s of on) await round(s, `Round ${n} on ${s}`, false);
      for (let n = 0; n < ROUNDS; n++) for (const s of on.slice(0, 2)) await round(s, `Every page, round ${n} on ${s}`, true);
    }
    if (mode === 'cold') {
      const mine = { production: '', test: await enter('test') }, words = '>Exhibition 0<';
      await end(server); await end(sites); // The database stops with the server.
      for (let n = 0; n < ROUNDS; n++) for (const s of ['production', 'test'] as const) {
        sites = await program('It keeps serving', 'site', s); keep.destroy(); keep = new Agent({ keepAlive: true });
        const first = performance.now(), r = await http(site[s] + page, { cookie: mine[s] }), got = performance.now();
        if (!r.text.includes(words)) throw new Error(`${s} gave ${r.status}`);
        note(`First page from ${LABEL[s]} just started, management stopped`, 50, got - first);
        for (let again = 0; again < 4; again++) { const since = performance.now(); await http(site[s] + page, { cookie: mine[s] }); note(`The same page again, ${LABEL[s]}`, 5, performance.now() - since); }
        await end(sites);
      }
    } else {
      const shows = async (what: string) => { for (let n = 0; n < ROUNDS; n++) { const since = performance.now(); must({ status: (await ask('between', { from: 'test', to: 'production' })) ? 'shown' : 'nothing' }, 'shown'); note(`What would go from Test site to Production, ${what}${with_}`, size > 2 ? 2000 : 500, performance.now() - since); } };
      const change = async (s: StageId, fieldId: string, value: string, more = {}) => { await save(one, { [fieldId]: value }); await publish(await freeze(s, (await serving(s)).generation, [{ recordId: one, fieldId, value }], more)); };
      await publish(await bringAll('production', 'test')); await change('test', 'opens', '2027-03-07'); await change('production', 'closes', '2027-05-17');
      await shows('a change on each');
      // The worked example: Test has a new page design, and every field is tried in both.
      const next = join(work, 'next'); cpSync(gallery, next, { recursive: true });
      const file = join(next, 'template/components/page.ts'), code = readFileSync(file, 'utf8'); writeFileSync(file, code.replace('</title>', '</title><meta name="edition" content="second">'));
      await wiblet('update', next, / ([0-9a-f]{8})\s*$/.exec(await wiblet('update', next))![1]!);
      const { design } = await ask('compare', { destinationId: 'test' });
      await publish(await freeze('test', (await serving('test')).generation, [], { design: design.next }));
      const b = await ask('between', { from: 'test', to: 'production' }); if (b.design?.verdict !== 'goes' || b.kept.length !== 1 || b.goes.length !== 1) throw new Error(JSON.stringify(b).slice(0, 600));
      await shows('and a new page design');
    }
  } finally { await end(sites).catch(() => {}); await end(server).catch(() => {}); wipe(); }

  /** The source’s side of every line, so both begin with the same. */
  async function bringAll(from: StageId, to: StageId) {
    const b = await ask('between', { from, to }), choices = [...b.kept, ...b.choose].map((l: any) => ({ recordId: l.recordId, fieldId: l.fieldId, take: 'source' }));
    return copy(await ask('bring', { operationId: randomUUID(), from, to, releaseId: b.from.releaseId, expectedGeneration: b.to.generation, choices, drops: [], removes: [], note: '' }));
  }
  console.log(`${new Date().toISOString().slice(0, 10)}, ${cpus().length} × ${cpus()[0]?.model.trim() || 'unnamed processor'}, ${Math.round(totalmem() / 2 ** 30)} GB, ${process.platform} ${release()}, Node ${process.version}. Load before it ${load.toFixed(1)}. Took ${Math.round((Date.now() - began) / 1000)} s\n\n| Wait | Times | Middle | 95th | Longest | Budget, 95th | |\n| --- | --- | --- | --- | --- | --- | --- |`);
  for (const [what, { budget, ms }] of found) { const sorted = ms.toSorted((a, b) => a - b), p = at(sorted, 0.95); console.log(`| ${what} | ${ms.length} | ${shown(at(sorted, 0.5))} | ${shown(p)} | ${shown(sorted.at(-1)!)} | ${budget === null ? 'none' : `${budget} ms`} | ${budget === null ? '' : p <= budget ? 'Kept' : '**Missed**'} |`); }
}
