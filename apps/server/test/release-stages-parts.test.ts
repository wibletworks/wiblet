import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Json } from '../../admin/src/contracts.ts';
import type { Between, BringRequest, Brings, Candidate, Comparison, FreezeResult } from '../../admin/src/release-contracts.ts';
import { serveCopies } from '../../site/src/copies.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openPublishing, openStages } from '../src/releases/installed.ts';
import type { StageId } from '../src/releases/stages.ts';
import { updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { project, remove, TEMPLATE } from './parts-project.ts';

// The site’s own pages, menus and settings on three stages of one installation, over HTTP. release-site.test.ts has them on one stage, and the plain way to a second. Each test goes on from the one before.
const work = mkdtempSync(join(tmpdir(), 'wiblet-stages-parts-')), entry = join(work, 'main.ts'), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, projects: string[] = [];
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const version = (given: Parameters<typeof project>[0] = {}) => { const at = project(given); projects.push(at); return at; };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, STAGES: StageId[] = ['dev', 'test', 'production'];
let state: Installation, on: Running, owner: string, walk = '', news = '', map = '', shop = '', sites: { [stage in StageId]: Awaited<ReturnType<typeof serveSite>> }, copies: Awaited<ReturnType<typeof serveCopies>>;

const ask = async (name: string, body: object = {}) => { const r = await on.http('POST', `/api/release/${name}`, { cookie: owner, body }); assert.equal(r.status, 200, `${name}: ${r.text}`); return r.json; };
const get = async (url: string, cookie = '') => { const r = await fetch(url, { headers: { cookie }, redirect: 'manual' }); return { status: r.status, text: await r.text(), cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' }; };
const enter = async (stage: StageId) => stage === 'production' ? '' : (await get((await ask('visit', { destinationId: stage })).url)).cookie;
const page = async (stage: StageId, path: string) => get(sites[stage].origin + path, await enter(stage));
const make = async (collection: string, title: string, values: object) => { const r = await on.http('POST', `/api/collections/${collection}/entries`, { cookie: owner, body: { title, operationId: randomUUID(), values } }); assert.equal(r.status, 201, r.text); return r.json.id as string; };
const draft = async (id: string) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie: owner })).json.draft;
const save = async (id: string, change: { [fieldId: string]: Json }) => { const now = await draft(id), r = await on.http('POST', `/api/entries/${id}/draft`, { cookie: owner, body: { draftId: id, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } }); assert.equal(r.json.status, 'saved', r.text); };
type Pick = [recordId: string, fieldId: string, value: Json];
/** A copy for one stage with these values, whatever the drafts have. */
async function send(to: StageId, picks: Pick[], more: object = {}): Promise<FreezeResult> {
  const { serving, differences } = await ask('compare', { destinationId: to }) as Comparison, over = (r: string, f: string) => differences.find(d => d.recordId === r && d.fieldId === f)?.corrected;
  return ask('freeze', { operationId: randomUUID(), destinationId: to, expectedGeneration: serving!.generation, note: '', changes: picks.map(([recordId, fieldId, value]) => ({ recordId, fieldId, value, ...(over(recordId, fieldId) ? { replaces: over(recordId, fieldId)!.releaseId } : {}) })), ...more });
}
const copy = async (r: FreezeResult): Promise<Candidate> => { assert.equal(r.status, 'frozen', JSON.stringify(r)); return (await ask('candidate', { candidateId: (r as { candidateId: string }).candidateId })).candidate; };
const intent = (c: Candidate) => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: c.destination.id, expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
async function publish(c: Candidate) {
  for (const act of c.approval ? ['activate'] : ['approve', 'activate']) assert.deepEqual(await ask(act, intent(c)), { status: 'applied' }, act);
  await ask('check', { candidateId: c.id, generation: c.base.generation + 1 });
  assert.equal((await ask('candidate', { candidateId: c.id })).candidate.activation.check.state, 'matched');
}
const out = async (to: StageId, picks: Pick[], more: object = {}) => publish(await copy(await send(to, picks, more)));
type Turn = Partial<BringRequest>;
const between = (to: StageId = 'production', more: Turn = {}, from: StageId = 'test'): Promise<Between> => ask('between', { from, to, ...more });
/** Agrees to whatever would be lost, unless told otherwise. */
async function bring(to: StageId = 'production', more: Turn = {}, from: StageId = 'test'): Promise<FreezeResult> {
  const b = await between(to, { ...(more.choices ? { choices: more.choices } : {}), ...(more.design ? { design: more.design } : {}) }, from);
  return ask('bring', { operationId: randomUUID(), from, to, releaseId: b.from.releaseId, expectedGeneration: b.to.generation, choices: [], drops: b.drops.map(d => d.fieldId), removes: b.removes.map(r => r.path), note: '', ...more });
}
const said = (r: FreezeResult) => { assert.equal(r.status, 'changed', JSON.stringify(r)); return (r as { message: string }).message; };
const lines = (b: Between) => (['goes', 'kept', 'choose'] as const).map(k => b[k].map(l => `${l.recordTitle}${l.fieldId ? `.${l.fieldId}` : ''}`).sort());
/** What a page has of each part: its heading, both menus, the phone number and the colour. */
const parts = ({ text }: { text: string }) => { const links = (of: string) => [...(of ?? '').matchAll(/<a href="([^"]+)"[^>]*>([^<]*)</g)].map(m => `${m[2]} ${m[1]}`).join(', '), found = (r: RegExp) => r.exec(text)?.[1] ?? ''; return [found(/<h1>([^<]*)/), links(found(/<nav>(.*?)<\/nav>/s)), links(found(/<footer>(.*?)<\/footer>/s)), found(/<footer>.*<p>([^<]*)<\/p>/s), found(/--accent:([^;]+)/)]; };
const MAIN = [{ label: 'Tonight', entry: 'home' }, { label: 'About', entry: 'about' }], main = 'Tonight /, About /about';

before(async () => {
  const at = (id: StageId) => join(folders.delivery, id);
  sites = { dev: await serveSite(at('dev'), await freePort()), test: await serveSite(at('test'), await freePort()), production: await serveSite(at('production'), await freePort()) };
  copies = await serveCopies({ dev: at('dev'), test: at('test'), production: at('production') }, 0);
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders, {}, copies.origin) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada);
  await importSite(state.database, version());
  walk = `/walks/${await make('walk', 'Dusk', { cover: { asset: 'lamp', alt: 'A lamp' } })}`;
  const nobody = async () => { throw new Error('nobody else is asked for'); };
  await openPublishing(state.database, folders, sites.test.origin, 'solo', nobody);
  await openStages(state.database, folders, { dev: sites.dev.origin, test: sites.test.origin, production: sites.production.origin }, 'solo', nobody);
  const { differences } = await ask('compare', { destinationId: 'test' }) as Comparison;
  await out('test', [...differences.filter(d => d.recordId !== 'menu_main').map((d): Pick => [d.recordId, d.fieldId, d.draft]), ['menu_main', 'menu_items', MAIN]]);
  for (const to of ['dev', 'production'] as const) await publish(await copy(await bring(to)));
  for (const s of STAGES) assert.deepEqual(parts(await page(s, '/about')), ['About', main, '', '01 234', '#1d2526'], s);
  const words = { page_template: 'plain', words: 'Down the steps.' };
  news = await make('site_pages', 'News', { page_path: '/news', ...words }); map = await make('site_pages', 'Map', { page_path: '/map', ...words }); shop = await make('site_pages', 'Shop', { page_path: '/shop', ...words });
});
after(async () => { await on?.stop(); await copies?.stop(); await Promise.all(Object.values(sites ?? {}).map(s => s.stop())); stopDatabase(); for (const at of projects) remove(at); rmSync(work, { recursive: true, force: true }); });

