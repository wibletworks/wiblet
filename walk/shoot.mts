// Pictures of the rebuilt screens, on the real server with invented content. A trial branch only.
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addColleague } from '../apps/server/src/colleague.ts';
import { importSite } from '../apps/server/src/import.ts';
import { newClaimCode } from '../apps/server/src/installation.ts';
import { colleagueLogin } from '../apps/server/src/local.ts';
import { installedPublishing, openPublishing, openStages } from '../apps/server/src/releases/installed.ts';
import { bare, run } from '../apps/server/test/installation-kit.ts';
import { moved } from '../apps/admin/browser/still.ts';
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT!, 'package.json'))('playwright');
const file = (p: string) => join(import.meta.dirname, '..', p), work = mkdtempSync(join(tmpdir(), 'looks-'));
const say = (name: string, buf: Buffer) => { const t = buf.toString('base64'); console.log(`@@ ${name} ${t.length}`); for (let i = 0; i < t.length; i += 4000) console.log(`@@+${t.slice(i, i + 4000)}`); console.log('@@ end'); };
const b = await chromium.launch(), ada = { name: 'Ada Marsh', email: 'ada@example.test', password: 'synthetic words for ada' }, pass = 'more synthetic words here';
const WIDE = { viewport: { width: 1280, height: 800 } }, PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, INK = { ...WIDE, colorScheme: 'dark' }, PHONE_INK = { ...PHONE, colorScheme: 'dark' };
type Step = (p: any) => Promise<unknown>;
let on: any;
const known = new Map<string, any>(); // One sign-in for each person, because too many from one address are refused.
const open = async (look: object, who?: { email: string; password: string } | null, hash = '') => {
  const key = who ? `${on.origin} ${who.email}` : '';
  if (who && !known.has(key)) {
    const c = await b.newContext(), q = await c.newPage(); await q.goto(`${on.origin}/workbench/`); await q.getByLabel('Email').fill(who.email); await q.getByLabel('Password').fill(who.password); await q.getByRole('button', { name: 'Sign in' }).click();
    await q.getByRole('navigation', { name: 'Admin' }).waitFor({ state: 'attached' }); known.set(key, await c.storageState()); await c.close();
  }
  const p = await (await b.newContext({ ...look, ...(who ? { storageState: known.get(key) } : {}) })).newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => console.log('## PAGE ERROR', e.message));
  await p.goto(`${on.origin}/workbench/${hash}`); if (who) await p.locator('h1').first().waitFor();
  return p;
};
const take = async (p: any, name: string) => { await p.waitForTimeout(350); say(name, await p.screenshot()); if (await p.evaluate('document.documentElement.scrollWidth > innerWidth')) console.log('## WIDE', name); };
const shoot = async (name: string, look: object, who: any, hash: string, step: Step = async () => {}) => {
  const p = await open(look, who, hash);
  try { await p.waitForTimeout(600); await step(p); } catch (e) { console.log('## STEP', name, String(e).slice(0, 300)); }
  await take(p, name); await p.context().close();
};
const everywhere = (name: string, who: any, hash: string, step?: Step, looks = 'wpik') => [['w', '', WIDE], ['p', '-phone', PHONE], ['i', '-ink', INK], ['k', '-phone-ink', PHONE_INK]].filter(l => looks.includes(l[0] as string)).map(([, tail, look]) => [name + tail, look, who, hash, step] as const);

// An installation with only its owner and nothing else.
let state = await bare(); on = await run(state, file('apps/admin/connected/installed.tsx'), { publishing: installedPublishing({ delivery: join(work, 'delivery'), builds: join(work, 'designs') }) });
await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } });
await shoot('general-no-site', WIDE, ada, '#/installation'); await shoot('general-no-site-phone', PHONE, ada, '#/installation');
await importSite(state.database, file('projects/gallery'));
await shoot('people-only-you', WIDE, ada, '#/people'); await shoot('people-only-you-phone', PHONE, ada, '#/people');

