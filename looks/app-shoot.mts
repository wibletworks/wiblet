// Pictures of the admin as it is on this branch, with invented content. A trial branch only.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { start } from '../apps/admin/example/serve.ts';
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
const { build } = createRequire(join(import.meta.dirname, '../apps/admin/package.json'))('esbuild');
const out = await build({ entryPoints: [join(import.meta.dirname, 'app-page.tsx')], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning', nodePaths: [join(import.meta.dirname, '../apps/admin/node_modules')] });
const server = createServer((q, s) => { const ext = /\.(js|css)$/.exec(q.url!)?.[0]; s.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : ext ? 'text/css' : 'text/html; charset=utf-8' }).end(ext ? out.outputFiles.find((f: any) => f.path.endsWith(ext))!.contents : '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/a.css"><div id="root"></div><script type="module" src="/a.js"></script>'); });
await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
const bench = `http://127.0.0.1:${(server.address() as any).port}/`, site = await start(0), b = await chromium.launch();
const only = (await (await import("node:fs/promises")).readFile(join(import.meta.dirname, "only.txt"), "utf8")).trim().split(",").filter(Boolean); if (!only.length) only.push("*");
const say = (name: string, buf: Buffer) => { const t = buf.toString('base64'); console.log(`@@ ${name} ${t.length}`); for (let i = 0; i < t.length; i += 4000) console.log(`@@+${t.slice(i, i + 4000)}`); console.log('@@ end'); };
type Step = (p: any) => Promise<unknown>;
const none: Step = async () => {}, tick: Step = async p => { for (const c of await p.locator('.wb-changes input[type=checkbox]').all()) if (!await c.isChecked() && await c.isEnabled()) await c.check().catch(() => {}); };
const jobs: [string, string, Step][] = [
  ['list', bench, none], ['editor', bench + '#/exhibitions/tides', async p => { await p.frameLocator('iframe').locator('h1').first().waitFor(); }], ['structure', bench + '#/structure', none], ['installation', bench + '#/installation', none], ['agents', bench + '#/agents', none], ['releases', bench + '#/releases', none], ['claim', bench + '?claim', none],
  ...([['people', '#/people'], ['person', '#/people/u-kit'], ['person-you', '#/people/u-jo'], ['person-old', '#/people/u-ana'], ['account', '#/account'], ['pictures', '#/pictures'], ['picture', '#/pictures/pic-0'], ['picture-bare', '#/pictures/pic-1'], ['pictures-nodesc', '#/pictures/~no-description']] as const).map(([n, h]): [string, string, Step] => [n, bench + h, none]),
  ['general', bench + '#/installation', none], ['general-end', bench + '#/installation', async p => { await p.evaluate('document.querySelector(".wb-body").scrollTop=9999'); }],
  ['people-end', bench + '#/people', async p => { await p.evaluate('document.querySelector(".wb-body").scrollTop=9999'); }], ['person-end', bench + '#/people/u-kit', async p => { await p.evaluate('document.querySelector(".wb-body").scrollTop=9999'); }],
  ['approve', bench + '#/installation', async p => { await p.getByRole('combobox', { name: /Who may approve/ }).selectOption('other'); await p.getByRole('dialog').waitFor(); }],
  ['invite', bench + '#/people', async p => { await p.getByRole('button', { name: 'Invite someone' }).click(); await p.getByLabel('Their name').fill('Noor Vale'); await p.getByRole('checkbox', { name: /Editor/ }).check(); }],
  ['invited', bench + '#/people', async p => { await p.getByRole('button', { name: 'Invite someone' }).click(); await p.getByLabel('Their name').fill('Noor Vale'); await p.getByLabel('Their email address').fill('noor@example.test'); await p.getByRole('checkbox', { name: /Editor/ }).check(); await p.getByRole('button', { name: 'Make the invitation link' }).click(); await p.getByRole('button', { name: 'Copy link' }).waitFor(); }],
  ['remove', bench + '#/people/u-kit', async p => { await p.getByRole('button', { name: 'Take it away' }).click(); }], ['takeback', bench + '#/people', async p => { await p.getByRole('button', { name: /invitation for Mira/ }).click(); }],
  ['password', bench + '#/account', async p => { await p.getByRole('button', { name: 'Change password' }).click(); }],
  ['add', bench + '#/pictures', async p => { await p.getByRole('button', { name: 'Add pictures' }).first().click(); }],
  ['choose', bench + '#/exhibitions/tides', async p => { const s = p.getByRole('button', { name: 'Show fields' }); if (await s.count()) await s.click(); await p.getByRole('button', { name: /Choose or add/ }).first().click(); await p.waitForTimeout(600); }],
  ['replace', bench + '#/pictures/pic-0', async p => { await p.getByRole('button', { name: 'Put another in its place' }).click(); await p.waitForTimeout(400); await p.getByRole('dialog').getByRole('button', { name: /Harbour at five/ }).click(); await p.waitForTimeout(200); const u = p.getByRole('dialog').getByRole('button', { name: /^(Use|Choose)/ }); if (await u.count()) await u.first().click(); await p.waitForTimeout(400); }],
  ['menu', bench + '#/exhibitions', async p => { const m = p.getByRole('button', { name: 'Menu' }); if (await m.isVisible()) await m.click(); }], ['menu-settings', bench + '#/account', async p => { const m = p.getByRole('button', { name: 'Menu' }); if (await m.isVisible()) await m.click(); }],
  ['join', bench + '?join', none],
  ['field', site.url + '#/exhibitions/tides', async p => { await p.frameLocator('iframe').locator('[data-wb-part=opens]').first().click(); await p.waitForTimeout(400); }],
  ...([['choice', 'artist:'], ['cover', 'cover:'], ['title', 'title:'], ['text', 'summary:']] as const).map(([n, o]): [string, string, Step] => [n, site.url + '#/exhibitions/tides', async p => { const f = p.frameLocator('iframe'); await (n === 'title' ? f.locator('h1') : f.locator(`[data-wb-occurrence^="${o}"]`)).first().click(); await p.waitForTimeout(500); }]),
  ['calendar', site.url + '#/exhibitions/tides', async p => { await p.frameLocator('iframe').locator('[data-wb-part=opens]').first().click(); await p.getByRole('button', { name: 'Choose Opens from a calendar' }).first().click(); await p.waitForTimeout(400); }],
  ['review', site.url + '#/review/tides', tick],
  ['copy', site.url + '#/review/tides', async p => { await p.getByRole('checkbox', { name: 'Everything in Tides', exact: true }).check(); await p.getByRole('button', { name: /^Send/ }).click(); await p.waitForTimeout(1200); }],
];
const looks: [string, object][] = [['', { viewport: { width: 1440, height: 900 } }], ['-phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }], ['-ink', { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }], ['-phoneink', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark' }], ['-small', { viewport: { width: 1100, height: 700 } }]];
await Promise.all(looks.map(async ([tail, options]) => { for (const [name, url, step] of jobs) {
  if (!only.includes("*") && !only.includes(name + tail)) continue;
  if (['-ink', '-phoneink', '-small'].includes(tail) && !['editor', 'list', 'review', 'field'].includes(name) && only.includes("*")) continue;
  const c = await b.newContext(options), p = await c.newPage(); p.setDefaultTimeout(4000); p.on('pageerror', (e: Error) => console.log('PAGE ERROR', name + tail, e.message));
  try { await p.goto(url); await p.locator('h1').first().waitFor(); await p.waitForTimeout(700); await step(p); await p.waitForTimeout(300); } catch (e) { console.log('step Error', name + tail, String(e).slice(0, 200)); }
  say(name + tail, await p.screenshot({ type: 'jpeg', quality: 80 }));
  if (await p.evaluate('document.documentElement.scrollWidth > innerWidth')) console.log('wide', name + tail);
  await c.close();
} }));
await b.close(); await site.stop(); server.close(); process.exit(0);
