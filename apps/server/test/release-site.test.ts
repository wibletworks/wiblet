import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Json, RecordSchema } from '../../admin/src/contracts.ts';
import type { Candidate, Comparison } from '../../admin/src/release-contracts.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { templateDesign } from '../src/releases/design.ts';
import { installedPublishing, openPublishing, openStages } from '../src/releases/installed.ts';
import { updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { project, remove, TEMPLATE } from './parts-project.ts';

// Pages, menus and settings through a release: compared, copied, approved, served and brought back, on an installation.
const work = mkdtempSync(join(tmpdir(), 'wiblet-release-site-')), entry = join(work, 'main.ts'), projects: string[] = [];
let folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const version = (given: Parameters<typeof project>[0] = {}) => { const at = project(given); projects.push(at); return at; };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic password 2' };
let state: Installation, on: Running, site: Awaited<ReturnType<typeof serveSite>>, owner: string, theirs: string, dusk = '', news = '';

const ask = async (cookie: string, name: string, body: object = {}) => { const r = await on.http('POST', `/api/release/${name}`, { cookie, body }); assert.equal(r.status, 200, `${name}: ${r.text}`); return r.json; };
const visit = async (path: string) => { const r = await fetch(new URL(path, site.origin)); return { status: r.status, text: await r.text() }; };
const read = async (cookie: string, id: string) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie })).json.draft;
const save = async (cookie: string, id: string, change: { [fieldId: string]: Json }) => {
  const now = await read(cookie, id), r = await on.http('POST', `/api/entries/${id}/draft`, { cookie, body: { draftId: id, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } });
  assert.equal(r.json.status, 'saved', r.text);
};
const compare = (cookie = owner): Promise<Comparison> => ask(cookie, 'compare', { recordId: 'any', destinationId: 'test' });
type Pick = [string, string, Json?];
/** Sends these fields as the drafts have them, or with the value given here. */
async function freeze(picks: Pick[], more: object = {}, cookie = owner) {
  const { serving, differences } = await compare(cookie);
  return ask(cookie, 'freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', ...more,
    changes: await Promise.all(picks.map(async ([recordId, fieldId, value]) => ({ recordId, fieldId, value: value !== undefined ? value : differences.find(d => d.recordId === recordId && d.fieldId === fieldId)?.draft ?? (await read(cookie, recordId)).body[fieldId] }))) });
}
const every = async (...ids: string[]): Promise<Pick[]> => (await compare()).differences.filter(d => !ids.length || ids.includes(d.recordId)).map(d => [d.recordId, d.fieldId]);
const copy = async (r: { status: string; candidateId: string }, cookie = owner): Promise<Candidate> => { assert.equal(r.status, 'frozen', JSON.stringify(r)); return (await ask(cookie, 'candidate', { candidateId: r.candidateId })).candidate; };
async function publish(r: { status: string; candidateId: string }): Promise<Candidate> {
  const c = await copy(r, theirs), intent = () => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(theirs, act, intent()), { status: 'applied' }, act);
  await ask(theirs, 'check', { candidateId: c.id, generation: c.base.generation + 1 });
  assert.equal((await ask(theirs, 'candidate', { candidateId: c.id })).candidate.activation.check.state, 'matched');
  return c;
}
const paths = (list: { path: string }[] | undefined) => list?.map(p => p.path).sort();
const stopped = (r: { status: string; message: string }) => { assert.equal(r.status, 'changed', JSON.stringify(r)); return r.message; };
const make = async (collection: string, title: string, values: object = {}) => { const r = await on.http('POST', `/api/collections/${collection}/entries`, { cookie: owner, body: { title, operationId: randomUUID(), values } }); assert.equal(r.status, 201, r.text); return r.json.id as string; };
const share = () => openPublishing(state.database, folders, site.origin, 'team', async () => { const accounts = identityPool(state.database); try { return await addPerson(accounts, state.secret, kit); } finally { await accounts.end(); } });

