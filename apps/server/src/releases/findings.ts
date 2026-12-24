import type { Finding } from '../../../admin/src/release-contracts.ts';
import type { Manifest, Page } from '../../../../internal/publishing/delivery.ts';
import { asks } from '../embedded.ts';

// What is wrong with the pages of a copy, beside the release it starts from. It reads the stored pages and draws nothing.

/** What one page says. It depends on the page’s bytes alone. */
export interface Said { hidden: boolean; files: string[]; links: string[] }

export function read(html: string): Said {
  const files = new Set<string>(), links = new Set<string>(); let hidden = false;
  asks(html, address => { files.add(address); }, (tag, has) => {
    // “none” is short for “noindex, nofollow”. In “max-image-preview:none” it is about something else.
    if (tag === 'meta' && /^\s*(?:robots|googlebot|bingbot)\s*$/i.test(has.get('name') ?? '')) hidden ||= (has.get('content') ?? '').split(',').some(word => /^\s*(?:noindex|none)(?![\w:-])/i.test(word));
    if (tag === 'a' || tag === 'area') { const to = has.get('href'); if (to !== undefined) links.add(to); }
    const file = tag === 'object' ? has.get('data') : /^(?:script|source|video|audio|track|embed|iframe)$/.test(tag) ? has.get('src') : tag === 'link' && /(?:^|\s)stylesheet(?:\s|$)/i.test(has.get('rel') ?? '') ? has.get('href') : undefined;
    if (file) files.add(file);
  });
  return { hidden, files: [...files].filter(f => f.trim()), links: [...links] };
}

type Lost = Map<string, { kind: 'file' | 'link'; address: string; pages: Page[] }>;
/** Every address of the site’s own that these pages ask for or link to and that isn’t there. The site gives a page only at its exact address, so another case or a slash too many counts. */
function lost(m: Manifest, said: Map<string, Said>, site: string): Lost {
  const { origin } = new URL(site), found: Lost = new Map(), known = new Map<string, string | null>();
  const there = new Set([...m.pages, ...m.media].flatMap(({ path }) => [path, URL.canParse(path, origin) ? new URL(path, origin).pathname : path]));
  /** Null for one that is there, on another site, no address at all, or Wiblet’s own. */
  const missing = (written: string, page: string): string | null => {
    const key = /^\/(?![/\\])/.test(written) ? written : `${page} ${written}`, before = known.get(key);
    if (before !== undefined) return before;
    const url = URL.canParse(written, origin + page) ? new URL(written, origin + page) : null;
    const said = url && url.origin === origin && !there.has(url.pathname) && !url.pathname.startsWith('/-/') ? url.pathname : null;
    known.set(key, said);
    return said;
  };
  for (const page of m.pages) for (const [kind, all] of [['file', said.get(page.file)!.files], ['link', said.get(page.file)!.links]] as const) for (const address of new Set(all.map(x => missing(x, page.path)))) if (address !== null) {
    const key = `${kind} ${address}`;
    if (!found.has(key)) found.set(key, { kind, address, pages: [] });
    found.get(key)!.pages.push(page);
  }
  return found;
}

/** How many pages a finding names. `on` has how many there are. */
const NAMED = 10;
/**
 * What is new, there already or put right. The same missing address is one finding, however many pages have it, and is there already if any page of
 * the release has it: an old fault of the page design doesn’t stop the next page that is drawn with it. `listed` is whether search engines may list this stage. On an empty stage, `first`, no page can get worse, so nothing stops the copy.
 */
export function compare(next: Manifest, was: Manifest, said: Map<string, Said>, { listed, site, first = false }: { listed: boolean; site: string; first?: boolean }): Finding[] {
  const out: Finding[] = [];
  const add = (f: Pick<Finding, 'kind' | 'state' | 'address' | 'stops'>, pages: Page[], says: string) => {
    if (!pages.length) return;
    const where = pages[0]!.path + (pages.length > 1 ? ` and ${pages.length - 1} more ${pages.length === 2 ? 'page' : 'pages'}` : '');
    out.push({ ...f, pages: pages.slice(0, NAMED).map(({ path, label }) => ({ path, label })), on: pages.length, message: says.replace('…', () => where) });
  };
  if (listed) {
    const before = new Map(was.pages.map(x => [x.path, said.get(x.file)!.hidden])), those = (then: boolean | undefined, now: boolean) => next.pages.filter(x => before.get(x.path) === then && said.get(x.file)!.hidden === now);
    add({ kind: 'hidden', state: 'new', stops: true }, those(false, true), 'Search engines may list … now, and this copy would ask them to stay away.');
    add({ kind: 'hidden', state: 'new' }, those(undefined, true), 'New here, and asks search engines to stay away: ….');
    add({ kind: 'hidden', state: 'there' }, those(true, true), 'Asks search engines to stay away already: ….');
    add({ kind: 'hidden', state: 'fixed' }, those(true, false), 'Search engines may list … again.');
  }
  const [now, then] = [lost(next, said, site), lost(was, said, site)];
  for (const [key, { kind, address, pages }] of now) {
    const old = then.has(key), short = address.slice(0, 200);
    if (kind === 'file') add({ kind, address, ...(old ? { state: 'there' } : { state: 'new', ...(first ? {} : { stops: true as const }) }) }, pages, `On …, a picture or file is missing: ${short}. ${old ? 'It is missing now, too.' : 'This copy doesn’t have it.'}`);
    else add({ kind, address, state: old ? 'there' : 'new' }, pages, `On …, a link leads to no page: ${short}.${old ? ' It does so now, too.' : ''}`);
  }
  for (const [key, { kind, address, pages }] of then) if (!now.has(key)) add({ kind, address, state: 'fixed' }, pages, kind === 'file' ? `No page asks for a file that is missing any more: ${address.slice(0, 200)}.` : `No link leads to ${address.slice(0, 200)} any more, or there is a page now.`);
  const order = (f: Finding) => f.stops ? 0 : ['new', 'there', 'fixed'].indexOf(f.state) + 1;
  return out.sort((a, b) => order(a) - order(b));
}

/** What pages said, by their SHA-256, because the same ones are asked about again and again. They can’t change, and who may hear of them is asked elsewhere. */
const kept = new Map<string, Said>();
const KEPT = 20_000, AT_ONCE = 200;
/** `bytes` gives stored files by their SHA-256. */
export async function readAll(files: string[], bytes: (hashes: string[]) => Promise<{ [hash: string]: string }>): Promise<Map<string, Said>> {
  const all = new Map(files.map(h => [h, kept.get(h)])), left = [...all.keys()].filter(h => !all.get(h));
  while (left.length) {
    const ask = left.splice(0, AT_ONCE), got = await bytes(ask);
    if (kept.size > KEPT) kept.clear();
    for (const hash of ask) {
      if (got[hash] === undefined) throw new Error('a published file is missing from the database');
      // A piece found in a text holds on to all of it. A copy of what was found doesn’t, so what is kept stays small.
      const said = JSON.parse(JSON.stringify(read(Buffer.from(got[hash], 'base64').toString()))) as Said;
      all.set(hash, said); kept.set(hash, said);
    }
  }
  return all as Map<string, Said>;
}
