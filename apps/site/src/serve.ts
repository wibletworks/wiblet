import { createServer, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { readDelivery } from '../../../internal/publishing/delivery.ts';

// What visitors get from the local test site. It only reads the delivery folder: no database, no management, no drafts.

const BASE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' };
const PAGE = { ...BASE, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
// Its name is its contents, so it can be kept for good. An SVG opened by itself runs nothing.
const MEDIA = { ...BASE, 'cache-control': 'public, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" };

/** `listen` and `publicPort` are for a container, whose port is published on this computer under another number. */
export async function serveSite(folder: string, port: number, { listen = '127.0.0.1', publicPort }: { listen?: string | undefined; publicPort?: number | undefined } = {}) {
  const site = readDelivery(folder);
  let origin = '';
  const server = createServer((req, res) => {
    const send = (status: number, headers: Record<string, string>, body: string | Buffer) => { res.writeHead(status, { ...headers, 'content-length': String(Buffer.byteLength(body)) }).end(req.method === 'HEAD' ? undefined : body); };
    answer(req.method, req.headers.host, req.url!.split('?', 1)[0]!, send).catch(error => {
      // Say it can't be served. Never fall back to another release or to part of this one.
      console.error(`${req.url!.slice(0, 200)}: ${error.message}`);
      fail(res, send);
    });
  });
  const fail = (res: ServerResponse, send: (status: number, headers: Record<string, string>, body: string) => void) => { if (res.headersSent) res.destroy(); else send(500, PAGE, note('This page can’t be shown just now.')); };

  async function answer(method: string | undefined, host: string | undefined, path: string, send: (status: number, headers: Record<string, string>, body: string | Buffer) => void): Promise<void> {
    if (`http://${host}` !== origin) return send(403, PAGE, note('Wrong address.'));
    if (method !== 'GET' && method !== 'HEAD') return send(405, { ...PAGE, allow: 'GET, HEAD' }, note('This site only shows pages.'));
    const live = await site.live();
    if (!live) return send(503, PAGE, note('Nothing has been published here yet.'));
    const { pages, media, missing } = await site.manifest(live.bundle);
    const page = pages.find(p => p.path === path), file = page ? undefined : media.find(m => m.path === path);
    if (file) return send(200, { ...MEDIA, 'content-type': file.type }, await site.file(file.file));
    send(page ? 200 : 404, PAGE, await site.file(page ? page.file : missing));
  }

  server.requestTimeout = 10_000;
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, listen, ok); });
  origin = `http://127.0.0.1:${publicPort ?? (server.address() as { port: number }).port}`;
  return { origin, stop: () => new Promise<void>(done => { server.close(() => done()); server.closeAllConnections(); }) };
}

const note = (words: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${words}</title><p>${words}</p></html>`;

if (import.meta.main) {
  // The same copy as the server's `localCopy`, which this program must not import.
  const copy = process.env.WIBLET_LOCAL_COPY;
  const folder = process.argv[2] ?? fileURLToPath(new URL(`../../../.wiblet-local/${copy ? `${copy === '1' ? 'journey' : copy}/` : ''}delivery/test/`, import.meta.url));
  const contained = process.env.WIBLET_SITE_LISTEN, port = Number(process.env.SITE_PORT ?? 4321);
  const { origin } = await (contained ? serveSite(folder, 4322, { listen: contained, publicPort: port }) : serveSite(folder, port));
  console.log(`Test site: ${origin}/\nIt keeps serving when the Workbench stops. Stop it with Ctrl+C.`);
}