const whole = (id: string, title: string, path: string): Pick[] => [[id, 'page_title', title], [id, 'page_path', path], [id, 'page_template', 'plain'], [id, 'words', 'Down the steps.']];

test('three stages serve pages, menus and settings of their own at once, and a private one tells a stranger none of it', async () => {
  const drafts = await draft('about');
  await out('dev', [...whole(news, 'News', '/news'), ['menu_main', 'menu_items', [...MAIN, { label: 'News', entry: news }]], ['site_design', 'accent', '#0000aa']]);
  await out('test', [...whole(map, 'Map', '/map'), ['menu_main', 'menu_items', [...MAIN, { label: 'Map', entry: map }]]]);
  await out('production', [...whole(shop, 'Shop', '/shop'), ['about', 'page_title', 'About us'], ['menu_foot', 'menu_items', [{ label: 'Buy', entry: shop }]], ['site_details', 'phone', '555 0101']]);
  const here = { dev: '/news', test: '/map', production: '/shop' }, all = ['/', '/about', walk, ...Object.values(here)];
  const rest = { dev: [`${main}, News /news`, '', '01 234', '#0000aa'], test: [`${main}, Map /map`, '', '01 234', '#1d2526'], production: [main, 'Buy /shop', '555 0101', '#1d2526'] };
  const heads: { [path: string]: string } = { '/': 'Tonight', '/about': 'About', [walk]: 'Dusk', '/news': 'News', '/map': 'Map', '/shop': 'Shop' };
  for (const s of STAGES) for (const path of all) {
    const r = await page(s, path), has = !Object.values(here).includes(path) || here[s] === path;
    assert.deepEqual([r.status, parts(r)], [has ? 200 : 404, [!has ? 'There is nothing here' : s === 'production' && path === '/about' ? 'About us' : heads[path], ...rest[s]]], `${s} ${path}`);
  }
  for (const s of ['dev', 'test'] as const) {
    const shut = await get(`${sites[s].origin}/nothing`); assert.equal(shut.status, 401);
    for (const path of all) assert.deepEqual(await get(sites[s].origin + path), shut, `${s} ${path}`);
  }
  // Production’s correction went out by itself: no draft has it, and nothing that waits on Test went along.
  assert.deepEqual(await draft('about'), drafts);
});

