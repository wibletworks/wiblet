import { createServer, type IncomingMessage } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { served, unfinished } from './fixture.ts';
import { MemoryDrafts } from './memory-drafts.ts';

/** Local example only: memory storage, invented people, no sign-in. Never use this as a server. */
export async function start(port = 4310) {
  const here = (name: string) => fileURLToPath(new URL(name, import.meta.url));
  const out = await build({ entryPoints: [here('app.tsx')], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (ext: string) => out.outputFiles.find(f => f.path.endsWith(ext))!.contents;
  const page = await readFile(here('index.html'));

  let db: MemoryDrafts;
  const reset = async () => {
    db = new MemoryDrafts(served);
    for (const [n, w] of unfinished.entries()) await edit(w.actor, w.recordId, w.fieldId, w.value, `seed-${n}`);
  };
  const edit = (actor: string, draftId: string, fieldId: string, value: never | unknown, operationId: string) => {
    const { revision, body } = db.current(draftId);
    return db.as(actor).save({ draftId, operationId, baseRevision: revision, body: { ...body, [fieldId]: value as string } });
  };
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
        if (pathname === '/app.css') return send('text/css; charset=utf-8', file('.css'));
        return send('text/plain', 'Not found', 404);
      }
      if (req.headers['content-type'] !== 'application/json') return send('text/plain', 'Refused', 415);
      const body = await json(req);
      const jo = db.as('Jo');
      switch (pathname) {
        case '/api/draft/read': return reply(await jo.read(String(body.draftId)));
        case '/api/draft/save': return reply(await jo.save(body));
        case '/api/served': return reply([{
          destination: { id: 'test', label: 'Test site', url: '' }, releaseId: 't-1', activatedAt: '2026-12-21T09:00:00Z', check: 'matched', body: served[String(body.recordId)],
        }]);
        // Everything under /example/ exists to cause trouble on purpose.
        case '/example/fault': db.failNext(body.fault); return reply({});
        case '/example/offline': db.offline = Boolean(body.on); return reply({});
        case '/example/access': db.access = body.access; return reply({});
        case '/example/latency': db.latency = Number(body.ms); return reply({});
        case '/example/edit': return reply(await edit(body.actor, body.draftId, body.fieldId, body.value, crypto.randomUUID()));
        case '/example/edits': return reply(db.edits.get(body.draftId));
        case '/example/reset': await reset(); return reply({});
        default: return send('text/plain', 'Not found', 404);
      }
    } catch {
      // The stand-in throws to imitate a lost connection, so drop this one without an answer.
      req.socket.destroy();
    }
  });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  return { url: `http://${origin()}/`, stop: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await start(Number(process.env.PORT ?? 4310));
  console.log(`Synthetic admin example: ${url}  Stop with Ctrl+C. Everything resets when it stops.`);
}
