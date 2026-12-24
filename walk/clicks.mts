// Counts what one person presses to publish a new entry with nine filled fields, and takes pictures. A trial branch only.
import { execFile, spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
const root = process.argv[2]!, { freePort } = await import(join(root, 'apps/server/src/local.ts'));
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
const PORT = String(await freePort()), SITE_PORT = String(await freePort()), url = `http://127.0.0.1:${PORT}/workbench/`;
const env = { ...process.env, WIBLET_LOCAL_COPY: '1', PORT, SITE_PORT }, tool = join(root, 'apps/server/src/wiblet.ts');
const wiblet = async (...args: string[]) => (await promisify(execFile)('node', [tool, ...args], { cwd: root, env })).stdout;
const program = (ready: string, ...args: string[]) => new Promise<void>((ok, no) => { const c = spawn('node', [tool, ...args], { cwd: root, env }); c.once('close', x => no(new Error(`ended ${x}`))); for (const s of [c.stdout!, c.stderr!]) s.on('data', d => { if (String(d).includes(ready)) ok(); }); });
const say = (name: string, buf: Buffer) => { const t = buf.toString('base64'); console.log(`@@ ${name} ${t.length}`); for (let i = 0; i < t.length; i += 4000) console.log(`@@+${t.slice(i, i + 4000)}`); console.log('@@ end'); };
const tag = process.argv[3]!;

await program(url, 'start');
const browser = await chromium.launch();
const visit = async (width: number, height: number) => { const p = await (await browser.newContext({ viewport: { width, height } })).newPage(); p.setDefaultTimeout(10_000); await p.goto(url); return p; };
const shot = async (p: any, name: string) => { await p.waitForTimeout(400); say(`${tag}-${name}`, await p.screenshot({ type: 'jpeg', quality: 78 })); if (await p.evaluate('document.documentElement.scrollWidth > innerWidth')) console.log('WIDE', name); };
const page = await visit(1440, 900), ada = ['Ada Example', 'ada@example.test', 'synthetic words for ada'];
const code = /^\S+/.exec(await wiblet('claim'))![0];
for (const [l, v] of [['Code', code], ['Your name', ada[0]], ['Email', ada[1]], ['Password', ada[2]]]) await page.getByLabel(l, { exact: true }).fill(v);
await page.getByRole('button', { name: 'Claim it' }).click(); await page.getByRole('heading', { name: 'This installation', level: 1, exact: true }).waitFor();
// The gallery with two more fields, so an entry has nine.
const nine = join(root, '.wiblet-local/nine'); cpSync(join(root, 'projects/gallery'), nine, { recursive: true });
const j = join(nine, 'wiblet.json'), s = join(nine, 'template/site.ts');
writeFileSync(j, readFileSync(j, 'utf8').replace('      { "id": "room"', '      { "id": "hours", "label": "Hours", "type": "text" },\n      { "id": "entry", "label": "Entry", "type": "text" },\n      { "id": "room"'));
writeFileSync(s, readFileSync(s, 'utf8').replace("+ `<p class=\"room\"${m.at('room'", "+ `<p${m.at('hours', id, 'hours')}>${m.value(body, 'hours', 'No hours yet')}</p><p${m.at('entry', id, 'entry')}>${m.value(body, 'entry', 'No entry yet')}</p>`\n      + `<p class=\"room\"${m.at('room'"));
const x = join(nine, 'fixtures.json'); writeFileSync(x, readFileSync(x, 'utf8').replaceAll('"room":', '"hours": "", "entry": "", "room":'));
console.log(await wiblet('import', nine));
await wiblet('publishing'); await program(`:${SITE_PORT}`, 'site');
await page.reload(); await page.getByRole('link', { name: 'All exhibitions' }).click();
await page.getByLabel('Title of the new exhibition').fill('Salt paper'); await page.getByRole('button', { name: 'Create exhibition' }).click();
await page.locator('.wb-bar h1').getByText('Salt paper', { exact: true }).waitFor(); await shot(page, '1-new');
const box = (name: string) => page.getByRole('textbox', { name, exact: true });
await page.getByRole('combobox', { name: 'Artist' }).selectOption({ label: 'Oona Blyth' });
await box('Opens').fill('14 aug 2027'); await page.keyboard.press('Enter'); await box('Closes').fill('3 oct 2027'); await page.keyboard.press('Enter');
await box('Hours').click(); await page.keyboard.type('Ten until', { delay: 30 }); await shot(page, '2-typing');
await box('Hours').fill('Ten until five'); await box('Entry').fill('Free'); await box('Room').fill('Rope room');
await page.locator('[data-field=cover] select').selectOption('stacked-bowls'); await page.locator('[data-field=cover]').getByLabel('Description for people who can’t see it').fill('Four bowls in a stack.');
await box('Description').fill('Bowls, and what they carried.'); await page.waitForTimeout(700); await page.locator('.wb-status').getByText(/Saved to draft/).first().waitFor(); await shot(page, '3-filled');
const login = async (w: number, h: number) => { const p = await visit(w, h); await p.getByLabel('Email').fill(ada[1]); await p.getByLabel('Password').fill(ada[2]); await p.getByRole('button', { name: 'Sign in' }).click(); await p.locator('.wb-list').getByRole('link', { name: 'Salt paper' }).click(); return p; };
const phone = await login(390, 844); await phone.frameLocator('iframe').getByText('Rope room').waitFor(); await shot(phone, '3-filled-phone'); await phone.getByRole('button', { name: /^Show fields/ }).click(); await shot(phone, '3-fields-phone');
let n = 0; const pressed: string[] = [];
const press = async (l: any, what: string) => { await l.click(); n++; pressed.push(what); };
const go = page.getByRole('link', { name: /^Review (changes|and publish)$/ }), words = await go.innerText();
await press(go, words); await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor(); await shot(page, '4-review-arrive');
await phone.evaluate(h => { location.hash = h; }, await page.evaluate('location.hash')); await phone.getByRole('heading', { name: 'Choose what goes in' }).waitFor(); await shot(phone, '4-review-phone');
const main = page.getByRole('button', { name: /^(Publish \d|Send \d)/ });
if (!/ 9 /.test(await main.innerText())) for (const c of await page.locator('.wb-changes input[type=checkbox]').all()) if (!await c.isChecked()) await press(c, 'tick');
await shot(page, '5-review-ready');
const show = page.getByRole('button', { name: /^Show changes/ }); if (await show.count()) { await show.first().click(); await shot(page, '5-review-open'); await page.getByRole('button', { name: /^Hide changes/ }).first().click(); } // Not counted: nobody has to.
await press(main, await main.innerText());
for (const name of ['Approve this copy for Test site', 'Publish to Test site']) if (pressed[0] === 'Review changes') { const b = page.getByRole('button', { name, exact: true }); await b.waitFor(); await shot(page, `6-${name.split(' ')[0]}`); await press(b, name); }
await page.getByRole('heading', { name: 'Published and checked' }).waitFor(); await shot(page, '7-published');
await phone.evaluate(h => { location.hash = h; }, await page.evaluate('location.hash')); await phone.getByRole('heading', { name: 'Published and checked' }).waitFor(); await shot(phone, '7-published-phone');
console.log(`CLICKS ${tag}: ${n}: ${pressed.join(' > ')}`);
process.exit(0);