test('a new page and its menu go from Test to Production, where another page and the other menu were corrected', async () => {
  const b = await between();
  assert.deepEqual([lines(b), b.wrong, b.removes], [[['Main menu.menu_items', 'Map'], ['About us.page_title', 'Foot of the page', 'Shop', 'Site details.phone'], []], [], []]);
  // The menu without its page can’t go.
  assert.equal(said(await bring('production', { choices: [{ recordId: map, fieldId: null, take: 'target' }] })), 'Main menu: Map goes to Map, which wouldn’t be on Production. Include that page, or take Map out of the menu.');
  const c = await copy(await bring());
  assert.deepEqual([c.pages.map(p => p.path).sort(), c.removes], [['/', '/about', '/map', '/shop', walk].sort(), []], 'the menu is on every page');

  // Before that, the whole copy as pages, menu and all. Visitors have nothing of it.
  const { url } = await ask('preview', { candidateId: c.id }), { cookie } = await get(url), copied = (path: string) => get(copies.origin + path, cookie);
  const want = [`${main}, Map /map`, 'Buy /shop', '555 0101', '#1d2526'];
  assert.deepEqual([parts(await copied('/map')), parts(await copied('/about')), parts(await copied('/shop'))], [['Map', ...want], ['About us', ...want], ['Shop', ...want]]);
  assert.equal((await get(`${copies.origin}/map`)).status, 401); assert.equal((await page('production', '/map')).status, 404); assert.deepEqual(parts(await page('production', '/'))[1], main);
  const shown = await Promise.all(['/', '/about', '/map', '/shop', walk].map(copied));
  await publish(c);
  assert.deepEqual(await Promise.all(['/', '/about', '/map', '/shop', walk].map(p => page('production', p))), shown, 'exactly what the copy showed');
  assert.deepEqual(parts(await page('test', '/about')).slice(0, 3), ['About', `${main}, Map /map`, '']); assert.equal((await page('test', '/shop')).status, 404);
});

