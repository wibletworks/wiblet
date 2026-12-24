import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Json } from '../../admin/src/contracts.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { Broken } from '../src/project.ts';
import { planned, updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { project, remove, TEMPLATE, type Manifest } from './parts-project.ts';

// A site whose project keeps pages, menus and settings, from its import on, in a real installation.
const work = mkdtempSync(join(tmpdir(), 'wiblet-site-')), entry = join(work, 'main.ts'), folders: string[] = [];
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const version = (given: Parameters<typeof project>[0] = {}) => { const at = project(given); folders.push(at); return at; };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
let state: Installation, on: Running, owner: string;
const read = async (cookie: string, id: string) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie })).json.draft;
const save = async (cookie: string, id: string, change: { [fieldId: string]: Json }) => {
  const now = await read(cookie, id), r = await on.http('POST', `/api/entries/${id}/draft`, { cookie, body: { draftId: id, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } });
  assert.equal(r.json.status, 'saved', r.text);
};
const update = (at: string, agreed?: string) => updateSite(state.database, at, { agreed });
/** What it says it would do, and the code for it. */
const look = async (at: string) => { const r = await update(at); assert.ok('plan' in r, r.status); return { text: planned(r.plan), mark: r.mark }; };
const bring = async (at: string) => { const { text, mark } = await look(at); assert.equal((await update(at, mark)).status, 'done'); return text; };
const refused = async (at: string) => { try { await update(at); } catch (error) { if (error instanceof Broken) return error.problems.map(p => p.says); throw error; } return []; };
const TABLES = ['drafts.edits', 'drafts.site_drafts', 'drafts.draft_grants', 'drafts.collections', 'drafts.collection_fields', 'drafts.schema_revisions', 'drafts.site_parts', 'drafts.link_targets', 'installation.sites', 'installation.site_versions'];
const all = async () => Object.fromEntries(await Promise.all(TABLES.map(async t => [t, (await on.admin.query(`SELECT array_agg(t::text ORDER BY t::text) AS all FROM ${t} t`)).rows[0].all])));

before(async () => {
  state = await bare(); on = await run(state, entry);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada);
});
after(async () => { await on?.stop(); stopDatabase(); for (const at of folders) remove(at); rmSync(work, { recursive: true, force: true }); });

test('an import stores what the project starts its pages, menus and settings with, once', async () => {
  const at = version();
  const both = await Promise.all([importSite(state.database, at), importSite(state.database, at)]);
  assert.deepEqual(both.map(r => r.already).sort(), [false, true]);
  const { kept } = both[0]!.project;
  const { rows } = await on.admin.query('SELECT m.name, d.revision::int, d.body FROM drafts.site_drafts m CROSS JOIN LATERAL drafts.read_draft(m.draft) d ORDER BY 1');
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.name, r.body])), kept, 'as the check drew them');
  assert.ok(rows.every(r => r.revision === 1));
  assert.deepEqual((await read(owner, 'home')).body, kept.home);
});