// Full.
const p = await open(WIDE, ada);
const post = (path: string, body: unknown): Promise<any> => p.evaluate(([path, body]: any) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, said: await r.json().catch(() => null) })), [path, body]);
const id = () => crypto.randomUUID(), must = (what: string, r: any) => { if (r.status >= 300) console.log('## SETUP', what, JSON.stringify(r)); return r.said; };
await post('/api/schema', { operationId: id(), change: { make: 'collection', label: 'Venue', plural: 'Venues', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' } }).then(r => must('venue', r));
const draw = async (name: string, hue: number, shape: number, words: { credit: string; alt: string }) => {
  const made = await p.evaluate(async ([name, hue, shape, op]: any) => {
    const d: any = (globalThis as any).document, c = d.createElement('canvas'), [w, h] = shape % 3 === 1 ? [900, 1200] : [1200, 900]; c.width = w; c.height = h; const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, `hsl(${hue} 45% 82%)`); sky.addColorStop(1, `hsl(${(hue + 40) % 360} 40% 58%)`); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = `hsl(${(hue + 190) % 360} 35% 30%)`;
    if (shape % 4 === 0) for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(w * (.18 + i * .16), h * .7, w * .07, h * (.1 + i * .03), 0, 0, 7); g.fill(); }
    else if (shape % 4 === 1) { g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 20) g.lineTo(x, h * .62 + Math.sin(x / 90) * h * .06); g.lineTo(w, h); g.fill(); g.beginPath(); g.arc(w * .7, h * .28, w * .09, 0, 7); g.fillStyle = `hsl(${(hue + 20) % 360} 80% 92%)`; g.fill(); }
    else if (shape % 4 === 2) { for (let i = 0; i < 7; i++) g.fillRect(w * .1 + i * w * .12, h * (.25 + (i % 3) * .12), w * .07, h); }
    else { g.translate(w / 2, h / 2); for (let i = 0; i < 9; i++) { g.rotate(.7); g.globalAlpha = .5; g.fillRect(-w * .05, 0, w * .1, h * .42); } }
    const blob = await new Promise<any>(ok => c.toBlob(ok, 'image/webp', .8));
    return fetch(`/api/pictures?${new URLSearchParams({ name, operationId: op })}`, { method: 'POST', body: blob, headers: { 'content-type': 'application/octet-stream' } }).then(async r => ({ status: r.status, said: await r.json().catch(() => null) }));
  }, [name, hue, shape, id()]), said = must(name, made);
  if (said?.id && (words.credit || words.alt)) must('words', await post(`/api/pictures/${said.id}`, { base: 0, label: name, ...words }));
  return said?.id as string;
};
const PICS: [string, number, string, string][] = [['Harbour at low tide', 200, 'Iris Calloway', 'Five hulls on dark mud under a pale sky.'], ['Moon over the estuary', 230, 'Iris Calloway', 'A low moon over dark water.'], ['Rope store', 28, 'Tomas Reve', 'Seven dark posts of different heights.'], ['Folded paper wheel', 340, 'Oona Blyth', 'Strips of paper turned round one point.'], ['Glazed bowls, second firing', 12, 'Oona Blyth', ''], ['Slack water', 185, 'Iris Calloway', 'A still sea with a white sun.'], ['Fence in fog', 95, '', ''], ['Salt wheel', 45, 'Tomas Reve', 'Pale strips turned round one point.'], ['Upper loft before the opening, looking towards the river windows', 265, 'Bo Lindqvist', 'Five round shapes in a row.'], ['Evening ferry', 300, '', ''], ['Yard gate', 150, 'Tomas Reve', 'Dark bars against green.']];
const pics: string[] = []; for (const [i, [name, hue, credit, alt]] of PICS.entries()) pics.push(await draw(name, hue, i, { credit, alt }));
const shows: string[] = []; for (const title of ['Salt paper', 'Rope and tar', 'Slow granite', 'A ladder for rain', 'Low water']) shows.push(must(title, await post('/api/exhibitions', { title, operationId: id() }))?.id);
await openPublishing(state.database, { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, 'http://127.0.0.1:9', 'solo', () => { throw new Error('nobody else'); });
const join_ = async (name: string, email: string, jobs: string[]) => { const { code } = must(name, await post('/api/people', { operationId: id(), change: { do: 'invite', name, email, jobs } }))?.link ?? {}; must(`${name} joins`, { ...(await on.http('POST', '/api/join', { body: { code, password: pass } })), said: null }); };
await join_('Bo Lindqvist', 'bo@example.test', ['editor']); await join_('Cyra Okafor', 'cyra@example.test', ['editor', 'reviewer']); await join_('Dee Whitlock', 'dee@example.test', ['reviewer']); await join_('Emi Tanaka-Fairweather of the Upper Loft', 'emi.with.a.long.address@example.test', ['owner']);
for (const [name, email, jobs] of [['Fenn Adeyemi', 'fenn@example.test', ['editor']], ['Gale Rosen', 'gale@example.test', ['reviewer']]] as const) must(name, await post('/api/people', { operationId: id(), change: { do: 'invite', name, email, jobs } }));
await addColleague(state.database, state.secret, 'ninefold-yard', colleagueLogin(work));
// Put pictures in two entries, by hand.
for (const [n, title] of ['Salt paper', 'Low water'].entries()) { try {
  await p.goto(`${on.origin}/workbench/#/exhibitions/${shows[n ? 4 : 0]}`); await p.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor(); await p.getByRole('button', { name: 'Choose or add a picture' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Harbour at low tide' }).click(); await p.locator('.wb-bar .wb-state').getByText('Saved', { exact: true }).waitFor(); await p.waitForTimeout(900);
} catch (e) { console.log('## SETUP picture', String(e).slice(0, 300)); } }
const bo = { email: 'bo@example.test', password: pass }, harbour = `#/pictures/${pics[0]}`, people = (await (async () => p.evaluate(() => fetch('/api/people').then(r => r.json())))()) as any, idOf = (n: string) => people.people.find((m: any) => m.name === n)?.id;
await p.context().close();

const press = (name: string | RegExp): Step => q => q.getByRole('button', { name, exact: typeof name === 'string' }).click();
const slow = (glob: string): Step => async q => { await q.route(glob, () => {}); await q.reload(); await q.waitForTimeout(1500); }, dead = (glob: string): Step => async q => { await q.route(glob, (r: any) => r.abort()); await q.reload(); await q.waitForTimeout(1500); };
const jobs = [
  ...everywhere('sidebar', ada, '#/exhibitions', async q => { const m = q.getByRole('button', { name: 'Menu' }); if (await m.isVisible()) await m.click(); }),
  ...everywhere('sidebar-settings', ada, '#/account', async q => { const m = q.getByRole('button', { name: 'Menu' }); if (await m.isVisible()) await m.click(); }, 'pk'),
  ...everywhere('sidebar-editor', bo, '#/account', undefined, 'w'),
  ...everywhere('people', ada, '#/people'), ...everywhere('people-loading', ada, '#/people', slow('**/api/people'), 'wp'), ...everywhere('people-failed', ada, '#/people', dead('**/api/people'), 'wp'),
  ...everywhere('person', ada, `#/people/${idOf('Bo Lindqvist')}`), ...everywhere('person-other-access', ada, `#/people/${idOf('Kit Example')}`, undefined, 'w'), ...everywhere('person-you', ada, `#/people/${idOf('Ada Marsh')}`, undefined, 'w'),
  ...everywhere('person-take-away', ada, `#/people/${idOf('Cyra Okafor')}`, press('Take it away'), 'wp'),
  ...everywhere('invite', ada, '#/people', async q => { await press('Invite someone')(q); await q.getByLabel('Their name', { exact: true }).fill('Hana Osei'); await q.getByLabel('Their email address').fill('hana@example.test'); await q.getByRole('checkbox', { name: /^Editor/ }).check(); }),
  ...everywhere('invite-refused', ada, '#/people', async q => { await press('Invite someone')(q); await press('Make the invitation link')(q); await q.waitForTimeout(600); }, 'wpi'),
  ...everywhere('account', bo, '#/account'), ...everywhere('account-password', bo, '#/account', press('Change password'), 'wp'),
  ...everywhere('general', ada, '#/installation'), ...everywhere('general-approve', ada, '#/installation', q => q.getByRole('combobox', { name: 'Who may approve a change' }).selectOption('other'), 'wp'),
  ...everywhere('pictures', ada, '#/pictures'), ...everywhere('pictures-loading', ada, '#/pictures', slow('**/api/pictures'), 'wp'), ...everywhere('pictures-failed', ada, '#/pictures', dead('**/api/pictures'), 'wp'),
  ...everywhere('pictures-no-description', ada, '#/pictures/~no-description', async q => { await q.getByRole('button', { name: 'Fence in fog needs attention' }).focus(); await q.keyboard.press('Shift+Tab'); await q.keyboard.press('Tab'); }, 'w'),
  ...everywhere('pictures-nothing-found', ada, '#/pictures', q => q.getByRole('searchbox').fill('lighthouse'), 'wp'),
  ...everywhere('picture', ada, harbour), ...everywhere('picture-no-description', ada, `#/pictures/${pics[4]}`, undefined, 'wp'),
  ...everywhere('pictures-add', ada, '#/pictures', async q => { await press('Add pictures')(q); await q.getByLabel('Pictures to add').setInputFiles([{ name: 'plan of the yard.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') }, { name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not one') }]); await q.waitForTimeout(900); }, 'wp'),
  ...everywhere('picture-choose', ada, `#/exhibitions/${shows[1]}`, async q => { const s = q.getByRole('button', { name: /^Show fields/ }); if (await s.count() && await s.first().isVisible()) await s.first().click(); await press('Choose or add a picture')(q); await q.waitForTimeout(900); }),
  ...everywhere('picture-beside', ada, `#/exhibitions/${shows[1]}`, async q => { await q.frameLocator('iframe').locator('[data-wb-occurrence^="cover:"]').click(); await q.locator('.wb-above').waitFor(); await q.waitForTimeout(500); }, 'wi'),
  ...everywhere('picture-replace', ada, harbour, async q => { await press('Put another in its place')(q); await q.getByRole('dialog').getByRole('button', { name: 'Slack water' }).click(); await q.getByRole('dialog', { name: /^Replace/ }).waitFor(); }),
  ...everywhere('changes', ada, '#/changes'), ...everywhere('entries', ada, '#/exhibitions'), ...everywhere('structure', ada, '#/structure', undefined, 'wpi'), ...everywhere('agents', ada, '#/agents', undefined, 'wpi'),
  ...everywhere('entry-new', ada, '#/exhibitions', press('New exhibition'), 'wp'), ...everywhere('agents-let-in', ada, '#/agents', press('Let an agent in'), 'wp'), ...everywhere('structure-new', ada, '#/structure', press('New collection'), 'wp'),
  ...everywhere('people-nobody', ada, '#/people/nobody', undefined, 'wp'), ...everywhere('people-foot', ada, '#/people', q => q.locator('.wb-body').evaluate((b: any) => { b.scrollTop = b.scrollHeight; }), 'wp'), ...everywhere('general-foot', ada, '#/installation', q => q.locator('.wb-body').evaluate((b: any) => { b.scrollTop = b.scrollHeight; }), 'wp'),
  ...everywhere('editor', ada, `#/exhibitions/${shows[0]}`, undefined, 'wp'),
];
const only = process.argv[2] ? new RegExp(process.argv[2]) : /./;
const queue = jobs.filter(j => only.test(j[0]));
await Promise.all([1, 2, 3].map(async () => { for (let j; (j = queue.shift());) await shoot(j[0], j[1] as object, j[2], j[3], j[4]); }));
// The link page, as someone sees it before they are in.
{ const q = await open(WIDE, ada); const made: any = await q.evaluate(([op]: any) => fetch('/api/people', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operationId: op, change: { do: 'invite', name: 'Hana Osei', email: 'hana@example.test', jobs: ['editor'] } }) }).then(r => r.json()), [id()]);
  for (const [tail, look] of [['', WIDE], ['-phone', PHONE], ['-ink', INK]] as const) await shoot(`join${tail}`, look, null, `#/join/${made.link?.code}`);
  await shoot('join-over', WIDE, null, '#/join/not-a-real-link-at-all-0000000000000000000'); await q.context().close(); }
// What moves while a screen is being read, with slow answers.
for (const [name, hash, glob] of [['people', '#/people', '**/api/people*'], ['pictures', '#/pictures', '**/api/pictures*'], ['general', '#/installation', '**/api/settings'], ['account', '#/account', '**/api/account'], ['sidebar', '#/exhibitions', '**/api/release/*']] as const) for (const [tail, look] of [['', WIDE], ['-phone', PHONE]] as const) {
  const q = await open(look, ada, '#/account'); await q.waitForTimeout(500); let free = () => {}; const gate = new Promise<void>(ok => { free = ok; }); await q.route(glob, async (r: any) => { await gate; await r.continue(); });
  if (name === 'sidebar') { await q.reload(); await q.waitForTimeout(900); } else { await q.evaluate((h: string) => { location.hash = '#/exhibitions'; setTimeout(() => { location.hash = h; }, 300); }, hash); await q.waitForTimeout(1400); }
  console.log('## MOVED', name + tail, JSON.stringify(await moved(q, async () => { free(); await q.waitForTimeout(1200); }))); await q.context().close();
}
// Three stages, two of them private.
await openStages(state.database, { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, { dev: 'http://127.0.0.1:7', test: 'http://127.0.0.1:9', production: 'http://127.0.0.1:8' }, undefined, () => { throw new Error('nobody else'); });
for (const [tail, look] of [['', WIDE], ['-phone', PHONE], ['-ink', INK]] as const) await shoot(`general-stages${tail}`, look, ada, '#/installation');
await b.close(); console.log('## DONE'); process.exit(0);