test('a menu is one value: changed on both, it is chosen whole', async () => {
  const test = [...MAIN, { label: 'Where', entry: map }], live = [...MAIN, { label: 'Map', entry: map }, { label: 'Shop', entry: shop }], menu = { recordId: 'menu_main', fieldId: 'menu_items' };
  await out('test', [['menu_main', 'menu_items', test], ['about', 'lead', 'On foot.']]); await out('production', [['menu_main', 'menu_items', live]]);
  const b = await between(); assert.deepEqual([lines(b)[0], lines(b)[2]], [['About us.lead'], ['Main menu.menu_items']]);
  assert.deepEqual([b.choose[0]!.source, b.choose[0]!.target, b.names!.menu_items![shop]], [test, live, 'Shop']);
  assert.match(said(await bring()), /^Test site and Production both changed Items in Main menu\. Choose which one goes out\./);
  const theirs = await copy(await bring('production', { choices: [{ ...menu, take: 'source' }] }));
  assert.deepEqual(theirs.included.map(i => [i.recordId, i.fieldId, i.after]), [['about', 'lead', 'On foot.'], ['menu_main', 'menu_items', test]]);
  await publish(await copy(await bring('production', { choices: [{ ...menu, take: 'target' }] })));
  const now = await page('production', '/about'); assert.equal(parts(now)[1], `${main}, Map /map, Shop /shop`); assert.match(now.text, /On foot\./);
  assert.deepEqual(lines(await between())[2], [], 'chosen once');
});

test('a page that needs a newer page design goes with it, and a detail that design has no place for has to be agreed to', async () => {
  const at = version({
    change: m => { m.parts.pages.templates.push({ id: 'list', label: 'A list', fields: ['aside'] }); m.parts.pages.fields.push({ id: 'aside', label: 'Aside', type: 'text' }); },
    template: TEMPLATE.replace("text(page.id, 'lead', page.values.lead)", "text(page.id, 'lead', page.values.lead) + text(page.id, 'aside', page.values.aside)").replace(" + text('site_details', 'phone', details.phone)", ''),
  });
  const shown = await updateSite(state.database, at, { builds: folders.builds }); assert.ok('mark' in shown);
  assert.equal((await updateSite(state.database, at, { agreed: shown.mark, builds: folders.builds })).status, 'done');
  await save(map, { page_template: 'list', aside: 'Forty steps.' });
  const { design } = await ask('compare', { destinationId: 'test' }) as Comparison;
  await out('test', [[map, 'page_template', 'list'], [map, 'aside', 'Forty steps.']], { design: design!.next });

  const b = await between();
  assert.deepEqual([lines(b)[0], b.design!.verdict, b.drops.map(d => [d.fieldId, d.recordTitle]), b.wrong], [['Map.aside', 'Map.page_template'], 'goes', [['phone', 'Site details'], ['words', 'Map']], []]);
  assert.equal(said(await bring('production', { design: 'target' })), 'Map uses a template that the page design of this copy doesn’t have. Take the one from Test site too, or leave Map out. Main menu: Map goes to Map, which wouldn’t be on Production. Include that page, or take Map out of the menu.');
  // The other way round: a design that comes from there has no such template for a page that stays as it is here.
  const other = { design: 'source' as const, choices: [{ recordId: map, fieldId: 'page_template', take: 'target' as const }] };
  assert.equal((await between('test', other, 'production')).wrong[0], 'Map uses a template that the page design from Production doesn’t have. Keep the one Test site has, or give Map another template there first.');
  assert.equal(said(await bring('production', { drops: [] })), 'The page design this brings has no place for Phone, which Production shows now. Production shows Words in Map now, and with this copy it wouldn’t. Look again and agree to that first.');
  // Urgent words on another page still go out under the design from before.
  await out('production', [['home', 'lead', 'Bring an umbrella.']]);
  assert.match((await page('production', '/')).text, /Bring an umbrella\..*555 0101/s);
  await publish(await copy(await bring()));
  assert.match((await page('production', '/map')).text, /<h1>Map<\/h1><p>Forty steps\./); assert.match((await page('production', '/')).text, /Bring an umbrella\./);
  assert.deepEqual(parts(await page('production', '/about')), ['About us', `${main}, Map /map, Shop /shop`, 'Buy /shop', '', '#1d2526']);
});