before(async () => {
  site = await serveSite(join(folders.delivery, 'test'), await freePort());
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada);
  await importSite(state.database, version());
  dusk = await make('walk', 'Dusk', { cover: { asset: 'lamp', alt: 'A lamp' } });
  await share(); theirs = await on.signIn(kit);
});
after(async () => { await on?.stop(); await site?.stop(); stopDatabase(); for (const at of projects) remove(at); rmSync(work, { recursive: true, force: true }); });

test('a site without parts keeps the page design it was published with, to the byte', async () => {
  // Both were built by the version before there could be parts. If one of these ever has to change, every site gets a new page design to approve.
  const template = "export const pages = r => [{ path: '/', label: 'Home' }, ...Object.keys(r).map(id => ({ path: '/' + id, label: id }))];\nexport const render = ({ path }) => ({ html: '<!doctype html><title>' + path + '</title>' });\n";
  const schema: RecordSchema = { label: 'Walk', titleField: 'title', fields: [{ id: 'title', label: 'Title', type: 'text' }, { id: 'cover', label: 'Cover', type: 'image', options: [] }] };
  assert.equal((await templateDesign('lantern-walk', schema, template, folders.builds)).id, 'f35e389fef0272dd75d48af339dbdc19113e7c40919feadaaad709c7a6c23ddd');
  assert.equal((await templateDesign('lantern-walk', { ...schema, ready: [{ id: 'patron', label: 'Patron', type: 'text', sample: 'x' }] }, template, folders.builds)).id, '29fb6f5f06910f678f3bc2e7aaa97d5c1f026ff8437b61b60fb3b9e8965121bd');
});

