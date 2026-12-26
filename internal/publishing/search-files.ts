import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { sha256, type Manifest } from './delivery.ts';
import { safe, type First, type Index, type Part } from './find.js';
import { indexOf, place } from './search.ts';

// Search for a release that lies on another server as plain files. They come from the same index as the site program’s, so they hold what its public
// pages say and nothing else. The browser reads only the parts it needs, and checks each: a page holds the SHA-256 of the first file, and that one
// holds those of the others. So one of another release, a changed one and a lost one give no answer, rather than a wrong one.

/** How long one part of the words gets, in characters. A word that is on very many pages can make its part longer. */
const PART = 40_000;
/** Kept for Wiblet on every site, so no page of a site is there. */
export const folderOf = (bundle: string) => `/-/search/${bundle}/`;

export interface SearchFiles {
  /** By address. */
  files: Map<string, Buffer>;
  /** What a page with a place for results runs, and how its content policy names that. */
  script: string; allowed: string;
  index: Index;
}
/** Always the same for the same release. If one of its pages can’t be read, there are none. */
export async function searchFiles(bundle: string, manifest: Manifest, bytes: (hash: string) => Promise<Buffer>): Promise<SearchFiles> {
  const index = await indexOf(manifest, bytes), at = folderOf(bundle), files: SearchFiles['files'] = new Map();
  const keep = (value: unknown) => { const data = Buffer.from(JSON.stringify(value)), hash = sha256(data); files.set(`${at}${hash}.json`, data); return hash; };
  const words: First['words'] = [];
  let part: Part = [], size = 0;
  const done = () => { if (part.length) words.push([part[0]![0], keep(part)]); part = []; size = 0; };
  for (const term of index.terms) {
    const flat = index.hits.get(term)!.flatMap(({ page, times, title }) => [page, Math.min(times, 20), title ? 1 : 0]), long = term.length + flat.join().length + 8;
    if (size + long > PART) done();
    part.push([term, flat]); size += long;
  }
  done();
  const first = keep({ pages: index.pages.map(({ path, title, lang, text }) => [path, title, lang, keep(text)]), words } satisfies First);
  const script = `${await readFile(new URL('./find.js', import.meta.url), 'utf8')}start(${JSON.stringify(at)}, ${JSON.stringify(first)});\n`;
  if (/<\/script|<!--/i.test(script)) throw new Error('the script would end inside the page');
  return { files, script, allowed: `'sha256-${createHash('sha256').update(script).digest('base64')}'`, index };
}

/** Puts the list of pages in the place for results, for whoever has no script. The script takes it out again. */
export function listed(html: string, { pages }: Index): string {
  const spot = place(html);
  if (!spot) throw new Error('the page has no place for results');
  const mine = pages.filter(p => !spot.lang || !p.lang || p.lang === spot.lang);
  return `${html.slice(0, spot.to)}<details class="results-pages"><summary>${safe(spot.words.get('data-pages') || 'All pages')}</summary><ul>${mine.map(p => `<li><a href="${safe(p.path)}">${safe(p.title)}</a></li>`).join('')}</ul></details>${html.slice(spot.to)}`;
}