test('a page taken off Test leaves Production once no menu there goes to it, and once its address is agreed to', async () => {
  await out('production', [['menu_foot', 'menu_items', [{ label: 'Buy', entry: shop }, { label: 'Find us', entry: map }]]]);
  await save(map, { page_path: null });
  await out('test', [[map, 'page_path', null], ['menu_main', 'menu_items', MAIN]], { removes: ['/map'] });
  const menu = { recordId: 'menu_main', fieldId: 'menu_items' }, foot = { recordId: 'menu_foot', fieldId: null }; // Test never had anything in the second one.
  const b = await between('production', { choices: [{ ...menu, take: 'source' }] });
  assert.deepEqual(b.wrong, ['Foot of the page: Find us goes to Map, which wouldn’t be on Production. Include that page, or take Find us out of the menu.']);
  const choices = [{ ...menu, take: 'source' as const }, { ...foot, take: 'source' as const }];
  assert.match(said(await bring('production', { choices, removes: [] })), /^This takes \/map off Production\./);
  const c = await copy(await bring('production', { choices })); assert.deepEqual(c.removes, [{ path: '/map', label: 'Map' }]);
  await publish(c);
  assert.equal((await page('production', '/map')).status, 404); assert.equal((await page('production', '/shop')).status, 200); assert.equal((await page('dev', '/news')).status, 200);
});

test('one approval covers the same page on both stages, and each publishes by itself', async () => {
  const all = async (from: StageId, to: StageId) => { const b = await between(to, {}, from); return bring(to, { choices: [...b.kept, ...b.choose].map(({ recordId, fieldId }) => ({ recordId, fieldId, take: 'source' as const })) }, from); };
  await publish(await copy(await all('production', 'test')));
  for (const path of ['/', '/about', '/shop']) assert.equal((await page('test', path)).text, (await page('production', path)).text);
  const change: Pick[] = [['about', 'page_title', 'About the walk'], ['menu_main', 'menu_items', [...MAIN, { label: 'Shop', entry: shop }]]];
  const t = await copy(await send('test', change)), p = await copy(await send('production', change)), again = await copy({ status: 'frozen', candidateId: t.id });
  assert.equal(again.together!.id, p.id);
  assert.deepEqual(await ask('approve', { ...intent(t), also: intent(p) }), { status: 'applied' });
  const [one, two] = [await copy({ status: 'frozen', candidateId: t.id }), await copy({ status: 'frozen', candidateId: p.id })]; assert.ok(one.approval && two.approval);
  await publish(one); assert.equal(parts(await page('test', '/about'))[0], 'About the walk'); assert.equal(parts(await page('production', '/about'))[0], 'About us');
  await publish(two); assert.deepEqual(parts(await page('production', '/about')).slice(0, 2), ['About the walk', `${main}, Shop /shop`]);
  const b = await between(); assert.deepEqual([b.nothing, b.exact], [true, true]);
});

test('an earlier release comes back on one stage with its own pages, menus and design, and the others keep theirs', async () => {
  const { releases } = await ask('history', { destinationId: 'production' }), then = releases.find((r: any) => r.releaseId === 'p-3');
  const others = async () => Promise.all(['/', '/about', '/shop', '/news'].flatMap(path => [page('dev', path), page('test', path)])), before = await others();
  assert.deepEqual(then.removes, []);
  const { serving } = await ask('compare', { destinationId: 'production' }) as Comparison;
  await publish(await copy(await ask('restore', { operationId: randomUUID(), destinationId: 'production', expectedGeneration: serving!.generation, releaseId: 'p-3', part: 'all', removes: [], note: '' })));
  assert.deepEqual(parts(await page('production', '/map')), ['Map', `${main}, Map /map`, 'Buy /shop', '555 0101', '#1d2526']); assert.match((await page('production', '/map')).text, /Down the steps\./);
  assert.deepEqual(await others(), before);
  // That was Production’s own doing, so what Test has isn’t newer work that would undo it.
  const b = await between(); assert.deepEqual([lines(b)[0], lines(b)[2], b.design!.verdict, b.nothing], [[], [], 'kept', true]);
});