test('the first release has the site’s own pages, menus and settings, each field a change of its own', async () => {
  const { differences, names } = await compare(), said = differences.map(d => `${d.kind ?? ''}|${d.recordTitle}|${d.fieldId}`).sort();
  assert.deepEqual(said, ['Menu|Main menu|menu_items', '|About|page_path', '|About|page_template', '|About|page_title', '|Design|accent', '|Design|corners', '|Dusk|cover', '|Dusk|title', '|Site details|phone',
    '|Tonight|lead', '|Tonight|page_path', '|Tonight|page_template', '|Tonight|page_title', '|Tonight|poster'].sort(), 'an empty menu and what a template doesn’t show are not');
  assert.deepEqual(names, { cover: { lamp: 'Lamp' }, poster: { lamp: 'Lamp' }, menu_items: { home: 'Tonight', about: 'About' } });

  // Nothing goes out half made, and the reason says what is missing.
  assert.equal(stopped(await freeze([['about', 'page_path'], ['about', 'page_title']])), 'About needs Template, which is only in the draft. Include it, or leave About out of Test site.');
  assert.equal(stopped(await freeze([['about', 'page_title']])), 'About needs Address, which is only in the draft. Include it, or leave About out of Test site.');
  assert.equal(stopped(await freeze([['menu_main', 'menu_items'], ...await every('home')])), 'Main menu: About goes to About, which wouldn’t be on Test site. Include that page, or take About out of the menu.');

  const c = await publish(await freeze(await every()));
  assert.deepEqual(paths(c.pages), ['/', '/about', `/walks/${dusk}`]); assert.deepEqual(c.pages.map(p => p.label).sort(), ['About', 'Dusk', 'Tonight']);
  const home = await visit('/');
  assert.match(home.text, /--accent:#1d2526;--corners:0.*<nav><a href="\/" aria-current="page">Tonight<\/a><a href="\/about">About<\/a><a href="mailto:hello@example.test">Write<\/a><\/nav><main><h1>Tonight<\/h1><p>Bring a coat\.<\/p><img src="\/media\/[^"]+" alt="A paper lamp"><ul><li><a href="\/walks\/[^"]+">Dusk/s);
  const nowhere = await visit('/nowhere'); assert.equal(nowhere.status, 404); assert.match(nowhere.text, /<nav><a href="\/">Tonight<\/a>.*There is nothing here/s);
  assert.deepEqual((await compare()).differences, []);
});

test('a setting changes every page that shows it, and only what is shown can go out', async () => {
  await save(owner, 'site_design', { accent: '#aa0000' }); await save(owner, 'about', { words: 'On foot.', poster: { asset: 'lamp', alt: 'Unseen' } });
  assert.deepEqual((await every()).sort(), [['about', 'words'], ['site_design', 'accent']]);
  assert.equal(stopped(await freeze([['about', 'poster']])), 'The page design doesn’t show Poster, so this stays in the draft.');
  assert.equal(stopped(await freeze([['menu_main', 'menu_name']])), 'The page design doesn’t show Name, so this stays in the draft.');
  const c = await publish(await freeze([['site_design', 'accent']]));
  assert.deepEqual([paths(c.pages), c.leftOut.map(l => l.fieldId)], [['/', '/about', `/walks/${dusk}`], ['words']]);
  assert.match((await visit('/about')).text, /--accent:#aa0000/); assert.doesNotMatch((await visit('/about')).text, /On foot/);
  assert.deepEqual((await ask(owner, 'served', { recordId: 'about' })).served[0].body, { page_title: 'About', page_path: '/about', page_template: 'plain', lead: null, words: null });
  assert.deepEqual((await ask(owner, 'served', { recordId: 'site_design' })).served[0].body, { accent: '#aa0000', corners: 'square' });

  for (const value of ['red', { asset: 'lamp' }]) assert.equal(stopped(await freeze([['site_design', 'accent', value]])), typeof value === 'string' ? 'Design: Accent can’t go out like this. Choose it again.' : 'Design: Accent isn’t text.');
  assert.equal(stopped(await freeze([['site_design', 'corners', 'oval']])), 'Design: Corners can’t go out like this. Choose it again.');
  for (const items of [[{ label: '', entry: 'home' }], [{ label: 'Home', href: '' }], 'Home']) assert.equal(stopped(await freeze([['menu_main', 'menu_items', items]])), 'Main menu: Every item needs a name, and a page or an address to go to.');
  assert.equal(stopped(await freeze([['menu_main', 'menu_items', [{ label: 'Run', href: 'javascript:alert(1)' }]]])), 'Main menu: Items can’t go out like this. Choose it again.');
});

test('a page that goes away has to be agreed to, and no menu may still go to it', async () => {
  news = await make('site_pages', 'News', { page_path: '/news', page_template: 'plain', lead: 'New lamps.' });
  await save(owner, 'menu_main', { menu_items: [...(await read(owner, 'menu_main')).body.menu_items, { label: 'News', entry: news }] });
  await share(); // Kit gets to see it.
  assert.equal(stopped(await freeze([['menu_main', 'menu_items']])), 'Main menu: News goes to News, which wouldn’t be on Test site. Include that page, or take News out of the menu.');
  await publish(await freeze([...await every(news), ['menu_main', 'menu_items']]));
  assert.match((await visit('/news')).text, /New lamps/);

  await save(owner, news, { page_path: null });
  assert.deepEqual(await every(news), [[news, 'page_path']]);
  assert.match(stopped(await freeze([[news, 'page_path']], { removes: ['/news'] })), /^Main menu: News goes to News, which wouldn’t be on Test site\./);
  const items = (await read(owner, 'menu_main')).body.menu_items.slice(0, 3);
  const gone: Pick[] = [[news, 'page_path'], ['menu_main', 'menu_items', items]];
  const asked = await freeze(gone);
  assert.deepEqual(asked, { status: 'changed', message: 'This takes /news off Test site. Look again and agree to that first.', removes: [{ path: '/news', label: 'News' }] });
  assert.match(stopped(await freeze(gone, { removes: ['/news', '/about'] })), /^This takes \/news off/);
  assert.equal(stopped(await freeze([['about', 'words']], { removes: ['/about'] })), 'No page would be taken away now. Look again.');
  assert.equal((await on.http('POST', '/api/release/freeze', { cookie: owner, body: { operationId: 'x', destinationId: 'test', expectedGeneration: 1, changes: [], note: '', removes: [7] } })).status, 400);
  const c = await publish(await freeze(gone, { removes: ['/news'] }));
  assert.deepEqual(c.removes, [{ path: '/news', label: 'News' }]); assert.equal((await visit('/news')).status, 404);
  await save(owner, 'menu_main', { menu_items: items });
  assert.deepEqual(await every(news), [], 'off the site, here and there');
});

test('two pages in a copy never have one address, and the reason names both', async () => {
  await save(owner, news, { page_path: `/walks/${dusk}` }); // Only the project knows that this is Dusk’s.
  assert.equal(stopped(await freeze([[news, 'page_path']])), `Two pages have the address /walks/${dusk}: Dusk and News. Give one of them another.`);
  await save(owner, news, { page_path: '/about-us' }); await save(owner, 'about', { page_path: '/us' }); await save(owner, news, { page_path: '/about' });
  assert.equal(stopped(await freeze([[news, 'page_path']])), 'Two pages have the address /about: About and News. Give one of them another.');
  const c = await publish(await freeze([[news, 'page_path'], ['about', 'page_path']]));
  assert.deepEqual([c.removes, paths(c.pages)], [[], ['/', '/about', '/us', `/walks/${dusk}`]]);
  assert.match((await visit('/about')).text, /<h1>News/); assert.match((await visit('/')).text, /<a href="\/us">About<\/a>/);
});

test('only someone who can see all of it can open, approve or make a copy, and whoever wrote it counts', async () => {
  await save(owner, 'menu_foot', { menu_items: [{ label: 'About', entry: 'about' }] });
  const { rows: [{ actor }] } = await on.admin.query("SELECT id AS actor FROM identity.\"user\" WHERE email = 'kit@example.test'");
  const made = await copy(await freeze([['menu_foot', 'menu_items']]));
  assert.deepEqual([made.included[0]!.kind, made.included[0]!.recordTitle, made.names, made.fields!.find(f => f.type === 'menu')?.id], ['Menu', 'Foot of the page', { menu_items: { about: 'About' } }, 'menu_items']);
  assert.equal((await ask(theirs, 'candidate', { candidateId: made.id })).status, 'ok');
  await on.admin.query("UPDATE drafts.draft_grants SET expires_at = clock_timestamp() - interval '1 second' WHERE actor = $1 AND name = 'about' AND field = 'page_title'", [actor]);
  assert.deepEqual(await ask(theirs, 'candidate', { candidateId: made.id }), { status: 'denied' }, 'it goes to a page whose name they can’t see');
  assert.ok(!(await compare(theirs)).differences.some(d => d.fieldId === 'menu_items'));
  await on.admin.query("UPDATE drafts.draft_grants SET expires_at = NULL WHERE actor = $1 AND name = 'about'", [actor]);
  assert.equal((await ask(owner, 'candidate', { candidateId: made.id })).candidate.may.approve, 'A reviewer needs to approve this.');
  // Kit writes a colour, and can’t approve it afterwards.
  await on.admin.query("INSERT INTO drafts.draft_grants (site, name, actor, action, field) SELECT 'lantern-walk', 'site_design', $1, a, 'accent' FROM unnest('{read,save}'::text[]) a ON CONFLICT DO NOTHING", [actor]);
  await save(theirs, 'site_design', { accent: '#00aa00' });
  const found = (await compare()).differences.find(d => d.fieldId === 'accent')!;
  assert.deepEqual([found.changedBy, found.others, found.mine], ['Kit Example', ['Kit Example'], undefined]);
  assert.equal((await copy(await freeze([['site_design', 'accent']]), theirs)).may.approve, 'Someone who didn’t work on this change needs to approve it.');
});

test('a newer project’s templates go out with its design, and an earlier release comes back with its own pages, menus and settings', async () => {
  const past = (await ask(owner, 'history', { destinationId: 'test' })).releases, first = past.at(-1);
  const at = version({
    change: m => { m.parts.pages.templates.push({ id: 'list', label: 'A list', fields: ['aside'] }); m.parts.pages.fields.push({ id: 'aside', label: 'Aside', type: 'text' }); m.parts.pages.templates[0]!.fields = ['lead']; m.parts.pages.start[0]!.values = { lead: 'Bring a coat.' }; m.parts.menus.pop(); m.parts.design.fields.pop(); m.parts.design.start = { accent: '#1d2526' }; },
    template: TEMPLATE.replace("text(page.id, 'lead', page.values.lead)", "text(page.id, 'lead', page.values.lead) + text(page.id, 'aside', page.values.aside)").replace("(design.corners === 'round' ? '9px' : '0')", "'0'"),
  });
  const shown = await updateSite(state.database, at, { builds: folders.builds }); assert.ok('mark' in shown);
  assert.equal((await updateSite(state.database, at, { agreed: shown.mark, builds: folders.builds })).status, 'done');
  await save(owner, news, { page_template: 'list', aside: 'By lamp light.' });
  const { design, differences } = await compare();
  assert.deepEqual(differences.filter(d => d.recordId === 'menu_foot' || d.fieldId === 'corners'), [], 'what the project no longer has isn’t offered');
  assert.deepEqual((await every(news)).sort(), [[news, 'aside'], [news, 'page_template']]);
  assert.equal(stopped(await freeze([[news, 'aside']])), 'The page design doesn’t show Aside, so this stays in the draft. The site’s new page design does show it, so include that too.');
  assert.equal(stopped(await freeze([[news, 'page_template']])), 'News uses a template that the page design of this copy doesn’t have. Include the newer page design, or leave News out.');
  const c = await publish(await freeze([[news, 'aside'], [news, 'page_template']], { design: design!.next }));
  assert.match((await visit('/about')).text, /<h1>News<\/h1><p>By lamp light/); assert.doesNotMatch((await visit('/')).text, /<img/);
  assert.notEqual(c.design!.before, c.design!.after);

  // The design alone can’t draw News now. The whole release can.
  const restore = async (part: string, removes: string[] = []) => ask(owner, 'restore', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: (await compare()).serving.generation, releaseId: first.releaseId, part, removes, note: '' });
  assert.equal(stopped(await restore('design')), 'News uses a template that the page design there was then doesn’t have.');
  assert.deepEqual((await ask(owner, 'history', { destinationId: 'test' })).releases.at(-1).removes, [{ path: '/us', label: 'About' }]);
  const back = await copy(await restore('all', ['/us']));
  assert.ok(back.included.some(i => i.recordId === 'site_design' && i.fieldId === 'accent' && i.after === '#1d2526' && i.differsFromDraft));
  assert.ok(back.included.some(i => i.recordId === news && i.fieldId === 'page_path' && i.after === null));
  await publish({ status: 'frozen', candidateId: back.id });
  const home = (await visit('/')).text;
  assert.match(home, /--accent:#1d2526.*<a href="\/about">About<\/a>.*<img /s); assert.equal((await visit('/us')).status, 404); assert.match((await visit('/about')).text, /<h1>About/);
  assert.equal((await read(owner, news)).body.aside, 'By lamp light.', 'no draft changed');
});

test('a release from before there were parts still draws, and can come back whole', async () => {
  const first = { state, on, site, owner, theirs, folders };
  folders = { delivery: join(work, 'delivery-2'), builds: join(work, 'designs-2') };
  site = await serveSite(join(folders.delivery, 'test'), await freePort()); state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders) });
  try {
    assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
    owner = await on.signIn(ada);
    await importSite(state.database, version({ change: m => { delete (m as any).parts; } }));
    const walk = await make('walk', 'Dawn', { starts: '2027-02-02' });
    await share(); theirs = await on.signIn(kit);
    await publish(await freeze(await every()));
    const was = await visit(`/walks/${walk}`), stored = async () => (await on.admin.query('SELECT hash, body FROM releases.contents ORDER BY hash')).rows, before = await stored();
    assert.ok(before.every(r => !r.body.includes('"parts"')), 'content without them is as it always was');

    const at = version(), shown = await updateSite(state.database, at, { builds: folders.builds }); assert.ok('mark' in shown);
    assert.equal((await updateSite(state.database, at, { agreed: shown.mark, builds: folders.builds })).status, 'done');
    await share();
    assert.deepEqual(await visit(`/walks/${walk}`), was, 'visitors see nothing of it yet');
    assert.match(stopped(await freeze([['about', 'page_title']])), /^The page design doesn’t show Title, so this stays in the draft\. The site’s new page design does show it, so include that too\.$/);
    const { design } = await compare();
    await publish(await freeze(await every(), { design: design!.next }));
    assert.match((await visit(`/walks/${walk}`)).text, /<nav><a href="\/">Tonight/);

    const { releases } = await ask(owner, 'history', { destinationId: 'test' }), old = releases.at(-1), removes = ['/', '/about'];
    assert.deepEqual(paths(old.removes), removes);
    const restore = async (part: string, removes: string[]) => ask(owner, 'restore', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: 2, releaseId: old.releaseId, part, removes, note: '' });
    assert.match(stopped(await restore('design', removes)), /About uses a template that the page design there was then doesn’t have\./);
    await publish(await restore('all', removes));
    assert.deepEqual(await visit(`/walks/${walk}`), was); assert.equal((await visit('/about')).status, 404);
    assert.deepEqual((await stored()).filter(r => before.some(b => b.hash === r.hash)), before);
  } finally { await on.stop(); await site.stop(); ({ state, on, site, owner, theirs, folders } = first); }
});

