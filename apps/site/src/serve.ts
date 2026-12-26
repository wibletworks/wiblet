import type { ReadStream } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { fileURLToPath } from 'node:url';
import { door, ENTER, readStage } from '../../../internal/publishing/access.ts';
import { HURRY } from '../../../internal/bridge/post.ts';
import { forms } from './forms.ts';
import { named, partOf, pour as pourInto } from '../../../internal/files/send.ts';
import { isPlayer, PLAYERS } from '../../../internal/publishing/players.ts';
import { readDelivery, type Large, type Page } from '../../../internal/publishing/delivery.ts';
import { answer, asks, searcher } from '../../../internal/publishing/search.ts';

// What visitors get from one stage on this computer. It only reads the delivery folder: no database, no management, no drafts. What someone sends
// with a form goes on to the stage’s live side, at a socket. The pages never wait for that.

const BASE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
export const PAGE = { ...BASE, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
/** The same, and a frame for the players that this one page has a film from. `searched` lets its search box ask this site. A page can name one of those two and no other address. */
export function pageFor({ players = [], sends }: Partial<Page>, searched = false) {
  const page = sends ? { ...PAGE, ...SENDS } : searched ? { ...PAGE, 'content-security-policy': SENDS['content-security-policy'] } : PAGE;
  const hosts = players.filter(isPlayer).map(p => PLAYERS[p].host);
  return hosts.length ? { ...page, 'content-security-policy': `${page['content-security-policy']}; frame-src ${hosts.join(' ')}` } : page;
}
// An SVG opened by itself runs nothing and asks for nothing. It shows the pictures written into it, as it does on a page.
export const MEDIA = { ...BASE, 'content-security-policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox" };
// A program that shows a PDF in the browser needs more than that policy allows, and it is never a page of this site.
export const PDF = { ...BASE, 'content-security-policy': "frame-ancestors 'none'" };
export const HIDDEN = { 'x-robots-tag': 'noindex, nofollow' }, NEVER = { 'cache-control': 'private, no-store' }, KEEP = { 'cache-control': 'public, max-age=31536000, immutable' };
export const refuse = { ...PAGE, ...HIDDEN, ...NEVER };
/** A page with a form may send it here, and says to this site alone which site it was sent from. */
const SENDS = { 'referrer-policy': 'same-origin', 'content-security-policy': PAGE['content-security-policy'].replace("form-action 'none'", "form-action 'self'") };
// One answer for every address of a private stage, so it says neither what is there nor which release this is.
const CLOSED = 'This site is private. Open it from Wiblet.';

/** For a container, whose port is published on this computer under another number. */
export interface Listening { listen?: string | undefined; publicPort?: number | undefined; /** Where this stage’s live side takes what visitors send, and how many milliseconds it has. Without it a form says that it can’t be confirmed. */ live?: string | undefined; wait?: number | undefined }
export type Send = (status: number, headers: Record<string, string>, body: string | Buffer) => void;
/** The same for a part of a file, which it closes. */
export type Pour = (status: number, headers: Record<string, string>, length: number, from: { read(): ReadStream; close(): Promise<void> }) => Promise<void>;

/** A program that only shows pages, at one address on this computer. `tell` says what goes in its log when a page can’t be shown. */
export async function showPages(port: number, { listen = '127.0.0.1', publicPort }: Listening, tell: (path: string, error: Error) => string, answer: (req: IncomingMessage, path: string, send: Send, origin: string, pour: Pour) => Promise<void>, takes: (path: string) => boolean = () => false) {
  let origin = '';
  const server = createServer(HURRY, (req, res) => {
    const path = req.url!.split('?', 1)[0]!;
    // A `304` has no length of its own: one would be taken for the page’s.
    const send: Send = (status, headers, body) => { res.writeHead(status, { ...headers, ...(status === 304 ? {} : { 'content-length': String(Buffer.byteLength(body)) }) }).end(req.method === 'HEAD' ? undefined : body); };
    const pour: Pour = async (status, headers, length, from) => {
      res.writeHead(status, { ...headers, 'content-length': String(length) });
      if (req.method === 'HEAD') { await from.close(); res.end(); return; }
      await pourInto(from.read(), res);
    };
    (async () => {
      if (`http://${req.headers.host}` !== origin) return send(403, refuse, note('Wrong address.'));
      if (req.method !== 'GET' && req.method !== 'HEAD' && !(req.method === 'POST' && takes(path))) return send(405, { ...refuse, allow: takes(path) ? 'GET, HEAD, POST' : 'GET, HEAD' }, note('This site only shows pages.'));
      await answer(req, path, send, origin, pour);
    })().catch(error => {
      if (req.destroyed && !req.complete) return; // Whoever asked has gone in the middle of it. That isn’t worth a line, or anyone could fill the log.
      // Say it can't be served. Never fall back to another release or to part of this one.
      console.error(tell(path, error));
      if (res.headersSent) res.destroy(); else send(500, refuse, note('This page can’t be shown just now.'));
    });
  });
  server.timeout = 120_000; // Someone who takes nothing for two minutes is gone, and would hold a file open.
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, listen, ok); });
  origin = `http://127.0.0.1:${publicPort ?? (server.address() as { port: number }).port}`;
  // What is under way gets its answer: a form that was kept and never confirmed would be sent again.
  return { origin, stop: (within = 0) => new Promise<void>(done => { server.close(() => done()); if (!within) return server.closeAllConnections(); server.closeIdleConnections(); setTimeout(() => server.closeAllConnections(), within).unref(); }) };
}

