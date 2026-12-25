import { readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { Broken, pagesAs, sound, type Project, type View } from './project.ts';
import { keepTypes } from './types.ts';

/** In seconds. Whoever just saved a loop without an end shouldn’t wait long to read about it, and nothing newer is looked at before. */
const PATIENCE = 60;
export const POLICY = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** Asks for the version the page was drawn from, and draws it again when that changes. */
const SCRIPT = `const bar = document.getElementById('wiblet-bar'), mine = bar.dataset.version;
setInterval(() => fetch('/_wiblet/version', { cache: 'no-store' }).then(r => r.text()).then(now => { if (now !== mine) location.reload(); })
  .catch(() => { bar.dataset.stale = ''; bar.textContent = 'The preview has stopped, so this page may be out of date.'; }), 500);`;
const BAR = 'position:fixed;inset:auto 0 0 0;z-index:2147483647;margin:0;max-height:60vh;overflow:auto;padding:10px 16px;color:#fff;font:14px/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere';
/** What an editor could press, for a developer to see. The admin has its own way to show it. */
const MARKS = '<style>[data-wb-occurrence]{outline:2px dashed #8a1f11;outline-offset:3px}</style>';
const WAYS: { [as in View]: string } = { visitors: 'as visitors', editor: 'as an editor', empty: 'before anything is written' };
const esc = (v: string) => v.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** Draws the fixtures through the project's own template on this computer, again after every change. `tell` gets each outcome. */
export async function preview(at: string, o: { port: number; publicPort?: number; listen?: string; tell(said: string): void }) {
  const dir = resolve(at);
  /** The last version that passed, and what is wrong with the newest one if that didn't. */
  const run = Date.now().toString(36);
  let good: { project: Project; pages: Map<string, { html?: string; stopped?: string }>; lost?: string | undefined } | null = null, as: View = 'visitors', trouble: string | null = null, version = 0, origin = '', stopped = false;
  /** All pages, the way they are looked at when they are done: someone can choose another meanwhile. */
  const drawn = async (project: Project): Promise<NonNullable<typeof good>> => { const way = as, { pages, lost } = await pagesAs(project, way, PATIENCE); return way === as ? { project, pages: new Map(pages.map(({ path, ...is }) => [path, is])), lost } : drawn(project); };

  const look = async () => {
    try {
      const project = await sound(at, PATIENCE); keepTypes(project);
      good = await drawn(project);
      o.tell(`${trouble ? 'Mended. ' : ''}${project.name}: ${project.pages.length} ${project.pages.length === 1 ? 'page' : 'pages'}. ${origin}${project.pages[0]}`);
      trouble = null;
    } catch (error) {
      trouble = error instanceof Broken ? error.message : `The project could not be read: ${(error as Error).message}`;
      o.tell(`${trouble}\n\n${good ? 'Still showing the last version that worked, marked as out of date.' : 'There is nothing to show yet.'}`);
    }
    version++;
  };
  /** What is in the folder now. Looking is cheap, and unlike a watcher it works the same on every disk and in a container. */
  const state = () => {
    const seen: string[] = [];
    const walk = (folder: string) => { for (const e of readdirSync(folder, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'dist' || e.name === 'node_modules' || e.name === 'wiblet-env.d.ts') continue;
      const file = join(folder, e.name);
      if (e.isDirectory()) walk(file); else { const s = statSync(file, { throwIfNoEntry: false }); seen.push(`${file} ${s?.mtimeMs} ${s?.size}`); }
    } };
    try { walk(dir); } catch { seen.push('changing'); }
    return seen.join('\n');
  };

  const server = createServer(async (req, res) => {
    const send = (status: number, type: string, body: string) => { res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'content-security-policy': POLICY, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }).end(body); };
    if (`http://${req.headers.host}` !== origin) return send(403, 'text/plain', `wrong-host. The preview is at ${origin}`);
    const [path = '/', query] = req.url!.split('?', 2);
    if (req.method !== 'GET') return send(405, 'text/plain', 'only GET');
    if (path === '/_wiblet/version') return send(200, 'text/plain', `${run}-${version}`);
    if (path === '/_wiblet/preview.js') return send(200, 'text/javascript', SCRIPT);
    // Links between the pages don’t say it, so it stays until another is chosen.
    const asked = new URLSearchParams(query).get('as'); if (asked !== null && Object.hasOwn(WAYS, asked) && asked !== as) {
      as = asked as View; const { project } = good ?? {};
      try { if (project) { const next = await drawn(project); if (good?.project === project) good = next; } } catch (error) { trouble = error instanceof Broken ? error.message : String((error as Error).message); }
    }
    const ways = `See it ${(Object.keys(WAYS) as View[]).map(w => w === as ? `<b>${WAYS[w]}</b>` : `<a style="color:inherit" href="?as=${w}">${WAYS[w]}</a>`).join(' · ')}`;
    const bar = `<div id="wiblet-bar" data-version="${run}-${version}"${trouble ? ' data-stale role="alert"' : ''} style="${BAR};background:${trouble ? '#8a1f11' : '#1c1b17'}">${trouble
      ? `${good ? 'Out of date. This is the last version that worked.' : 'Nothing to show yet.'}\n\n${esc(trouble)}` : `Preview of invented fixtures. ${ways}${good && !good.pages.has(path) ? `\nThere is no page ${esc(path)}.` : ''}`}</div><script src="/_wiblet/preview.js"></script>`;
    const page = good?.pages.get(path), html = page ? page.html : good?.lost;
    if (page?.stopped !== undefined) return send(500, 'text/html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Preview</title></head><body>${bar}<h1>This page stops</h1><p>${esc(WAYS[as])}: ${esc(page.stopped)}</p><p>Any field can be empty while someone is still writing. <code>check</code> names the line.</p></body></html>`);
    if (html !== undefined) return send(page ? 200 : 404, 'text/html', html.replace(/<body[^>]*>/, body => body + (as === 'visitors' ? '' : MARKS) + bar));
    const links = [...good?.pages.keys() ?? []].map(p => `<li><a href="${p}">${p}</a></li>`).join('');
    send(good ? 404 : 500, 'text/html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Preview</title></head><body>${bar}<h1>${good ? 'No such page' : 'This project doesn’t work yet'}</h1><ul>${links}</ul></body></html>`);
  });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(o.port, o.listen ?? '127.0.0.1', ok); });
  origin = `http://127.0.0.1:${o.publicPort ?? (server.address() as { port: number }).port}`;

  let before = state();
  await look();
  // One at a time and always from what is there now, so an older version can't replace a newer one.
  const watching = (async () => {
    while (!stopped) {
      await new Promise(r => setTimeout(r, 250));
      const now = state();
      if (now === before || stopped) continue;
      before = now;
      await look();
    }
  })();
  return { origin, async stop() { stopped = true; server.close(); server.closeAllConnections(); await watching; } };
}