test('a newer version says what it does to the pages, the menus and the settings, and does it once', async () => {
  await save(owner, 'about', { page_title: 'About us', words: 'Ours.' }); await save(owner, 'site_details', { phone: '99' });
  const at = version({
    change: m => {
      const { pages, menus, details, design } = m.parts;
      pages.fields[0]!.label = 'First words'; pages.fields.push({ id: 'aside', label: 'Aside', type: 'text' });
      pages.templates[1] = { ...pages.templates[1]!, label: 'Plain', fields: ['words', 'aside'] }; pages.templates.push({ id: 'list', label: 'A list', fields: [] });
      pages.start.push({ id: 'news', path: '/news', title: 'News', template: 'list' }); pages.start[1]!.title = 'About the walk';
      (menus[0]!.start as object[]).pop(); menus.push({ id: 'side', label: 'Side menu', start: [{ label: 'News', entry: 'news' }] }); menus.splice(1, 1);
      details.fields = [{ id: 'phone', label: 'Telephone', type: 'text' }, { id: 'mail', label: 'Mail', type: 'text' }]; details.start = { phone: '01 234', mail: 'hello@example.test' };
      design.fields.shift(); design.fields.push({ id: 'ink', label: 'Ink', type: 'colour' }); design.start = { corners: 'square', ink: '#102030' };
    },
    template: TEMPLATE.replace("text(page.id, 'words', page.values.words)", "text(page.id, 'words', page.values.words) + text(page.id, 'aside', page.values.aside)"),
  });
  const before = await all(), { text, mark } = await look(at);
  assert.deepEqual(await all(), before, 'looking changes nothing');
  assert.equal(text.slice(0, text.indexOf('\nPages\n')), `Pages people edit
  Opening line is now called First words.
  New: Aside, one line of text. It is empty in every page there is.
  The template Words is now called Plain.
  Pages made with Plain show Aside too.
  Pages made with Plain no longer show First words. What is in it stays.
  New template: A list.
  New page: News, at /news.
  The project now starts About the walk with something else. The page here keeps what it has.
Menus
  The project now starts Main menu with something else. The menu here keeps what it has.
  New: Side menu, with 1 item.
  Not in the project any more, and kept here: Foot of the page. The pages don’t show it.
Site details
  Phone is now called Telephone.
  New: Mail, one line of text. It starts as hello@example.test.
Design
  New: Ink, a colour. It starts as #102030.
  Gone from the form: Accent. What is in it stays in the draft, and comes back if a later version has “accent” again.`);
  assert.match(text, /\nPages\n  New: \/news\.\n  Different, with the same content: \/ and \/about\./);

  // A page that moves in the meantime is another site than the one that was looked at.
  await save(owner, 'about', { page_path: '/us' });
  assert.equal((await update(at, mark)).status, 'moved');
  await save(owner, 'about', { page_path: '/about' });
  const both = await Promise.all([bring(at), update(at, (await look(at)).mark)].map(p => p.then(r => typeof r === 'string' ? 'done' : r.status, () => 'done')));
  assert.ok(both.includes('done'));
  assert.equal((await update(at)).status, 'already');

  assert.deepEqual((await read(owner, 'about')).body, { page_title: 'About us', page_path: '/about', page_template: 'plain', lead: null, words: 'Ours.', poster: null, aside: null });
  assert.deepEqual((await read(owner, 'news')).body, { page_title: 'News', page_path: '/news', page_template: 'list', lead: null, words: null, poster: null, aside: null });
  assert.deepEqual((await read(owner, 'site_details')).body, { phone: '99', mail: 'hello@example.test' }); assert.deepEqual((await read(owner, 'site_design')).body, { accent: '#1d2526', corners: 'square', ink: '#102030' }, 'a field that is gone keeps what is in it');
  assert.equal(((await read(owner, 'menu_main')).body.menu_items as Json[]).length, 3); assert.deepEqual((await read(owner, 'menu_foot')).body, { menu_name: 'Foot of the page', menu_items: [] });
});

/** The project’s next version, which has a list and a page for tickets. */
const next = (m: Manifest) => { m.parts.pages.templates.push({ id: 'list', label: 'A list', fields: [] }); m.parts.pages.start.push({ id: 'tickets', path: '/tickets', title: 'Tickets', template: 'plain' }); };
test('a new page whose address someone has already goes in without one', async () => {
  const made = await on.http('POST', '/api/collections/site_pages/entries', { cookie: owner, body: { title: 'Tickets here', operationId: randomUUID(), values: { page_path: '/tickets', page_template: 'plain' } } });
  assert.equal(made.status, 201, made.text);
  const text = await bring(version({ change: next }));
  assert.match(text, /New page: Tickets, without an address, because Tickets here has \/tickets\. Someone can give it another under Pages\./);
  assert.match(text, /Back again: Accent, with what was in it\./);
  assert.equal((await read(owner, 'tickets')).body.page_path, null); assert.equal((await read(owner, made.json.id)).body.page_path, '/tickets');
  assert.equal((await read(owner, 'site_design')).body.accent, '#1d2526');
});