test('pages, menus and settings go on to another stage value by value, and what was corrected there stays', async () => {
  const production = await serveSite(join(folders.delivery, 'production'), await freePort()), dev = await serveSite(join(folders.delivery, 'dev'), await freePort());
  try {
    const reviewer = async () => (await on.admin.query('SELECT id FROM identity."user" WHERE email = $1', [kit.email])).rows[0].id as string;
    await openStages(state.database, folders, { dev: dev.origin, test: site.origin, production: production.origin }, 'team', reviewer);
    const see = async (path: string) => { const r = await fetch(new URL(path, production.origin)); return { status: r.status, text: await r.text() }; };
    const between = (choices: object[] = []) => ask(owner, 'between', { from: 'test', to: 'production', choices });
    const bring = async (choices: object[] = []) => { const b = await between(choices); return ask(owner, 'bring', { operationId: randomUUID(), from: 'test', to: 'production', releaseId: b.from.releaseId, expectedGeneration: b.to.generation, choices, drops: b.drops.map((d: any) => d.fieldId), removes: b.removes.map((r: any) => r.path), note: '' }); };
    const out = async (r: { status: string; candidateId: string }) => {
      const c = await copy(r, theirs), intent = () => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: c.destination.id, expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
      for (const act of ['approve', 'activate']) assert.deepEqual(await ask(theirs, act, intent()), { status: 'applied' }, act);
      return c;
    };
    const send = async (to: string, change: [string, string, Json][], removes: string[] = []) => { const { serving, differences } = await ask(owner, 'compare', { destinationId: to }) as Comparison; return ask(owner, 'freeze', { operationId: randomUUID(), destinationId: to, expectedGeneration: serving.generation, note: '', removes, changes: change.map(([recordId, fieldId, value]) => { const over = differences.find(d => d.recordId === recordId && d.fieldId === fieldId)?.corrected; return { recordId, fieldId, value, ...(over ? { replaces: over.releaseId } : {}) }; }) }); };

    // Everything Test serves, to a stage that has nothing.
    const first = await between(); assert.deepEqual([first.wrong, first.choose, first.kept, first.exact], [[], [], [], true]);
    const whole = first.goes.map((l: any) => [l.recordTitle, l.fieldId]); for (const title of ['About', 'Tonight', 'Site details', 'Design', 'Main menu']) assert.ok(whole.some(([t, f]: any) => t === title && f === null), title);
    await out(await bring()); assert.match((await see('/')).text, /<h1>Tonight/); assert.match((await see('/about')).text, /<nav>.*<h1>About/s);

    // Production gets a phone number and a title of its own. Test gets another number, and a menu that goes somewhere else.
    await out(await send('production', [['site_details', 'phone', '555 0101'], ['about', 'page_title', 'About us']]));
    await out(await send('test', [['site_details', 'phone', '555 0102'], ['menu_main', 'menu_items', [{ label: 'Who we are', entry: 'about' }]]]));
    const b = await between(), lines = (of: any[]) => of.map(l => `${l.recordId}.${l.fieldId}`);
    assert.deepEqual([lines(b.goes), lines(b.kept), lines(b.choose), b.wrong], [['menu_main.menu_items'], ['about.page_title'], ['site_details.phone'], []]);
    assert.equal(b.names.menu_items.about, 'About us'); assert.match(stopped(await bring()), /both changed Phone in Site details\. Choose which one goes out/);
    const c = await out(await bring([{ recordId: 'site_details', fieldId: 'phone', take: 'target' }]));
    assert.deepEqual(c.included.map(i => [i.recordId, i.fieldId]), [['menu_main', 'menu_items']]);
    const now = (await see('/about')).text; assert.match(now, /<a href="\/about" aria-current="page">Who we are<\/a>.*<h1>About us.*555 0101/s);

    // Test takes a page off. Its menu has to go along, and the address has to be agreed to.
    await save(owner, 'about', { page_path: null });
    await out(await send('test', [['about', 'page_path', null], ['menu_main', 'menu_items', []]], ['/about']));
    const gone = await between(); assert.deepEqual([gone.removes, gone.wrong], [[{ path: '/about', label: 'About us' }], []]);
    assert.match((await between([{ recordId: 'menu_main', fieldId: 'menu_items', take: 'target' }])).wrong.join(), /Main menu: Who we are goes to About us, which wouldn’t be on Production/);
    await out(await bring()); assert.equal((await see('/about')).status, 404); assert.doesNotMatch((await see('/')).text, /Who we are/);
  } finally { await production.stop(); await dev.stop(); }
});

