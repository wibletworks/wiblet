import { execFile, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Installs what it needs, builds the site from this checkout's guides, then shows it on this computer only. See README.md.

const HERE = fileURLToPath(new URL('./', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'text/xml; charset=utf-8' };
// The browser itself refuses anything from elsewhere. Docusaurus sets the colour scheme with a script in the page.
const HEADERS = { 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' };

/** Started with Node, because pnpm would first install all of Wiblet to run a script at the root. */
function install(): void {
  const { packageManager } = JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8')) as { packageManager: string };
  const run = (command: string, ...before: string[]) => spawnSync(command, [...before, 'install', '--frozen-lockfile', '--ignore-scripts'], { cwd: HERE, stdio: 'inherit', shell: process.platform === 'win32' });
  if (!existsSync(join(HERE, 'node_modules'))) console.log('The first time, this installs about 280 MB of packages into tools/docs-site/, which needs a network. Then it builds the guides and opens them.\n');
  // npx comes with Node. On Windows a missing command is a status, not an error.
  let { status, error } = run('pnpm');
  if (error || status === 9009 || process.platform === 'win32' && status === 1) ({ status, error } = run('npx', '--yes', packageManager));
  if (error || status !== 0) throw new Error('The packages for this site couldn’t be installed. The reason is above. The first time needs a network.');
}

export function build(): void {
  const docusaurus = join(HERE, 'node_modules/@docusaurus/core/bin/docusaurus.mjs');
  // Without the first, Docusaurus asks npm for newer versions. Without the second, a link checked in an earlier build isn't checked again.
  const { status, error } = spawnSync(process.execPath, [docusaurus, 'build', '--out-dir', 'dist'], { cwd: HERE, stdio: 'inherit', env: { ...process.env, NO_UPDATE_NOTIFIER: '1', DOCUSAURUS_NO_PERSISTENT_CACHE: 'true' } });
  if (error) throw error;
  if (status !== 0) throw new Error('The guides couldn’t be built. The reason is above.');
}

export async function serve(folder: string, port: number) {
  const root = await realpath(folder);
  const read = async (path: string) => { const file = await realpath(join(root, path)); if (!file.startsWith(root + sep)) throw new Error('outside'); return { body: await readFile(file), type: TYPES[extname(file)] ?? 'application/octet-stream' }; };
  const server = createServer(async (req, res) => {
    const send = (status: number, headers: Record<string, string>, body: string | Buffer = '') => { res.writeHead(status, { ...HEADERS, ...headers, 'content-length': String(Buffer.byteLength(body)) }).end(req.method === 'HEAD' ? undefined : body); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { allow: 'GET, HEAD' });
    let path: string;
    try { path = decodeURIComponent(req.url!.split('?', 1)[0]!); } catch { return send(400, {}); }
    try { const { body, type } = await read(path.endsWith('/') ? `${path}index.html` : path); return send(200, { 'content-type': type }, body); } catch { /* Not a file. */ }
    if (/^\/[\w./-]*[\w-]$/.test(path) && !path.startsWith('//')) try { await read(`${path}/index.html`); return send(301, { location: `${path}/` }); } catch { /* Not a guide. */ }
    const missing = await read('404.html').catch(() => ({ body: 'Not found', type: 'text/plain; charset=utf-8' }));
    send(404, { 'content-type': missing.type }, missing.body);
  });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  return { origin: `http://127.0.0.1:${(server.address() as { port: number }).port}`, stop: () => new Promise<void>(done => { server.close(() => done()); server.closeAllConnections(); }) };
}

if (import.meta.main) {
  const port = Number(process.env.DOCS_PORT ?? 4330);
  const only = process.argv.includes('--build-only');
  try {
    // Before building, because a site that is already open is read from the folder a build empties.
    if (!only) await (await serve(HERE, port)).stop();
    install();
    build();
    if (!only) {
      const { origin } = await serve(join(HERE, 'dist'), port);
      console.log(`\nWiblet's guides: ${origin}/\nOnly this computer can open them. Stop with Ctrl+C.`);
      if (process.stdout.isTTY && !process.argv.includes('--no-open')) {
        const [command, ...args] = process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['cmd', '/c', 'start', ''] : ['xdg-open'];
        execFile(command!, [...args, `${origin}/`], () => { /* The address is printed above. */ });
      }
    }
  } catch (error) {
    console.error((error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? `Another program has port ${port}. Try DOCS_PORT=4400 node tools/docs-site/start.mts` : (error as Error).message);
    process.exitCode = 1;
  }
}
