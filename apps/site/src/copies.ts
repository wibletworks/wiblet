import { door, ENTER, ticket, TICKET } from '../../../internal/publishing/access.ts';
import { asStage, claimed, copyFolder, readCopy } from '../../../internal/publishing/copies.ts';
import { canonical, readDelivery, sha256, type Large } from '../../../internal/publishing/delivery.ts';
import { searcher } from '../../../internal/publishing/search.ts';
import { asking, HIDDEN, MEDIA, NEVER, note, pageFor, pourLarge, refuse, results, showPages, type Listening } from './serve.ts';

// Whole pages of a copy that isn’t published, for a limited time and only for someone Wiblet let in. Like a stage’s site it only reads folders.

// One answer for a copy that ended, one nobody knows and one that never was.
const CLOSED = note('This copy isn’t open, or not any more. Open it from Wiblet.');
const ask = (address: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Show another copy?</title><h1>Show another copy?</h1>`
  + `<p>This browser has another copy open, and can show one at a time. Every window that shows it will show this one from its next page on.</p><p><a href="${address}">Show this copy instead</a></p><p><a href="/">Keep the other one</a></p></html>`;

/** `folders` has the folder of each stage. `clock` is for a test. */
export async function serveCopies(folders: { [stage: string]: string }, port: number, { clock = Date.now, ...how }: Listening & { clock?: () => number } = {}) {
  // A browser sends cookies to every port of an address, so each installation has a name of its own.
  const cookie = `wb-copy-${sha256(canonical(folders)).slice(0, 8)}`, entrance = door(clock()), indexes = searcher(4);
  /** Tickets whose holder was asked, each with the copy it may take the place of. */
  const agreed = new Map<string, string>();
  /** One reader for each copy, because it remembers which large files it has checked. */
  const readers = new Map<string, ReturnType<typeof readDelivery>>();
  const readerOf = (folder: string) => { let found = readers.get(folder); if (!found) { if (readers.size > 100) readers.clear(); readers.set(folder, found = readDelivery(folder)); } return found; };
  async function find(text: string) {
    const said = claimed(text), folder = said && Object.hasOwn(folders, said.stage) ? folders[said.stage] : undefined, copy = folder ? await readCopy(folder, said!.stage, said!.name, clock()) : null;
    return copy && { copy, as: asStage(copy, cookie), pages: readerOf(copyFolder(folder!, copy.name)) };
  }
  // An address, a page’s or a file’s name could tell what is in a copy, so the log has none.
  return showPages(port, how, () => 'A page of a copy can’t be shown.', async ({ method, headers, url }, path, send, origin, pour) => {
    const held = headers.cookie?.split(';').map(c => c.trim()).find(c => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1) ?? '', here = await find(held);
    // A page elsewhere can’t send someone in: a browser would leave out the cookie, and nobody would be asked.
    if (path === ENTER) {
      const text = method === 'GET' && headers['sec-fetch-site'] !== 'cross-site' ? new URL(url!, origin).searchParams.get('t') ?? '' : '', wanted = await find(text), let_in = wanted && entrance.enter(wanted.as, text, wanted.copy.generation, clock());
      if (!wanted || !let_in) return send(401, refuse, CLOSED);
      // Also if the visit to the other one has run out: a window may still show it.
      if (here && here.copy.name !== wanted.copy.name && agreed.get(text) !== here.copy.name) {
        const again = ticket(wanted.as, wanted.copy.generation, let_in.until, clock()), key = new URL(again, origin).searchParams.get('t')!;
        agreed.set(key, here.copy.name); setTimeout(() => agreed.delete(key), TICKET).unref();
        return send(200, refuse, ask(again));
      }
      // It stays longer than the visit in it, to know which copy this browser’s windows show.
      return send(303, { ...refuse, location: '/', 'set-cookie': `${cookie}=${let_in.value}; Path=/; Max-Age=${Math.ceil((wanted.copy.until - clock()) / 1000)}; HttpOnly; SameSite=Strict` }, '');
    }
    if (!here || !entrance.admits(here.as, headers.cookie, here.copy.generation, clock())) return send(401, refuse, CLOSED);
    try {
      const { pages, media, missing } = await here.pages.manifest(here.copy.bundle), found = pages.find(p => p.path === path), picture = found ? undefined : media.find(m => m.path === path);
      if (picture?.size !== undefined) return await pourLarge(here.pages, picture as Large, headers, { ...HIDDEN, ...NEVER }, send, pour);
      if (picture) return send(200, { ...MEDIA, ...HIDDEN, ...NEVER, 'content-type': picture.type }, await here.pages.file(picture.file));
      const its = { ...pageFor({ players: found?.players ?? [] }, pages.some(p => p.finds)), ...HIDDEN, ...NEVER }, asked = found?.finds ? asking(url!, origin) : null;
      if (asked) { const { status, body } = await results(here.pages, here.copy.bundle, found!, asked, indexes); return send(status, its, body); }
      send(found ? 200 : 404, its, await here.pages.file(found ? found.file : missing));
    } catch (error) {
      if (await find(held)) throw error;
      send(401, refuse, CLOSED); // It ended meanwhile.
    }
  });
}
