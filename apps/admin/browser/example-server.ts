import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { Body, DrawnCollection } from '../src/contracts.ts';
import { brandFile } from '../src/brand/files.ts';
import { same } from '../src/json.ts';
import { PAGE } from '../src/site.ts';
import type { Collection, LastChange } from '../connected/connection.ts';
import { SITE_CODE, siteCodePage } from '../connected/site-code/page.ts';
import { everything, type Template } from '../connected/site-code/template.ts';
import { exampleSite, type ExampleSite } from '../test/example-site.ts';
import { addressed, gallery, quarry } from '../test/example-template.ts';

/**
 * TRANSPORT DOUBLE. The real screens of an installation, with one of this repository’s projects just imported, before a server
 * that is only this file: one person, in memory, with none of the real one’s rules on who may do what.
 */
export interface Stand extends ExampleSite {
  url: string;
  /** What visitors have. */
  published: { [id: string]: Body };
  /** More stages than Test site, by their IDs, each with what it has. None unless a check adds some. */
  stages: { [id: string]: { label: string; private?: boolean; published: { [id: string]: Body } } };
  /** The next request that starts with `METHOD /path` answers this, or isn’t answered at all, once or until taken away. */
  says: { [request: string]: number | [said: unknown, status: number] | 'lost' | 'done, then lost' };
  posts: { path: string; body: any }[];
  /** Holds every answer back that starts with this, until it is let go. */
  held: { path: string; until: Promise<void> } | null;
  /** The one place where this person takes part, when it isn’t all of them. */
  only: string | null;
  /** A stage that can’t say which copies wait there. */
  silent: string | null;
  /** Copies that wait for someone, as the server lists them, for Test site unless `on` says another stage. */
  waiting: { on?: string; [k: string]: unknown }[];
  /** The site’s project says nothing of entries. */
  none: boolean;
  /** The site’s code has a newer page design than any stage serves. */
  redesigned: boolean;
  /** When each entry last changed, by its ID, and who did it. */
  last: { [id: string]: LastChange };
  /** This person owns the site, so the settings of its collections are theirs. */
  owns: boolean;
  /** Nobody publishes yet and this person owns the installation, as right after a site came in. */
  fresh: boolean;
  /** Which release is served, counted up when something goes out. */
  generation: number;
  /** What the site’s code asks for of collections that an owner made. */
  draws: DrawnCollection[];
  /** What an owner’s change to the collections does here, for a check of that screen. Without it this person owns nothing. */
  change: ((change: any, operationId: string) => object) | null;
  /** Collections that an owner put away. What is in their entries, and in a field that was put away, is left out of `content` meanwhile. */
  away: Collection[];
  /** What their entries were called, for a list of changes. */
  called: { [id: string]: string };
  /** What the installation says is there on Test beside the drafts: ../connected/test-tools.ts. */
  tools: object | null;
  /** What else is answered here, by its path, for a check that brings its own replies. */
  on: { [path: string]: (body: any) => object };
  begin(): void;
  stop(): void;
}
const jo = { id: 'u-jo', name: 'Jo Example', email: 'jo@example.test' }, place = { id: 'test', label: 'Test site', url: 'http://127.0.0.1:4322', may: ['prepare', 'approve', 'publish'], alone: true };

