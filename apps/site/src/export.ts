import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { readStage } from '../../../internal/publishing/access.ts';
import { canonical, copyLarge, readDelivery, sha256, type Page } from '../../../internal/publishing/delivery.ts';
import { folderOf, listed, searchFiles } from '../../../internal/publishing/search-files.ts';
import { HIDDEN, KEEP, MEDIA, PAGE, PDF, pageFor, searches } from './serve.ts';

// The live release as plain files, for a web server that knows nothing of Wiblet. It only reads the delivery folder, like the program that serves it.

/** Why nothing was exported. */
export class NoExport extends Error {}

export interface Exported {
  /** By its name in `site/`. */
  file: string;
  sha256: string; size: number;
  /** The address it answers for, and the SHA-256 of what was approved there. */
  path: string; approved?: string;
  type: string;
  /** Which of the headers its server should send. */
  headers: 'page' | 'media' | 'pdf' | 'download' | 'search';
}
export interface Export { format: 1; release: string; headers: { [kind in Exported['headers']]: { [name: string]: string } }; files: Exported[] }

const POLICY = 'content-security-policy', ANCESTORS = "frame-ancestors 'none'";
const HEADERS: Export['headers'] = {
  // The rest of a page’s policy is in the page. This one a browser only takes from a server.
  page: { 'x-content-type-options': PAGE['x-content-type-options'], 'referrer-policy': PAGE['referrer-policy'], [POLICY]: ANCESTORS },
  media: { ...MEDIA, ...HIDDEN, ...KEEP },
  // As the site program sends a document: a PDF opens, which a stricter policy would stop in some browsers, and any other is saved.
  pdf: { ...PDF, ...HIDDEN, ...KEEP }, download: { ...MEDIA, ...HIDDEN, ...KEEP, 'content-disposition': 'attachment' },
  search: { 'x-content-type-options': PAGE['x-content-type-options'], ...HIDDEN, ...KEEP },
};

/** The file for an address. Throws if a folder can’t have it, or if it would lie outside. */
export function fileFor(path: string, page: boolean): string {
  let parts: string[];
  try { parts = path.split('/').map(decodeURIComponent); } catch { throw new NoExport(`${path} can’t be the name of a file.`); }
  if (parts.shift() !== '') throw new NoExport(`${path} can’t be the name of a file.`);
  if (page && parts.at(-1) === '') parts.pop();
  if (parts.some(p => !p || p === '.' || p === '..' || /[/\\\p{Cc}]/u.test(p)) || page && parts[0] === '-') throw new NoExport(`${path} can’t be the name of a file.`);
  return [...parts, ...(page ? ['index.html'] : [])].join('/');
}

/** What a page may have before its policy: a byte order mark, spaces, comments and its doctype, each just as HTML reads them. The policy goes ahead of
    `<html>` and never into or after a tag, whose end would have to be read as a browser does. A browser makes the head for it, and still takes the
    attributes of a later `<html>`. It ignores a later `<head>` with whatever is on it. */
const TOP = /^\ufeff?(?:[\t\n\f\r ]|<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(?:!(?!--)|\?)[^>]*>)*/;
/** The page with its content policy in it, so that every server gives it. `script` is all that may run there. */
function closed(html: string, policy: string, script?: string): string {
  const at = TOP.exec(html)![0].length;
  // The letters come first: a browser only looks for that near the start, and not every server says it.
  return `${html.slice(0, at)}<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">${script === undefined ? '' : `<script type="module">${script}</script>`}${html.slice(at)}`;
}

