import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { brandFile } from '../src/brand/files.ts';
import { FORMS } from './first-launch-link.ts';

/** Serves first-launch-page.tsx and the brand’s drawings from this computer. */
export async function stand() {
  const out = await build({ entryPoints: [fileURLToPath(new URL('first-launch-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url!, 'http://x'), drawing = brandFile(pathname), ext = /\.(js|css)$/.exec(pathname)?.[0];
    res.writeHead(200, { 'content-type': drawing ? drawing.type : ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' })
      .end(drawing ? drawing.bytes : ext ? out.outputFiles.find(f => f.path.endsWith(ext))!.contents : '<!doctype html><html lang="en"><title>Wiblet</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><link rel="icon" href="data:,"><style>html,body{height:100%;margin:0}#root{height:100dvh}</style><div id="root"></div><script type="module" src="/a.js"></script>');
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  return { at: (moment: string) => `${url}?at=${moment}${FORMS[moment] ?? ''}`, stop: () => { server.closeAllConnections(); server.close(); } };
}