test('hundreds of new pages, and a very long text, go out in one copy, and more than a copy can have is said as such', async () => {
  const words = 'Lamps along the water, and a coat for the wind. '.repeat(20), long = 'A long walk home. '.repeat(8000);
  for (let n = 0; n < 300; n += 10) await Promise.all(Array.from({ length: 10 }, (_, i) => make('site_pages', `Walk ${n + i}`, { page_path: `/walk-${n + i}`, page_template: 'plain', lead: words })));
  const book = await make('site_pages', 'The book', { page_path: '/book', page_template: 'plain', lead: long });
  const { serving, differences } = await compare(), changes = differences.filter(d => String(d.recordTitle).startsWith('Walk ') || d.recordId === book).map(({ recordId, fieldId, draft }) => ({ recordId, fieldId, value: draft }));
  const request = { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', changes };
  assert.equal(changes.length, 301 * 4); assert.ok(JSON.stringify(request).length > 400_000 && long.length > 100_000);
  const c = await copy(await ask(owner, 'freeze', request)); assert.equal(c.included.length, 301 * 4);

  // Nothing is made of these, and that is certain.
  for (const [action, more, error, headers] of [
    ['freeze', { changes: Array(10_001).fill(changes[0]) }, 'too-many-items'],
    ['freeze', { changes: [{ ...changes[0], value: Array(200_001).fill(null) }] }, 'too-many-values'],
    ['freeze', { note: 'x'.repeat(5_000_000) }, 'over-5mb'],
    ['freeze', {}, 'over-200kb', { 'transfer-encoding': 'chunked' }],
    ['bring', {}, 'over-200kb'], ['restore', {}, 'over-200kb'],
  ] as const) {
    const operationId = randomUUID(), r = await on.http('POST', `/api/release/${action}`, { cookie: owner, ...headers, body: { ...request, operationId, ...more } });
    assert.deepEqual([r.status, r.json], [413, { error }]); assert.deepEqual(await ask(owner, 'operation', { operationId }), { status: 'not-applied' });
  }
  // Other routes keep the smaller limit. A copy that waits too long for its turn says that it was slow.
  assert.equal((await on.http('POST', '/api/release/compare', { cookie: owner, body: { destinationId: 'test', more: long.repeat(2) } })).status, 413);
  const db = await on.admin.connect(); try {
    await db.query('BEGIN'); await db.query('SELECT FROM releases.destinations FOR UPDATE');
    const r = await on.http('POST', '/api/release/freeze', { cookie: owner, body: { ...request, operationId: randomUUID(), changes: changes.slice(0, 4) } }); assert.deepEqual([r.status, r.json], [503, { error: 'slow' }]);
  } finally { await db.query('ROLLBACK'); db.release(); }
});