/** Writes one release of a delivery folder to a new folder. Everything is there and was read back, or nothing is. */
export async function exportRelease(from: string, bundle: string, to: string): Promise<{ record: Export; digest: string }> {
  const site = readDelivery(from), manifest = await site.manifest(bundle), { pages, media, missing } = manifest, sends = pages.find(p => p.sends);
  if (sends) throw new NoExport(`${sends.path} has a form that sends to this site. Plain files can’t take what visitors send.`);
  if (await fs.lstat(to).then(() => true, () => false)) throw new NoExport(`${to} is there already. Give a folder that isn’t.`);
  const search = pages.some(p => p.finds) ? await searchFiles(bundle, manifest, site.file) : null;

  // Every name first. Some computers take two names for one, by their capitals or how an accent is written.
  const names = new Map<string, string>(), name = (path: string, file: string) => {
    const key = file.normalize('NFC').toLowerCase(), had = names.get(key);
    if (had !== undefined) throw new NoExport(`${had} and ${path} would be the same file.`);
    names.set(key, path); return file;
  };
  const drawn: { page: Partial<Page> & { file: string }; path: string; file: string }[] = [...pages.map(page => ({ page, path: page.path, file: name(page.path, fileFor(page.path, true)) })), { page: { file: missing }, path: '/404.html', file: name('the page for a wrong address', '404.html') }];
  const pictures = media.map(m => ({ ...m, name: name(m.path, fileFor(m.path, false)) })), found = [...search?.files ?? []].map(([path, data]) => ({ path, data, file: name(path, fileFor(path, false)) }));
  for (const [key, path] of names) for (let at = key.lastIndexOf('/'); at > 0; at = key.lastIndexOf('/', at - 1)) { const above = names.get(key.slice(0, at)); if (above !== undefined) throw new NoExport(`${above} would be a file and the folder of ${path}.`); }

  const fresh = `${to}.${randomUUID()}.new`, inside = join(fresh, 'site'), files: Exported[] = [];
  const put = async (file: string, data: Buffer, rest: Omit<Exported, 'file' | 'sha256' | 'size'>) => { await fs.mkdir(dirname(join(inside, file)), { recursive: true }); await fs.writeFile(join(inside, file), data, { flag: 'wx' }); files.push({ file, sha256: sha256(data), size: data.length, ...rest }); };
  try {
    await fs.mkdir(inside, { recursive: true });
    for (const { page, path, file } of drawn) {
      const html = (await site.file(page.file)).toString(), policy = pageFor(page, searches(html, path, pages))[POLICY].replace(`; ${ANCESTORS}`, '');
      const made = page.finds && search ? closed(listed(html, search.index), `${policy}; script-src ${search.allowed}; connect-src 'self'`, search.script) : closed(html, policy);
      await put(file, Buffer.from(made), { path, approved: page.file, type: 'text/html; charset=utf-8', headers: 'page' });
    }
    for (const { name: file, path, type, file: hash, size } of pictures) {
      const its = { path, approved: hash, type, headers: size === undefined ? 'media' : type === 'application/pdf' ? 'pdf' : 'download' } as const;
      if (size === undefined) { await put(file, await site.file(hash), its); continue; }
      await fs.mkdir(dirname(join(inside, file)), { recursive: true });
      await copyLarge({ open: async () => { const open = await site.open(hash, size); return { size, read: () => open.read(0, size - 1), close: open.close }; } }, hash, size, join(inside, file));
      files.push({ file, sha256: hash, size, ...its });
    }
    for (const { path, data, file } of found) await put(file, data, { path, type: 'application/json', headers: 'search' });
    const record: Export = { format: 1, release: bundle, headers: HEADERS, files: files.sort((a, b) => a.file < b.file ? -1 : 1) }, text = canonical(record);
    await fs.writeFile(join(fresh, 'export.json'), text, { flag: 'wx' });
    const digest = sha256(text);
    await checkExport(fresh, digest);
    await fs.rename(fresh, to);
    return { record, digest };
  } catch (error) { await fs.rm(fresh, { recursive: true, force: true }); throw error; }
}

/** The release that is live. A private stage’s pages would be open to whoever gets the files, so it has none. */
export async function exportLive(from: string, to: string) {
  if ((await readStage(from))?.access === 'private') throw new NoExport('This stage is private. Whoever gets the files could read them, so only an open one can be exported.');
  const live = await readDelivery(from).live();
  if (!live) throw new NoExport('Nothing has been published here yet.');
  return { releaseId: live.releaseId, ...await exportRelease(from, live.bundle, to) };
}

/** Whether an export is still what was written, with no file changed, lost or added. `digest` is what the export said, and without it the record itself isn’t proved. */
export async function checkExport(folder: string, digest?: string): Promise<Export> {
  const text = await fs.readFile(join(folder, 'export.json')), inside = join(folder, 'site');
  if (digest !== undefined && sha256(text) !== digest) throw new NoExport('export.json isn’t the one that was written.');
  const record = JSON.parse(text.toString()) as Export, expected = new Map(record.files.map(f => [f.file, f]));
  if (record.format !== 1) throw new NoExport('export.json is of another version.');
  for (const one of await fs.readdir(inside, { recursive: true, withFileTypes: true })) {
    if (one.isDirectory()) continue;
    const at = join(one.parentPath, one.name), file = at.slice(inside.length + 1).split(sep).join('/'), its = expected.get(file);
    if (!its || !one.isFile()) throw new NoExport(`${file} isn’t part of the export.`);
    const sum = createHash('sha256');
    for await (const piece of createReadStream(at)) sum.update(piece);
    if (sum.digest('hex') !== its.sha256) throw new NoExport(`${file} was changed.`);
    expected.delete(file);
  }
  for (const [file] of expected) throw new NoExport(`${file} is lost.`);
  return record;
}

if (import.meta.main) {
  const given = process.argv.slice(2), check = given[0] === '--check' && given.splice(0, 1).length > 0, [one, two] = given;
  try {
    if (!one || given.length > 2 || !check && !two) { console.error('node apps/site/src/export.ts <delivery folder> <new folder>\nnode apps/site/src/export.ts --check <exported folder> [digest]'); process.exitCode = 2; }
    else if (check) { const { release, files } = await checkExport(resolve(one), two); console.log(`${files.length} files of release ${release} are as they were written.${two ? '' : ' Give the digest too, to know that of export.json.'}`); }
    else { const { releaseId, digest, record } = await exportLive(resolve(one), resolve(two!)); console.log(`${releaseId} is in ${join(resolve(two!), 'site')}: ${record.files.length} files.${record.files.some(f => f.path.startsWith(folderOf(record.release))) ? ' Its search works there.' : ''}\nDigest: ${digest}`); }
  } catch (error) { console.error((error as Error).message); process.exitCode = 1; }
}