export async function stand(name: string): Promise<Stand> {
  const files = fileURLToPath(new URL('.', import.meta.url)), first = exampleSite(name), template = (name === 'gallery' ? gallery : quarry) as unknown as Template;
  const bundle = (entry: string, more: object) => build({ entryPoints: [entry], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning', ...more });
  const app = await bundle(`${files}../connected/installed.tsx`, {}), site = (await bundle(first.template, { plugins: [{ name: 'own-files', setup: (b: any) => b.onLoad({ filter: /\.(woff|svg)$/ }, ({ path }: { path: string }) => ({ contents: addressed(path), loader: 'js' })) }] })).outputFiles[0]!.contents;
  const behind = await siteCodePage(build);
  const here: Stand = { ...first, url: '', published: {}, stages: {}, says: {}, posts: [], held: null, only: null, silent: null, waiting: [], none: false, redesigned: false, last: {}, owns: false, fresh: false, generation: 1, draws: [], change: null, away: [], called: {}, tools: null, on: {}, begin, stop: () => {} };
  let made: Map<string, string>, asked: Map<string, number>;
  function begin() { Object.assign(here, structuredClone(first), { stages: {}, says: {}, posts: [], held: null, only: null, silent: null, waiting: [], none: false, redesigned: false, last: {}, owns: false, fresh: false, generation: 1, draws: [], change: null, away: [], called: {}, tools: null, on: {} }); here.published = Object.fromEntries(Object.entries(here.content.entries).map(([id, e]) => [id, structuredClone(e.body)])); made = new Map(); asked = new Map(); }
  begin();
  const touch = () => { here.content.mark = String(Number(here.content.mark) + 1); };
  const kind = (id: string) => here.collections.find(c => c.id === here.content.entries[id]?.collection), pages = here.collections.find(c => c.part === 'pages');
  const taken = (path: unknown, except?: string) => !!path && Object.entries(here.content.entries).some(([id, e]) => id !== except && e.collection === pages?.id && e.body[PAGE.path] === path);
  const placeOf = (id: string) => ({ ...place, id, label: here.stages[id]!.label, private: !!here.stages[id]!.private }), servedBy = (id: string) => here.stages[id]?.published ?? here.published;
  const listOf = (collection: string) => Object.entries(here.content.entries).filter(([, e]) => e.collection === collection).map(([id, e]) => ({ id, title: String(e.body[kind(id)!.nameField ?? ''] ?? '') }));

  const reply = (method: string, path: string, query: URLSearchParams, body: any): [unknown, number?] => {
    const { entries } = here.content, main = here.collections.find(c => c.main)!.id;
    const draft = /^\/api\/exhibitions\/([\w-]+)\/draft$/.exec(path)?.[1], choices = /^\/api\/exhibitions\/[\w-]+\/choices\/(\w+)$/.exec(path)?.[1], picture = /^\/api\/pictures\/([\w-]+)$/.exec(path)?.[1];
    const list = path === '/api/exhibitions' ? main : /^\/api\/collections\/([\w-]+)\/entries$/.exec(path)?.[1], release = /^\/api\/release\/([\w-]+)$/.exec(path)?.[1], lately = /^\/api\/collections\/([\w-]+)\/changes$/.exec(path)?.[1];
    if (path === '/api/auth/get-session') return [{ session: {}, user: jo }];
    if (path === '/api/setup') return [{ claimed: true }];
    /** Nobody has turned publishing on yet. */
    if (path === '/api/settings' && here.fresh) return [{ status: 'ok', destinations: [] }];
    if (path === '/api/installation') return [{ owner: here.fresh, ...(here.fresh ? { collections: here.collections.map(({ id, label, plural }) => ({ id, label, plural, entries: listOf(id).length })), plugins: [] } : {}), site: { id: here.id, name: here.name, digest: 'example', ...(here.draws.length ? { draws: here.draws } : {}) }, tool: 'pnpm wiblet', ...(here.tools ? { testTools: here.tools } : {}) }];
    if (method === 'POST' && here.on[path]) return [here.on[path]!(body)];
    if (path === '/api/schema' && method === 'POST') return [here.change?.(body.change, body.operationId) ?? { status: 'denied' }];
    const seen = here.none ? here.collections.map(c => c.main && !Object.values(entries).some(e => e.collection === c.id) ? { ...c, unused: true } : c) : here.collections;
    if (path === '/api/schema') return [{ mayChange: here.owns || !!here.change, mark: here.change ? JSON.stringify([here.collections, here.away]) : '1', ...(here.away.length ? { away: here.away } : {}), collections: here.owns ? seen.map(c => ({ owner: 'project', revision: 1, ...c })) : seen }];
    if (path === '/api/site') return [query.get('mark') === here.content.mark ? { mark: here.content.mark } : { mayChange: Object.keys(entries), ...here.content }];
    if (picture) return here.pictures[picture] ? [here.pictures[picture]] : [{}, 404];
    if (choices) return here.lists[choices] ? [{ status: 'ok', choices: here.lists[choices] }] : [{ status: 'ok', choices: Object.values(here.pictures).map(({ id, ...p }) => ({ value: id, ...p })) }];
    if (draft && !entries[draft]) return [{ status: 'missing' }];
    if (draft && method === 'GET') return [{ status: 'ok', draft: { draftId: draft, revision: entries[draft]!.revision, body: entries[draft]!.body, readOnly: [] } }];
    if (draft) {
      const e = entries[draft]!, before = asked.get(body.operationId);
      if (before !== undefined) return [{ status: 'saved', revision: before }];
      if (body.baseRevision !== e.revision) return [{ status: 'stale' }];
      if (taken(body.body[PAGE.path], draft)) return [{ status: 'invalid', issues: { [PAGE.path]: 'Another page has this address already.' } }];
      if (!same(e.body, body.body)) { e.body = body.body; e.revision++; touch(); }
      asked.set(body.operationId, e.revision);
      return [{ status: 'saved', revision: e.revision }];
    }
    if (lately) return [{ changes: Object.fromEntries(Object.entries(here.last).filter(([id]) => entries[id]?.collection === lately)) }];
    if (path.endsWith('/uses')) { const id = path.split('/').at(-2)!; return [{ uses: Object.entries(entries).flatMap(([from, e]) => Object.entries(e.body).filter(([, v]) => v === id).map(([field]) => ({ id: from, collection: e.collection, field, title: String(e.body[kind(from)?.nameField ?? ''] ?? '') }))) }]; }
    if (list && method === 'GET') return [{ entries: listOf(list) }];
    if (list) {
      const before = made.get(body.operationId), c = here.collections.find(c => c.id === list)!;
      if (before) return [{ id: before, title: body.title }];
      if (taken(body.values?.[PAGE.path])) return [{ error: 'address' }, 422];
      const id = `new-${made.size + 1}`;
      made.set(body.operationId, id); entries[id] = { collection: list, revision: 1, body: { ...Object.fromEntries(c.fields.map(f => [f.id, null])), [c.nameField!]: body.title, ...body.values } }; touch();
      return [{ id, title: body.title }, 201];
    }
    if (release === 'destinations') return here.fresh ? [[]] : [[place, ...Object.keys(here.stages).map(placeOf)].filter(p => !here.only || p.id === here.only)];
    if (release === 'waiting') return here.silent === body.destinationId ? [{}, 500] : [{ copies: here.waiting.filter(c => (c.on ?? 'test') === body.destinationId) }];
    /** As if every field but one called Lender were on the pages. */
    if (release === 'still') {
      const fields = body.field ? [body.field] : [...here.collections, ...here.away].flatMap(c => [...c.fields, ...c.away ?? []]).filter(f => f.target === body.collection).map(f => f.id);
      return [{ stages: [place, ...Object.keys(here.stages).map(placeOf)].map(destination => { const on = Object.entries(servedBy(destination.id)).filter(([id, b]) => kind(id)?.main && fields.some(f => f !== 'lender' && b[f])).map(([, b]) => String(b[here.collections.find(c => c.main)!.nameField!])); return { destination, count: on.length, titles: on.sort().slice(0, 5) }; }) }];
    }
    if (release === 'served') return [{ served: [place, ...Object.keys(here.stages).map(placeOf)].filter(p => servedBy(p.id)[body.recordId]).map(p => ({ destination: p, releaseId: 'r-1', activatedAt: '2027-01-02T10:00:00Z', check: 'matched', body: servedBy(p.id)[body.recordId] })) }];
    if (release === 'served-page') { const all = everything(template, here.collections, { entries: Object.fromEntries(Object.entries(servedBy(body.destinationId)).map(([id, body]) => [id, { collection: kind(id)!.id, revision: 1, body }])) }); return [{ html: template.render({ path: body.path, records: all.records, purpose: 'public' as 'preview', look: (_, v) => here.pictures[v] ?? { label: v }, ...all.at(body.path) }).html }]; }
    if (release === 'compare') {
      const published = servedBy(body.destinationId), destination = here.stages[body.destinationId] ? placeOf(body.destinationId) : place;
      const linked = new Set(Object.values(entries).flatMap(e => Object.values(e.body)).filter(v => typeof v === 'string')), name = (id: string) => kind(id)!.nameField ?? '', code = (id: string) => here.draws.find(d => d.id === kind(id)?.id);
      // One that the site’s code draws goes out with what that asks for, and what nothing leads to doesn’t go out.
      const out = (id: string, f: string) => kind(id)?.main || kind(id)?.part ? true : code(id) ? f === name(id) || code(id)!.fields.some(x => x.id === f) && kind(id)!.fields.some(x => x.id === f && x.shared !== false) : linked.has(id);
      const differences = Object.entries(entries).flatMap(([id, e]) => Object.keys(e.body).filter(f => out(id, f) && !same(e.body[f], published[id]?.[f] ?? null)).map(fieldId => ({ recordId: id, recordTitle: String(e.body[name(id)] ?? ''), ...(code(id) ? { kind: kind(id)!.label, drawn: name(id) } : {}), fieldId, live: published[id]?.[fieldId] ?? null, draft: e.body[fieldId] })));
      const gone = here.collections.find(c => c.main)!.away ?? [];
      for (const [id, body] of Object.entries(published)) for (const f of gone) if (kind(id)?.main && body[f.id]) differences.push({ recordId: id, recordTitle: String(body[kind(id)!.nameField!] ?? ''), fieldId: f.id, live: body[f.id]!, draft: null, away: true, mine: true } as never);
      return [{ destination, serving: { releaseId: `r-${here.generation}`, generation: here.generation }, differences, blockers: [], fields: gone.map(f => ({ ...f, options: [] })), names: Object.fromEntries(gone.filter(f => f.target).map(f => [f.id, here.called])), records: published, ...(here.redesigned ? { design: { live: 'd-1', next: 'd-2' } } : {}) }];
    }
    return [{}, 404];
  };
  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const { pathname, searchParams } = new URL(req.url!, 'http://stand-in'), send = (type: string, body: string | Uint8Array, status = 200) => void res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(body), ext = /^\/a\.(js|css)$/.exec(pathname)?.[1];
    if (ext) return send(ext === 'js' ? 'text/javascript' : 'text/css', app.outputFiles.find(f => f.path.endsWith(`.${ext}`))!.contents);
    if (pathname === '/workbench/site/example.js') return send('text/plain', site);
    if (pathname === SITE_CODE) return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': behind.policy }).end(behind.html);
    if (pathname === '/') return send('text/html; charset=utf-8', '<!doctype html><html lang="en"><title>Wiblet</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><link rel="icon" href="data:,"><div id="root"></div><script type="module" src="/a.js"></script></html>');
    const mark = req.method === 'GET' && brandFile(pathname); if (mark) return send(mark.type, mark.bytes);
    let text = ''; for await (const c of req) text += c;
    const body = text ? JSON.parse(text) : undefined, now = here.says[`${req.method} ${pathname}`];
    if (req.method === 'POST') here.posts.push({ path: pathname, body });
    if (here.held && pathname.startsWith(here.held.path)) await here.held.until;
    if (now === 'lost') return void res.destroy();
    if (typeof now === 'number') return send('application/json', '{}', now);
    if (Array.isArray(now)) return send('application/json', JSON.stringify(now[0]), now[1]);
    const [said, status] = reply(req.method!, pathname, searchParams, body);
    if (now) return void res.destroy();
    send('application/json', JSON.stringify(said), status);
  };
  const server = createServer((req, res) => { answer(req, res).catch(error => { console.error(error); res.destroy(); }); });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  here.url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  here.stop = () => { server.closeAllConnections(); server.close(); };
  return here;
}