/** Kept for Wiblet on every site. No page of a site has an address that begins with this. */
const OWN = '/-/';
/** The folder says whether the stage is private. */
export async function serveSite(folder: string, port: number, how: Listening = {}) {
  const site = readDelivery(folder), entrance = door(), indexes = searcher();
  // What follows a “?” can be a ticket.
  return showPages(port, how, (path, error) => `${path.slice(0, 200)}: ${error.message}`, async (req, path, send, origin, pour) => {
    const { method, headers, url } = req;
    const stage = await readStage(folder), live = await site.live(), shut = stage?.access === 'private';
    if (stage && shut) {
      if (!live) return send(401, refuse, note(CLOSED));
      const let_in = path === ENTER && method === 'GET' ? entrance.enter(stage, new URL(url!, origin).searchParams.get('t') ?? '', live.generation) : null;
      if (let_in) return send(303, { ...refuse, location: '/', 'set-cookie': `${stage.cookie}=${let_in.value}; Path=/; Max-Age=${let_in.seconds}; HttpOnly; SameSite=Strict` }, '');
      if (!entrance.admits(stage, headers.cookie, live.generation)) {
        const back = method === 'POST' ? await forms({ req, path, origin, socket: undefined, shut: true }) : null;
        return back?.status === 401 ? send(401, { ...refuse, ...SENDS }, back.page) : send(401, refuse, note(CLOSED));
      }
    }
    if (!live) return send(503, refuse, note('Nothing has been published here yet.'));
    const reply = path.startsWith(OWN) ? await forms({ req, path, origin, socket: how.live, wait: how.wait }) : null;
    if (reply) return send(reply.status, { ...refuse, ...SENDS, ...(reply.to ? { location: reply.to } : {}), ...(reply.allow ? { allow: reply.allow } : {}) }, reply.page);
    const { pages, media, missing } = await site.manifest(live.bundle);
    const found = pages.find(p => p.path === path), picture = found ? undefined : media.find(m => m.path === path);
    const listed = stage?.search && !shut ? {} : HIDDEN;
    // Its name is its contents, so anyone may keep it for good, unless not everyone may see it.
    if (picture?.size !== undefined) return pourLarge(site, picture as Large, headers, { ...HIDDEN, ...(shut ? NEVER : KEEP) }, send, pour);
    if (picture) return send(200, { ...MEDIA, ...HIDDEN, 'content-type': picture.type, ...(shut ? NEVER : KEEP) }, await site.file(picture.file));
    const asked = found?.finds ? asking(url!, origin) : null;
    const { status, body } = asked ? await results(site, live.bundle, found!, asked, indexes) : { status: found ? 200 : 404, body: await site.file(found ? found.file : missing) };
    const from = { ...pageFor(found ?? {}, searches(body, path, pages)), ...listed, 'x-wiblet-release': live.releaseId };
    if (asked) return send(status, { ...from, ...HIDDEN, ...(shut ? NEVER : { 'cache-control': 'no-store' }) }, body);
    if (!found || shut || !stage) return send(status, { ...from, ...(shut ? NEVER : { 'cache-control': 'no-store' }) }, body);
    // A browser may keep it, and has to ask each time. The mark names the stage as well, so what one gave is never taken for another’s.
    const mark = `"${stage.id}-${found.file}"`, kept = { ...from, 'cache-control': 'no-cache', etag: mark };
    if (headers['if-none-match']?.split(',').some(m => m.trim().replace(/^W\//, '') === mark)) return send(304, kept, '');
    send(200, kept, body);
  }, path => path.startsWith(OWN));
}

/** Whether this page may send its search box: only one that has a form to a page of this release that shows results. */
export const searches = (body: Buffer | string, path: string, pages: readonly Page[]) => { const places = pages.filter(p => p.finds).map(p => p.path); return places.length > 0 && asks(body.toString(), path, places); };
/** What someone looks for, or null if they only opened the page. */
export function asking(url: string, origin: string): { q: string; page: string | null } | null {
  const given = new URL(url, origin).searchParams, q = given.get('q');
  return q?.trim() ? { q: q.trim(), page: given.get('page') } : null;
}
/** The page with results in it. A page that can’t be read makes search unavailable, and is never left out as if it didn’t match. */
export async function results(site: ReturnType<typeof readDelivery>, bundle: string, { file, path }: Page, asked: { q: string; page: string | null }, indexes: ReturnType<typeof searcher>): Promise<{ status: number; body: string }> {
  const html = (await site.file(file)).toString();
  // What someone looked for is in no log.
  const index = await indexes(bundle, await site.manifest(bundle), site.file).catch((error: Error) => { console.error(`Search isn’t available: ${error.message}`); return null; });
  return { status: index ? 200 : 503, body: answer(html, path, index, asked) };
}

/** One large file, or the part of it that a browser asks for: a reader of PDFs shows the first page before the rest has come, and a lost download goes on. */
export async function pourLarge(site: ReturnType<typeof readDelivery>, { file, size, type, name, path }: Large, headers: IncomingMessage['headers'], more: Record<string, string>, send: Send, pour: Pour): Promise<void> {
  const pdf = type === 'application/pdf', mark = `"${file}"`, its = { ...(pdf ? PDF : MEDIA), ...more, 'accept-ranges': 'bytes', etag: mark };
  if (headers['if-none-match']?.split(',').some(m => ['*', mark].includes(m.trim().replace(/^W\//, '')))) return send(304, its, '');
  const part = headers['if-range'] && headers['if-range'] !== mark ? null : partOf(headers.range, size);
  if (part === 'none') return send(416, { ...its, 'content-range': `bytes */${size}` }, '');
  const open = await site.open(file, size), { first, last } = part ?? { first: 0, last: size - 1 };
  await pour(part ? 206 : 200, { ...its, 'content-type': type, 'content-disposition': named(pdf ? 'inline' : 'attachment', name ?? '', path.split('.').at(-1)!), ...(part ? { 'content-range': `bytes ${first}-${last}/${size}` } : {}) }, last - first + 1, { read: () => open.read(first, last), close: open.close });
}

export const note = (words: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${words}</title><p>${words}</p></html>`;

if (import.meta.main) {
  // The same copy as the server's `localCopy`, which this program must not import.
  const copy = process.env.WIBLET_LOCAL_COPY;
  const folder = process.argv[2] ?? fileURLToPath(new URL(`../../../.wiblet-local/${copy ? `${copy === '1' ? 'journey' : copy}/` : ''}delivery/test/`, import.meta.url));
  const contained = process.env.WIBLET_SITE_LISTEN, port = Number(process.env.SITE_PORT ?? 4321);
  const live = process.env.WIBLET_SITE_LIVE, { origin, stop } = await (contained ? serveSite(folder, 4322, { listen: contained, publicPort: port, live }) : serveSite(folder, port, { live }));
  console.log(`${process.env.WIBLET_SITE_NAME ?? 'Test site'}: ${origin}/\nIt keeps serving when the Workbench stops. Stop it with Ctrl+C.`);
  // Docker gives it ten seconds.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void stop(7000).then(() => process.exit(0)); });
}