test('someone who can’t see one field of one page is told nothing of the private stage that shows it', async () => {
  const kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic password 2' }, change = { do: 'invite', name: kit.name, email: kit.email, jobs: ['reviewer'] };
  const { link } = (await on.http('POST', '/api/people', { cookie: owner, body: { operationId: randomUUID(), change } })).json;
  assert.equal((await on.http('POST', '/api/join', { body: { code: link.code, password: kit.password } })).status, 201);
  const mine = owner, theirs = await on.signIn(kit), c = await copy(await send('test', [['home', 'lead', 'Bring boots.']])); // Not the page in question.
  const sees = async () => {
    owner = theirs;
    try { return [(await ask('destinations')).map((d: { id: string }) => d.id), !!(await ask('visit', { destinationId: 'test' })).url, !!await between(), (await ask('candidate', { candidateId: c.id })).status, !!await ask('preview', { candidateId: c.id }), !!(await ask('served-page', { path: '/', destinationId: 'test' })).html]; } finally { owner = mine; }
  };
  assert.deepEqual(await sees(), [['test', 'dev', 'production'], true, true, 'ok', true, true]);
  // Production has no opening words on About, so no open stage gives them away.
  assert.equal((await on.admin.query(`DELETE FROM draft_grants WHERE name = 'about' AND field = 'lead' AND actor = (SELECT id FROM identity."user" WHERE email = $1)`, [kit.email])).rowCount, 1);
  assert.deepEqual(await sees(), [['dev', 'production'], false, false, 'denied', false, false]);
  // Nor of the title of a page that a menu would leave behind.
  const alone = async () => { owner = theirs; try { return (await between('production', { choices: [{ recordId: news, fieldId: null, take: 'target' }, { recordId: 'menu_main', fieldId: 'menu_items', take: 'source' }] }, 'dev'))?.wrong; } finally { owner = mine; } };
  assert.deepEqual(await alone(), ['Main menu: News goes to News, which wouldn’t be on Production. Include that page, or take News out of the menu.']);
  await on.admin.query(`DELETE FROM draft_grants WHERE name = $1 AND field = 'page_title' AND actor = (SELECT id FROM identity."user" WHERE email = $2)`, [news, kit.email]);
  assert.equal(await alone(), undefined);
});

test('words corrected on Production don’t disappear behind a template from Test without a yes, and words nobody would see are marked', async () => {
  // From here on Kit can’t see what Test serves, only what goes to Production.
  await out('production', [['about', 'words', 'Mind the wet steps.']]);
  await out('test', [['about', 'page_template', 'front'], [shop, 'page_template', 'front']]);
  const b = await between();
  assert.deepEqual([lines(b)[0], b.kept.some(l => l.recordId === 'about' && l.fieldId === 'words'), b.wrong], [['About us.page_template', 'Shop.page_template'], true, []]);
  assert.deepEqual(b.drops, [{ recordId: 'about', fieldId: 'words', recordTitle: 'About us' }, { recordId: shop, fieldId: 'words', recordTitle: 'Shop' }]);
  assert.equal(said(await bring('production', { drops: [] })), 'Production shows Words in About us and Words in Shop now, and with this copy it wouldn’t. Look again and agree to that first.');
  // Whoever keeps the template keeps the words, and is asked nothing.
  const stay = { choices: [{ recordId: 'about', fieldId: 'page_template', take: 'target' as const }, { recordId: shop, fieldId: 'page_template', take: 'target' as const }] };
  assert.deepEqual((await between('production', stay)).drops, []);
  assert.equal(said(await bring('production', { ...stay, drops: ['words'] })), 'Production would stay as it is. Nothing here differs from what it serves.');

  const c = await copy(await bring()), theirs = await on.signIn({ email: 'kit@example.test', password: 'synthetic password 2' });
  assert.deepEqual((c.brings as Brings).drops, ['words']);
  const seen = (await on.http('POST', '/api/release/candidate', { cookie: theirs, body: { candidateId: c.id } })).json;
  assert.deepEqual([seen.status, seen.candidate.brings, seen.candidate.fields.find((f: { id: string }) => f.id === 'words').label], ['ok', { elsewhere: true, drops: ['words'] }, 'Words']);
  assert.match((await page('production', '/about')).text, /Mind the wet steps\./);
  await publish(c);
  assert.doesNotMatch((await page('production', '/about')).text, /Mind the wet steps\./);
  assert.deepEqual((await between()).drops, [], 'agreed to once');

  // A page that Production took off its site, and one whose template there has no words.
  await save(shop, { page_path: null });
  await out('production', [[shop, 'page_path', null], ['menu_foot', 'menu_items', []]], { removes: ['/shop'] });
  await out('test', [[shop, 'lead', 'Open late.'], ['about', 'lead', 'By lamp light.'], ['about', 'page_template', 'plain'], ['about', 'words', 'Down the steps.']]);
  const marked = async (more: Turn = {}) => { const { goes, kept, choose, drops } = await between('production', more); assert.deepEqual(drops, []); return [...goes, ...kept, ...choose].filter(l => l.unseen).map(l => `${l.recordTitle}.${l.fieldId}`).sort(); };
  const words = { recordId: 'about', fieldId: 'words', take: 'source' as const };
  assert.deepEqual(await marked({ choices: [words] }), ['Shop.lead']);
  assert.deepEqual(await marked({ choices: [words, stay.choices[0]!] }), ['About us.words', 'Shop.lead']);
  assert.deepEqual(await marked({ choices: [words, { recordId: shop, fieldId: 'page_path', take: 'source' }] }), []);
});

