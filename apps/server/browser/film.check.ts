import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digestOf, sha256, writeDelivery, type Manifest } from '../../../internal/publishing/delivery.ts';
import { filmFrame, type Film } from '../../../internal/publishing/players.ts';
import { serveSite } from '../../site/src/serve.ts';

// A film on a published page in Chromium: the real page server and its policy. YouTube and Vimeo are doubles, because no check may depend on them.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const folder = mkdtempSync(join(tmpdir(), 'wiblet-film-')), tide: Film = { from: 'youtube', id: 'abc_DEF-123', title: 'Low tide, “at six”' }, wall: Film = { from: 'vimeo', id: '12345678', title: 'The long wall' };
let site: Awaited<ReturnType<typeof serveSite>>, browser: any;
const page = (inner: string) => Buffer.from(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Films</title><main style="max-width:640px;margin:auto"><h1>Films</h1><p><a href="#x">Before</a></p>${inner}<p><a href="#y">After</a></p></main></html>`);
before(async () => {
  const both = page(filmFrame(tide) + filmFrame(wall)), one = page(filmFrame(wall)), missing = Buffer.from('<p>Not here</p>');
  const manifest: Manifest = { format: 1, content: sha256('x'), design: sha256('d'), media: [], missing: sha256(missing), pages: [{ path: '/', label: 'Both', file: sha256(both), players: ['youtube', 'vimeo'] }, { path: '/one', label: 'One', file: sha256(both), players: ['vimeo'] }, { path: '/wall', label: 'Wall', file: sha256(one), players: ['vimeo'] }] };
  await writeDelivery(folder).activate({ digest: digestOf(manifest), manifest, files: new Map([both, one, missing].map(f => [sha256(f), f])) }, { expected: -1, bundle: digestOf(manifest), approved: null, operationId: 'x', actor: 'kit', by: 'Kit', at: '2026-12-25T09:00:00Z' }, async () => {});
  site = await serveSite(folder, 0); browser = await chromium.launch();
});
after(async () => { await browser?.close(); await site?.stop(); rmSync(folder, { recursive: true, force: true }); });

/** A visitor, and everything their browser asked of anyone else. */
async function visit(path: string, width = 1000) {
  const context = await browser.newContext({ viewport: { width, height: 900 } }), visitor = await context.newPage(), asked: { url: string; referer?: string }[] = [], refused: string[] = []; visitor.setDefaultTimeout(8000);
  await context.route((url: URL) => url.origin !== site.origin, (route: any) => { const r = route.request(); asked.push({ url: r.url(), referer: r.headers().referer }); return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Player</title><p>It plays.' }); });
  visitor.on('console', (m: any) => { if (/Content Security Policy/i.test(m.text())) refused.push(m.text()); }); await visitor.goto(site.origin + path); return { visitor, asked, refused, close: () => context.close() };
}
const frame = (visitor: any, title: string) => visitor.frameLocator(`iframe[title="${title}"]`);

test('nothing is asked of YouTube or Vimeo until a visitor asks for the film, which the keyboard can do', async () => {
  const { visitor, asked, refused, close } = await visit('/');
  try {
    await frame(visitor, tide.title).getByText('Play the film').waitFor(); await frame(visitor, wall.title).getByText('It comes from Vimeo, which then learns of your visit.').waitFor(); await visitor.waitForTimeout(500); assert.deepEqual([asked, refused], [[], []]);
    if (process.env.WIBLET_SHOTS) await visitor.screenshot({ path: join(process.env.WIBLET_SHOTS, 'film-page.png'), fullPage: true });
    await visitor.getByRole('link', { name: 'Before' }).focus(); await visitor.keyboard.press('Tab'); if (process.env.WIBLET_SHOTS) await visitor.screenshot({ path: join(process.env.WIBLET_SHOTS, 'film-focus.png') }); await visitor.keyboard.press('Enter'); await frame(visitor, tide.title).getByText('It plays.').waitFor();
    // YouTube is told which site this is, or it plays nothing, and not which page.
    assert.deepEqual(asked, [{ url: `https://www.youtube-nocookie.com/embed/${tide.id}?autoplay=1&rel=0`, referer: `${site.origin}/` }]); assert.deepEqual(refused, []); assert.equal(visitor.url(), `${site.origin}/`); await frame(visitor, wall.title).getByText('Play the film').waitFor();
  } finally { await close(); }
});

test('a page may bring only the player it has a film for', async () => {
  const { visitor, asked, refused, close } = await visit('/one');
  try {
    await frame(visitor, tide.title).getByText('Play the film').click(); for (let n = 0; !refused.length && n < 50; n++) await visitor.waitForTimeout(100); assert.match(refused[0]!, /youtube-nocookie/); assert.deepEqual(asked, []);
    await frame(visitor, wall.title).getByText('Play the film').click(); await frame(visitor, wall.title).getByText('It plays.').waitFor(); assert.equal(asked.length, 1);
  } finally { await close(); }
});

test('it fits a phone and keeps the shape of a film', async () => {
  const { visitor, close } = await visit('/wall', 390);
  try { const box = await visitor.locator('iframe').boundingBox(); assert.ok(box.width <= 390 && Math.abs(box.width / box.height - 16 / 9) < .02); assert.ok(await frame(visitor, wall.title).locator('html').evaluate((h: any) => h.scrollHeight <= h.clientHeight + 1 && h.scrollWidth <= h.clientWidth)); if (process.env.WIBLET_SHOTS) await visitor.screenshot({ path: join(process.env.WIBLET_SHOTS, 'film-phone.png') }); } finally { await close(); }
});
