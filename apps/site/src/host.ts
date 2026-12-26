import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { checkExport, NoExport, type Export, type Exported } from './export.ts';

// What another server has to do with an exported site: settings for one that is common, and a check of any that runs.

/** Settings for nginx, to go inside `server { }` beside a `root` that leads to the export’s `site`. */
export function nginx({ headers, files }: Export): string {
  const sends = (kind: Exported['headers']) => Object.entries(headers[kind]).map(([name, value]) => {
    // They come from a file, and end up in a program’s settings.
    if (!/^[a-z-]+$/.test(name) || /["\\$\p{Cc}]/u.test(value)) throw new NoExport(`${name} can’t go into settings.`);
    return `  add_header ${name} "${value}" always;\n`;
  }).join('');
  const endings = [...new Set(files.filter(f => f.headers === 'download').map(f => /\.([a-z0-9]+)$/i.exec(f.file)?.[1]?.toLowerCase()))].filter(e => e !== undefined).sort();
  const found = (where: string, kind: Exported['headers']) => `location ${where} {\n${sends(kind)}  try_files $uri @page;\n}\n`;
  return `charset utf-8;\ncharset_types text/html;\nerror_page 404 /404.html;\n`
    + `location = /404.html {\n${sends('page')}  internal;\n}\n`
    + `location ~ /$ {\n${sends('page')}  try_files $uri/index.html =404;\n}\n`
    + `location ~ /index\\.html$ {\n${sends('page')}  try_files $uri =404;\n}\n`
    + `location @page {\n${sends('page')}  try_files $uri/index.html =404;\n}\n`
    + `location ^~ /-/search/ {\n${sends('search')}  try_files $uri =404;\n}\n`
    + found('~* \\.pdf$', 'pdf') + (endings.length ? found(`~* \\.(?:${endings.join('|')})$`, 'download') : '') + found('/', 'media');
}

export interface Findings { /** What a visitor would miss or get wrong. */ wrong: string[]; /** Headers that the server leaves out or changes. */ headers: string[] }
/** Asks a running server for every file of an export. It only reads, and asks no other server. */
export async function checkHost(address: string, { files, headers }: Export): Promise<Findings> {
  const at = new URL(address), found: Findings = { wrong: [], headers: [] }, left = [...files].reverse();
  if (!/^https?:$/.test(at.protocol) || at.pathname !== '/' || at.search || at.hash || at.username || at.password) throw new NoExport('Give the top of an address, such as https://example.test/.');
  const ask = (path: string) => fetch(new URL(at.origin + path), { redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(60_000) });
  /** One step is allowed, to the same page with a “/” after it and what followed the “?”. */
  async function get(path: string, asked = '') {
    const first = await ask(path + asked);
    if (![301, 302, 307, 308].includes(first.status)) return first;
    await first.body?.cancel();
    const to = new URL(first.headers.get('location') ?? '', at.origin + path);
    return to.origin === at.origin && to.pathname === `${path}/` && to.search === asked ? ask(to.pathname + asked) : null;
  }
  async function one(file: Exported) {
    const lost = file.path === '/404.html', path = lost ? `/${randomUUID()}` : file.path, asked = file.headers === 'page' && !lost ? '?q=a%20b' : '', name = lost ? 'A wrong address' : file.path;
    const reply = await get(path, asked).catch(() => undefined);
    if (!reply) { found.wrong.push(reply === null ? `${name} leads somewhere else.` : `${name} gave no answer.`); return; }
    if (reply.status !== (lost ? 404 : 200)) { await reply.body?.cancel(); found.wrong.push(`${name} gave ${reply.status}.`); return; }
    const sum = createHash('sha256');
    try { for await (const piece of reply.body ?? []) sum.update(piece); } catch { found.wrong.push(`${name} ended early.`); return; }
    if (sum.digest('hex') !== file.sha256) found.wrong.push(`${name} isn’t what was exported.`);
    if (reply.headers.get('content-type')?.split(';')[0]!.trim().toLowerCase() !== file.type.split(';')[0]) found.wrong.push(`${name} is sent as ${reply.headers.get('content-type') ?? 'nothing in particular'}.`);
    for (const [header, value] of Object.entries(headers[file.headers])) if (reply.headers.get(header)?.toLowerCase() !== value.toLowerCase()) found.headers.push(`${name}: ${header} is ${reply.headers.get(header) ?? 'missing'}.`);
  }
  await Promise.all(Array.from({ length: 8 }, async () => { for (let file; (file = left.pop());) await one(file); }));
  found.wrong.sort(); found.headers.sort();
  return found;
}

if (import.meta.main) {
  const [what, folder, address] = process.argv.slice(2);
  try {
    if (what === 'nginx' && folder && !address) process.stdout.write(nginx(await checkExport(resolve(folder))));
    else if (what === 'check' && folder && address) {
      const { files, ...record } = await checkExport(resolve(folder)), { wrong, headers } = await checkHost(address, { files, ...record }), few = (list: string[]) => [...list.slice(0, 20), ...(list.length > 20 ? [`and ${list.length - 20} more`] : [])].map(l => `  ${l}`).join('\n');
      if (wrong.length) console.log(`Not right:\n${few(wrong)}`);
      if (headers.length) console.log(`Headers to set:\n${few(headers)}`);
      if (!wrong.length && !headers.length) console.log(`All ${files.length} files are there, with their headers.`); else process.exitCode = 1;
    } else { console.error('node apps/site/src/host.ts nginx <exported folder>\nnode apps/site/src/host.ts check <exported folder> <address>'); process.exitCode = 2; }
  } catch (error) { console.error((error as Error).message); process.exitCode = 1; }
}
