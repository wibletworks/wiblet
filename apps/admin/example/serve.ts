import { createServer, type IncomingMessage } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { brandFile } from '../src/brand/files.ts';
import { served, unfinished } from './fixture.ts';
import { MemoryDrafts } from './memory-drafts.ts';
import { MemoryReleases } from './memory-releases.ts';

/** Local example only: memory storage, invented people, no sign-in. Never use this as a server. */
export async function start(port = 4310) {
  const here = (name: string) => fileURLToPath(new URL(name, import.meta.url));
  const out = await build({ entryPoints: [here('app.tsx')], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const page = await readFile(here('index.html'));

  let db: MemoryDrafts, releases: MemoryReleases, actor = 'Jo';
  const reset = async () => {
    db = new MemoryDrafts(served);
    for (const [n, w] of unfinished.entries()) await edit(w.actor, w.recordId, w.fieldId, w.value, `seed-${n}`);
    releases = new MemoryReleases(db, served); actor = 'Jo';
    releases.destination.url = siteUrl();
    // An open question about the cover. It must not hold up a date.
    releases.threads = [{ id: 'q-1', recordId: 'tides', fieldId: 'cover', message: 'Kit asked: can we keep the whole drawing visible on a phone?' }];
  };
  const edit = (actor: string, draftId: string, fieldId: string, value: unknown, operationId: string) => {
    const { revision, body } = db.current(draftId);
    return db.as(actor).save({ draftId, operationId, baseRevision: revision, body: { ...body, [fieldId]: value as string } });
  };

  // The isolated test site: its own port and origin, finished pages only, no way back to drafts or this admin.
  const site = createServer((req, res) => {
    const html = req.method === 'GET' ? releases.visit(new URL(req.url!, 'http://site').pathname) : null;
    res.writeHead(html ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }).end(html ?? 'Not found');
  });
  await new Promise<void>(ok => site.listen(port ? port + 1 : 0, '127.0.0.1', ok));
  const siteUrl = () => `http://127.0.0.1:${(site.address() as { port: number }).port}/`;
  await reset();

  const json = async (req: IncomingMessage) => {
    let text = '';
    for await (const chunk of req) if ((text += chunk).length > 200_000) throw new Error('Too large');
    return JSON.parse(text || '{}');
  };
  const origin = () => `127.0.0.1:${(server.address() as { port: number }).port}`;
  const server = createServer(async (req, res) => {
    const send = (type: string, body: string | Uint8Array, code = 200) => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' }).end(body);
    };
    const reply = (value: unknown) => send('application/json', JSON.stringify(value));
    try {
      // Another site open in the same browser must not be able to drive this one.
      if (req.headers.host !== origin() || (req.headers.origin && req.headers.origin !== `http://${origin()}`)) return send('text/plain', 'Refused', 403);
      const { pathname } = new URL(req.url!, `http://${origin()}`);
      if (req.method === 'GET') {
        if (pathname === '/') return send('text/html; charset=utf-8', page);
        if (pathname === '/app.js') return send('text/javascript; charset=utf-8', file('.js'));
        const mark = brandFile(pathname); if (mark) return send(mark.type, mark.bytes);
        if (pathname === '/app.css') return send('text/css; charset=utf-8', file('.css'));
        return send('text/plain', 'Not found', 404);
      }
      if (req.headers['content-type'] !== 'application/json') return send('text/plain', 'Refused', 415);
      const body = await json(req);
      const person = db.as(actor), release = releases.as(actor);
      switch (pathname) {
        case '/api/draft/read': return reply(await person.read(String(body.draftId)));
        case '/api/draft/save': return reply(await person.save(body));
        case '/api/served': return reply([releases.served(String(body.recordId))]);
        case '/api/records': return reply(body.candidateId ? releases.records(body.candidateId, body.side) : Object.fromEntries(Object.keys(served).map(id => [id, releases.served(id).body])));
        case '/api/me': return reply({ name: actor, role: releases.reviewers.has(actor) ? 'Reviewer and publisher' : 'Editor' });
        case '/api/release/compare': return reply(await release.compare(body));
        case '/api/release/freeze': return reply(await release.freeze(body));
        case '/api/release/candidate': return reply(await release.candidate(String(body.candidateId)));
        case '/api/release/approve': return reply(await release.approve(body));
        case '/api/release/activate': return reply(await release.activate(body));
        case '/api/release/check': return reply(await release.check(body) ?? {});
        case '/api/release/operation': return reply(await release.operation(String(body.operationId)));
        // Everything under /example/ exists to cause trouble on purpose.
        case '/example/fault': db.failNext(body.fault); return reply({});
        case '/example/offline': db.offline = Boolean(body.on); return reply({});
        case '/example/access': db.access = body.access; return reply({});
        case '/example/limits': db.limits.set(body.actor, { hidden: body.hidden, locked: body.locked }); return reply({});
        case '/example/latency': db.latency = Number(body.ms); return reply({});
        case '/example/edit': return reply(await edit(body.actor, body.draftId, body.fieldId, body.value, crypto.randomUUID()));
        case '/example/edits': return reply(db.edits.get(body.draftId));
        case '/example/actor': actor = body.name === 'Kit' ? 'Kit' : 'Jo'; return reply({});
        case '/example/release-fault': releases.failNext(body.fault); return reply({});
        case '/example/stuck': releases.stuck = body.path ?? null; return reply({});
        case '/example/independent': releases.independent = Boolean(body.on); return reply({});
        case '/example/thread': releases.threads.push(body); return reply({});
        case '/example/reset': await reset(); return reply({});
        default: return send('text/plain', 'Not found', 404);
      }
    } catch {
      // The stand-in throws to imitate a lost reply. Dropping the socket isn’t repeatable: Chromium quietly sends the POST again.
      send('text/plain', 'No answer', 504);
    }
  });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  return { url: `http://${origin()}/`, siteUrl: siteUrl(), stop: () => Promise.all([server, site].map(s => { s.closeAllConnections(); return new Promise(done => s.close(done)); })) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url, siteUrl } = await start(Number(process.env.PORT ?? 4310));
  console.log(`Synthetic admin example: ${url}\nThe site it publishes to: ${siteUrl}\nStop with Ctrl+C. Everything resets when it stops.`);
}