test('one that would change what people chose is refused, with the reason', async () => {
  const tried = (change: (m: Manifest) => void, fixtures?: object) => refused(version({ ...(fixtures ? { fixtures } : {}), change: m => { next(m); change(m); } })), before = await all();
  assert.deepEqual(await tried(m => { delete (m.parts as any).details; }), ['People edit the site details on this site, and this version has no place for those.']);
  assert.deepEqual(await tried(m => { delete (m as any).parts; }), ['pages', 'site details', 'design'].map((what, i) => `People edit the ${what} on this site, and this version has no place for ${['them', 'those', 'it'][i]}.`));
  assert.deepEqual(await tried(m => { const { pages } = m.parts; pages.templates[1]!.id = 'text'; for (const s of pages.start) if (s.template === 'plain') s.template = 'text'; }), ['The template Words (plain) is gone, and 3 pages use it: About us, Tickets and Tickets here.']);
  assert.deepEqual(await tried(m => { m.parts.design.fields[1]!.of = [{ value: 'round', label: 'Round' }]; m.parts.design.start.corners = 'round'; }), ['Corners is Square here, and this version has no such option.']);
  assert.deepEqual(await tried(m => { m.parts.details.fields[0]!.type = 'colour'; m.parts.details.start = {}; }), ['Phone (phone) was one line of text, and would become a colour. What people chose in it would mean something else.']);
  assert.deepEqual(await tried(m => { m.parts.details.fields.push({ id: 'ink', label: 'Ink', type: 'colour' }); }), ['ink is a field of Design, so the details can’t have one with that ID.']);
  assert.deepEqual(await tried(m => { m.schema.fields.push({ id: 'aside', label: 'Aside', type: 'text' }); }, { dusk: { title: 'Dusk', starts: null, cover: null, aside: null } }), ['aside is a field of Pages on this site, so walks can’t have one with that ID.']);
  assert.deepEqual(await all(), before);
});

test('a site from before there were parts gets them with a newer version, and keeps the rest', async () => {
  const first = { state, on, owner };
  state = await bare(); on = await run(state, entry);
  try {
    assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
    owner = await on.signIn(ada);
    await importSite(state.database, version({ change: m => { delete (m as any).parts; } }));
    const walk = (await on.http('POST', '/api/collections/walk/entries', { cookie: owner, body: { title: 'Dusk', operationId: randomUUID() } })).json.id;
    const ask = async (change: object) => { const r = await on.http('POST', '/api/schema', { cookie: owner, body: { operationId: randomUUID(), change } }); assert.equal(r.json.status, 'saved', r.text); return r.json; };
    const pages = await ask({ make: 'collection', label: 'Page', plural: 'Pages', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' });
    assert.deepEqual(await refused(version()), ['The project brings Pages, and an owner made a collection called Pages.']);
    await ask({ make: 'label', collection: pages.collection, base: pages.revision, label: 'Leaflet', plural: 'Leaflets' });
    const kept = await read(owner, walk), text = await bring(version());
    assert.match(text, /^Pages people edit\n  New: pages that people make and change here, with Opening line, Words and Poster\.\n  New template: Front page\.\n  New template: Words\.\n  New page: Tonight, at \/\.\n  New page: About, at \/about\.\nMenus\n  New: Main menu, with 3 items\./);
    assert.match(text, /Site details\n  New: Phone, one line of text\. It starts as 01 234\.\nDesign\n  New: Accent, a colour\. It starts as #1d2526\.\n  New: Corners, one of a few options\. It starts as Square\./);
    assert.deepEqual(await read(owner, walk), kept); assert.equal((await read(owner, 'home')).body.page_path, '/');
  } finally { await on.stop(); ({ state, on, owner } = first); }
});