test('a page whose address another page takes doesn’t lose its words without a yes, and what Production never showed isn’t asked about', async () => {
  const all = (await between()).choose.map(({ recordId, fieldId }) => ({ recordId, fieldId, take: 'source' as const }));
  await publish(await copy(await bring('production', { choices: all })));
  await out('production', [['about', 'page_template', 'plain'], ['about', 'words', 'Mind the wet steps again.']]);
  await save('about', { page_path: null }); await save(map, { page_path: '/about', page_template: 'plain' });
  await out('test', [['about', 'page_path', null], [map, 'page_path', '/about'], [map, 'page_template', 'plain'], [map, 'words', 'Along the canal.'], ['menu_main', 'menu_items', [{ label: 'Tonight', entry: 'home' }, { label: 'Map', entry: map }]]]);
  const menu = { choices: [{ recordId: 'menu_main', fieldId: 'menu_items', take: 'source' as const }, { recordId: map, fieldId: 'page_path', take: 'source' as const }] }, b = await between('production', menu);
  assert.deepEqual([b.wrong, b.removes.map(r => r.path), b.drops], [[], ['/map'], ['lead', 'page_title', 'words'].map(fieldId => ({ recordId: 'about', fieldId, recordTitle: 'About us' }))]);
  assert.match(said(await bring('production', { ...menu, drops: [] })), /^Production shows Opening line in About us and Title in About us and Words in About us now, and with this copy it wouldn’t\./);
  await publish(await copy(await bring('production', menu))); assert.match((await page('production', '/about')).text, /Along the canal\./);

  // A page that is new on Test, one whose words only Test has, and a newer page design in which their template has no words. Production loses only what Map shows.
  const fresh = await make('site_pages', 'Hours', { page_path: '/hours', page_template: 'plain' }), rooms = await make('site_pages', 'Rooms', { page_path: '/rooms', page_template: 'plain' });
  const bare: Pick[] = [[rooms, 'page_title', 'Rooms'], [rooms, 'page_path', '/rooms'], [rooms, 'page_template', 'plain']]; await out('production', bare);
  const at = version({
    change: m => { m.parts.pages.templates.push({ id: 'list', label: 'A list', fields: ['aside'] }); m.parts.pages.fields.push({ id: 'aside', label: 'Aside', type: 'text' }); const plain = m.parts.pages.templates.find((t: { id: string }) => t.id === 'plain')!; plain.fields = plain.fields.filter((f: string) => f !== 'words'); },
    template: TEMPLATE.replace("text(page.id, 'lead', page.values.lead)", "text(page.id, 'lead', page.values.lead) + text(page.id, 'aside', page.values.aside)").replace(" + text('site_details', 'phone', details.phone)", '').replace(" + text(page.id, 'words', page.values.words)", ''),
  });
  await out('test', [[fresh, 'page_title', 'Hours'], [fresh, 'page_path', '/hours'], [fresh, 'page_template', 'plain'], [fresh, 'words', 'From noon.'], ...bare, [rooms, 'words', 'Ask at the desk.']]);
  const shown = await updateSite(state.database, at, { builds: folders.builds }); assert.ok('mark' in shown);
  assert.equal((await updateSite(state.database, at, { agreed: shown.mark, builds: folders.builds })).status, 'done');
  await out('test', [], { design: (await ask('compare', { destinationId: 'test' }) as Comparison).design!.next });
  assert.deepEqual((await between('production', { design: 'source' })).drops.filter(d => d.fieldId === 'words'), [{ recordId: map, fieldId: 'words', recordTitle: 'Map' }]);
});
