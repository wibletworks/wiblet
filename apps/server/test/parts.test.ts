import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { admin, artist, ARTIST, as, asServer, body, change, database, exhibition, FIELDS, holding, one, pool, PROJECT, record, rows, save, waiting } from './structure-world.ts';
import { draftsHost, setUp } from '../src/database.ts';
import { entriesOf } from '../src/entries.ts';

// A site's own pages, menus, details and design settings, in the real database.
const field = (id: string, type: string, more = {}) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), type, ...more });
const PARTS = {
  pages: {
    fields: [field('lead', 'text'), field('words', 'long-text'), field('poster', 'image', { options: [] })],
    templates: [{ id: 'front', label: 'Front page', fields: ['lead', 'poster'] }, { id: 'plain', label: 'Words', help: 'A heading and text.', fields: ['lead', 'words'] }],
    start: [{ id: 'home', path: '/', title: 'Visit', template: 'front', values: { lead: 'Mind the last step.', poster: { asset: 'wall', alt: 'A wet wall' } } }, { id: 'about', path: '/about', title: 'About', template: 'plain', values: {} }],
  },
  menus: [{ id: 'main', label: 'Main menu', start: [{ label: 'Visit', entry: 'home' }, { label: 'Write', href: 'mailto:hello@example.test' }] }],
  details: { fields: [field('phone', 'text')], start: { phone: '01 234' } },
  design: { fields: [field('accent', 'colour'), field('corners', 'option', { of: [{ value: 'round', label: 'Round' }, { value: 'square', label: 'Square' }] })], start: { accent: '#1d2526', corners: 'square' } },
};
type Parts = typeof PARTS;
const put = (site: string, parts: object = PARTS, links = { poster: 'asset' }) => admin.query('SELECT put_parts($1, $2, $3::jsonb, $4::jsonb)', [site, 'ada', JSON.stringify(parts), JSON.stringify(links)]);
/** A site as an import leaves it: Ada owns it, and Kit may make things. */
async function made(site: string, parts: object = PARTS) {
  for (const [kind, id, src] of [['asset', 'wall', 'data:image/png;base64,AA==']]) await admin.query('INSERT INTO link_targets VALUES ($1, $2, $3, $4, $5)', [site, kind, id, 'A wall', src]);
  await admin.query("INSERT INTO link_grants (site, kind, id, actor) VALUES ($1, 'asset', 'wall', 'ada'), ($1, 'asset', 'wall', 'kit')", [site]);
  await admin.query("INSERT INTO link_fields VALUES ($1, 'cover', 'asset'), ($1, 'poster', 'asset')", [site]);
  await record(site, { ...PROJECT, parts });
  await admin.query("INSERT INTO site_owners VALUES ($1, 'ada')", [site]);
  for (const who of ['ada', 'kit']) await admin.query('SELECT let_create($1, $2)', [site, who]);
  await put(site, parts);
}
const everything = (site: string) => rows(`SELECT m.name, e.revision, e.actor, e.body::text FROM edits e JOIN site_drafts m USING (draft) WHERE m.site = $1 ORDER BY 1, 2`, site);
const structureOf = (site: string) => rows('SELECT collection, revision, definition::text FROM schema_revisions WHERE site = $1 ORDER BY 1, 2', site);
const schema = async (site: string, who: string) => JSON.parse(await asServer('SELECT read_schema($1, $2)', site, who)) as { collections: any[] };
const issue = (field: string, says: string) => ({ status: 'invalid', issues: { [field]: says } });
const TAKEN = issue('page_path', 'Another page has this address. Choose another.');

test('a project’s parts are entries like any other, written once as the owner’s own first edits', async () => {
  await made('parts');
  const before = [await everything('parts'), await structureOf('parts')];
  await Promise.all([put('parts'), put('parts')]);
  assert.deepEqual([await everything('parts'), await structureOf('parts')], before);

  assert.deepEqual((await body('parts', 'home', 'ada')).body, { page_title: 'Visit', page_path: '/', page_template: 'front', lead: 'Mind the last step.', words: null, poster: { asset: 'wall', alt: 'A wet wall' } });
  assert.deepEqual((await body('parts', 'menu_main', 'ada')).body, { menu_name: 'Main menu', menu_items: PARTS.menus[0]!.start });
  assert.deepEqual((await body('parts', 'site_design', 'ada')).body, { accent: '#1d2526', corners: 'square' });
  assert.deepEqual(await rows("SELECT part, collection FROM site_parts WHERE site = 'parts' ORDER BY 1"), [['design', 'site_design'], ['details', 'site_details'], ['menus', 'site_menus'], ['pages', 'site_pages']]);
  assert.deepEqual(await rows("SELECT DISTINCT e.actor FROM edits e JOIN site_drafts m USING (draft) WHERE m.site = 'parts'"), [['ada']]);
});

test('a field that is new to a page starts with its words there, once, and on no other page', async () => {
  await made('words'); await save('words', 'home', 'ada', 'one', { lead: 'Mind the first step.' });
  const next = structuredClone(PARTS); next.pages.fields.push(field('hint', 'text'), field('aside', 'text')); next.pages.templates[0]!.fields.push('hint', 'aside'); Object.assign(next.pages.start[0]!.values, { lead: 'Mind every step.', hint: 'Lamps are by the gate.' });
  const before = (await everything('words')).length; await put('words', next);
  assert.deepEqual((await body('words', 'home', 'ada')).body, { page_title: 'Visit', page_path: '/', page_template: 'front', lead: 'Mind the first step.', words: null, poster: { asset: 'wall', alt: 'A wet wall' }, hint: 'Lamps are by the gate.', aside: null });
  assert.equal((await body('words', 'about', 'ada')).body.hint, null); assert.equal((await everything('words')).length, before + 1, 'one edit, of one page');
  await save('words', 'home', 'ada', 'two', { hint: null }); await put('words', next); next.pages.start[0]!.values.lead = 'x'; await put('words', next);
  assert.deepEqual([(await body('words', 'home', 'ada')).body.hint, (await everything('words')).length], [null, before + 2]);
  // About shows it from now on too, and never had anything in it. Home had, and what someone took out stays out.
  next.pages.templates[1]!.fields.push('hint'); Object.assign(next.pages.start[1]!, { values: { hint: 'Two lamps and a door.', words: 'Too late for this one.' } }); await put('words', next); await put('words', next);
  assert.deepEqual([(await body('words', 'home', 'ada')).body.hint, (await body('words', 'about', 'ada')).body.hint, (await body('words', 'about', 'ada')).body.words, (await everything('words')).length], [null, 'Two lamps and a door.', null, before + 3]);
});

test('people who can make things keep the pages and menus, and only owners the details and the design', async () => {
  await made('keepers');
  const kit = async (name: string) => (await body('keepers', name, 'kit')).readOnly;
  assert.deepEqual(await kit('about'), []); assert.deepEqual(await kit('menu_main'), []);
  assert.deepEqual(await kit('site_details'), ['phone']); assert.deepEqual(await kit('site_design'), ['accent', 'corners']);
  assert.deepEqual(await as('jo', 'keepers').read('home'), { status: 'denied' });
  const seen = await schema('keepers', 'kit'), of = (part: string) => seen.collections.find(c => c.part === part);
  assert.deepEqual(['pages', 'menus', 'details', 'design'].map(p => of(p).mayAdd), [true, false, false, false]);
  assert.deepEqual(of('pages').fields.map((f: any) => f.id), ['page_template', 'page_title', 'page_path', 'lead', 'words', 'poster']);
  assert.deepEqual(of('pages').templates, PARTS.pages.templates);
  assert.deepEqual(of('pages').fields[0].of, [{ value: 'front', label: 'Front page' }, { value: 'plain', label: 'Words', help: 'A heading and text.' }]);
  assert.equal(of('pages').revision, undefined); // Not Kit’s to know.
  for (const what of ['site_menus', 'site_details', 'site_design']) assert.equal(await asServer('SELECT create_once($1, $2, $3, $4)', 'keepers', 'ada', `make-${what}`, what), null);
});

test('everyone with a job gets each page, menu and setting as the job says, and whoever lost their access gets none', async () => {
  await made('jobs');
  const give = (who: string, ...jobs: string[]) => admin.query("SELECT give_jobs('jobs', $1, $2::text[], 'ada')", [who, jobs]);
  await give('ed', 'editor'); await give('rea', 'reviewer'); await give('left', 'editor'); await give('left');
  /** What someone may do in an entry: nothing, read it, or save every field of it too. */
  const may = async (who: string, name: string) => { const said = await as(who, 'jobs').read(name); return said.status !== 'ok' ? said.status : said.draft.readOnly?.length === 0 ? 'save' : said.draft.readOnly?.length === Object.keys(said.draft.body).length ? 'read' : 'some'; };
  const all = async (name: string) => Promise.all(['ada', 'kit', 'ed', 'rea', 'left'].map(who => may(who, name)));
  const brought = async (page: string) => { assert.deepEqual(await all(page), ['save', 'save', 'save', 'read', 'denied'], page); };
  await brought('home'); await brought('menu_main');
  for (const name of ['site_details', 'site_design']) assert.deepEqual(await all(name), ['save', 'read', 'read', 'read', 'denied'], name);

  // Made later by an editor, and brought later by a newer project.
  const page = String(await asServer("SELECT create_once('jobs', 'ed', 'make', 'site_pages')")).split(' ')[1]!;
  await brought(page);
  assert.equal(await asServer("SELECT create_once('jobs', 'rea', 'make', 'site_pages')"), null); assert.equal(await asServer("SELECT create_once('jobs', 'left', 'make', 'site_pages')"), null);
  const parts = structuredClone(PARTS);
  parts.pages.start.push({ id: 'contact', path: '/contact', title: 'Contact', template: 'plain', values: {} }); parts.menus.push({ id: 'foot', label: 'Foot', start: [] }); parts.design.fields.push(field('paper', 'colour'));
  await put('jobs', parts);
  await brought('contact'); await brought('menu_foot'); assert.deepEqual(await all('site_design'), ['save', 'read', 'read', 'read', 'denied']);
  assert.deepEqual(await rows("SELECT field FROM draft_grants WHERE site = 'jobs' AND actor = 'left'"), []);

  // Someone who leaves while a page is being made waits for it, and doesn't keep it.
  const making = await holding(t => t.query("SELECT create_entry('jobs', 'ada', 'site_pages')")), leaving = give('ed');
  await waiting(); await making.end(); await leaving;
  assert.deepEqual(await rows("SELECT name FROM draft_grants WHERE site = 'jobs' AND actor = 'ed'"), []);
  assert.deepEqual((await all(page)), ['save', 'save', 'denied', 'read', 'denied']);
});

test('where a picture or an entry is used, the site’s details go by what they are', async () => {
  const parts = { ...PARTS, details: { fields: [field('phone', 'text'), field('logo', 'image'), field('host', 'choice')], start: { phone: '01 234', logo: { asset: 'wall', alt: 'Us' } } } };
  await made('uses', { ...PARTS, details: { fields: [field('phone', 'text')], start: { phone: '01 234' } } });
  const kind = (await change('uses', 'ada', 'artist', ARTIST)).collection, iris = await artist('uses', 'ada', 'Iris');
  await put('uses', parts, { poster: 'asset', logo: 'asset', host: kind } as any);
  assert.equal((await save('uses', 'site_details', 'ada', 'host', { host: iris })).status, 'saved');
  const { pictures } = JSON.parse(await asServer('SELECT list_pictures($1, $2)', 'uses', 'ada'));
  assert.deepEqual(pictures[0].uses.map((u: any) => [u.id, u.field, u.title]), [['site_details', 'logo', 'Site details'], ['home', 'poster', 'Visit']]);
  assert.deepEqual(JSON.parse(await asServer('SELECT entry_uses($1, $2, $3)', 'uses', iris, 'ada')).map((u: any) => u.title), ['Site details']);
});

test('each new type takes its own values and nothing else', async () => {
  await made('types');
  const set = (name: string, f: string, value: any) => save('types', name, 'ada', crypto.randomUUID(), { [f]: value });
  const page = (value: any) => set('about', 'page_path', value), items = (...value: any[]) => set('menu_main', 'menu_items', value);
  for (const ok of [null, '/a', '/find-us/by_train/2', '/-a', '/about']) assert.equal((await page(ok)).status, 'saved', String(ok));
  for (const no of ['', 'about', '/a/', '//a', '/a b', '/é', '/a?b', '/-', '/-/release', 7, ['/a'], `/${'a'.repeat(200)}`]) assert.deepEqual(await page(no), issue('page_path', 'This has to be an address on this site, such as /about.'), String(no));
  for (const no of ['gone', '', 1]) assert.deepEqual(await set('about', 'page_template', no), issue('page_template', 'This isn’t one of the choices. Choose another.'));
  assert.equal((await set('about', 'page_template', 'front')).status, 'saved'); assert.equal((await set('site_design', 'corners', null)).status, 'saved');
  assert.deepEqual(await set('site_design', 'corners', 'front'), issue('corners', 'This isn’t one of the choices. Choose another.')); // another field’s
  for (const ok of [null, '#ABCDEF', '#012345']) assert.equal((await set('site_design', 'accent', ok)).status, 'saved');
  for (const no of ['', 'red', '#12345', '#1234567', '#12345g', 123456]) assert.deepEqual(await set('site_design', 'accent', no), issue('accent', 'This has to be a colour, such as #1d2526.'));

  const MENU = issue('menu_items', 'Each item needs a name, and a page or an address that starts with https://, http://, mailto:, tel: or /.');
  for (const href of ['https://example.test/a?b=c#d', 'http://example.test', 'mailto:a@example.test', 'tel:+44123', '/', '/about', '/works?sort=new#top', '']) assert.equal((await items({ label: 'A', href })).status, 'saved', href);
  for (const href of ['javascript:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', '//example.test', '/\\example.test', 'about', 'https://', 'ftp://example.test', 'https://a b', 5, null]) assert.deepEqual(await items({ label: 'A', href }), MENU, String(href));
  for (const no of [{ label: 'A' }, { href: '/' }, { label: 'A', href: '/', entry: 'home' }, { label: 'A', href: '/', more: 1 }, { label: 1, href: '/' }, { label: 'a\nb', href: '/' }, 'A', null, { label: 'A', entry: 'a b' }]) assert.deepEqual(await items(no), MENU, JSON.stringify(no));
  assert.deepEqual(await items(...Array.from({ length: 51 }, () => ({ label: 'A', href: '/' }))), MENU);
  assert.equal((await items(...Array.from({ length: 50 }, () => ({ label: '', entry: 'home' })))).status, 'saved');
  assert.deepEqual(await set('menu_main', 'menu_items', 'A'), MENU);
});

test('a menu goes to a page or to one of the site’s own entries, and only to what its writer can see', async () => {
  await made('links');
  assert.equal((await change('links', 'ada', 'artist', ARTIST)).status, 'saved');
  await exhibition('links', 'tides', { ada: FIELDS }); // not Kit’s
  const someone = await artist('links', 'ada', 'Iris'), items = (who: string, ...entries: string[]) => save('links', 'menu_main', who, crypto.randomUUID(), { menu_items: entries.map(entry => ({ label: 'A', entry })) });
  const no = issue('menu_items', 'This isn’t available to you. Choose another.');
  for (const entry of ['tides', 'nothing', 'site_design', 'menu_main', someone]) assert.deepEqual(await items('kit', 'home', entry), no, entry);
  assert.equal((await items('ada', 'home', 'about', 'tides')).status, 'saved');

  // Kit can't see one of them now, so the whole menu is out of sight, and leaves no trace.
  const seen = await body('links', 'menu_main', 'kit');
  assert.deepEqual(Object.keys(seen.body), ['menu_name']);
  assert.deepEqual(await as('kit', 'links').save({ draftId: 'menu_main', operationId: 'guess', baseRevision: seen.revision, body: { ...seen.body, menu_items: [] } }), { status: 'denied' });
  assert.deepEqual(JSON.parse(await asServer('SELECT entry_uses($1, $2, $3)', 'links', 'about', 'kit')), []);
  assert.deepEqual(JSON.parse(await asServer('SELECT entry_uses($1, $2, $3)', 'links', 'tides', 'ada')), [{ id: 'menu_main', collection: 'site_menus', field: 'menu_items', title: 'Main menu' }]);
  assert.equal((await items('ada', 'home')).status, 'saved');
  assert.deepEqual(Object.keys((await body('links', 'menu_main', 'kit')).body).sort(), ['menu_items', 'menu_name']);
  // It is the same for an edit that comes past every check: a link to nothing is not stored.
  await assert.rejects(admin.query("SELECT save_edit(draft, 'ada', 'by hand', (SELECT max(revision) FROM edits e WHERE e.draft = m.draft), '{\"menu_items\": [{\"label\": \"A\", \"entry\": \"nothing\"}]}') FROM site_drafts m WHERE site = 'links' AND name = 'menu_main'"), { code: '23502' });
});

test('two pages never have one address, also when both are saved at once', async () => {
  await made('addresses');
  assert.deepEqual(await save('addresses', 'about', 'ada', 'one', { page_path: '/' }), TAKEN);
  assert.equal((await save('addresses', 'home', 'ada', 'two', { page_path: null })).status, 'saved');
  assert.equal((await save('addresses', 'about', 'ada', 'one', { page_path: '/' })).status, 'saved');
  assert.deepEqual(await save('addresses', 'home', 'ada', 'back', { page_path: '/', lead: 'Kept out with it' }), TAKEN);
  assert.equal((await save('addresses', 'home', 'ada', 'more', { page_path: null, lead: 'Two pages can be off the site' })).status, 'saved');

  const both = await Promise.all((['home', 'about'] as const).map((name, i) => save('addresses', name, i ? 'kit' : 'ada', 'race', { page_path: '/here' })));
  assert.deepEqual(both.map(r => r.status).sort(), ['invalid', 'saved']);
  // The second waits for the first to end, whichever way it does.
  const held = await holding(client => client.query('SELECT pg_advisory_xact_lock(address_turn($1))', ['addresses']));
  const waits = save('addresses', 'home', 'ada', 'waits', { page_path: '/other' });
  await waiting(); await held.end();
  assert.equal((await waits).status, 'saved');
  // A repeat gets its first answer, although the address has moved on.
  const was = await body('addresses', 'home', 'ada'), request = { draftId: 'home', operationId: 'once', baseRevision: was.revision, body: { ...was.body, page_path: '/once' } }, first = await as('ada', 'addresses').save(request);
  assert.equal(first.status, 'saved');
  assert.equal((await save('addresses', 'home', 'ada', 'moves', { page_path: null })).status, 'saved'); assert.equal((await save('addresses', 'about', 'ada', 'takes', { page_path: '/once' })).status, 'saved');
  assert.deepEqual(await as('ada', 'addresses').save(request), first);
});

test('a newer project adds what is missing and changes nothing that someone wrote', async () => {
  await made('newer');
  await save('newer', 'home', 'kit', 'words', { lead: 'Ours now.', words: 'Kept.' }); await save('newer', 'about', 'ada', 'moved', { page_path: '/contact' });
  const parts = structuredClone(PARTS) as Omit<Parts, 'design'> & { design: object };
  parts.pages.fields = [field('lead', 'long-text'), field('aside', 'text'), field('poster', 'image')]; // words is gone, lead holds the same thing
  parts.pages.templates = [{ id: 'front', label: 'Front', fields: ['lead', 'poster'] }, { id: 'plain', label: 'Words', help: 'Text.', fields: ['lead', 'aside'] }];
  parts.pages.start = [{ ...PARTS.pages.start[0]!, title: 'Something else' }, { id: 'contact', path: '/contact', title: 'Contact', template: 'plain', values: { lead: 'Write.' } as any }];
  parts.menus = [...PARTS.menus, { id: 'foot', label: 'Foot', start: [{ label: 'Contact', entry: 'contact' }] as any }];
  parts.design = { fields: [...PARTS.design.fields, field('paper', 'colour')], start: { accent: '#ffffff', corners: 'round', paper: '#eef0ec' } };
  const was = await everything('newer');
  await put('newer', parts);
  const now = await everything('newer'), kept = now.filter(r => was.some(w => JSON.stringify(w) === JSON.stringify(r)));
  assert.equal(kept.length, was.length);
  assert.deepEqual(now.filter(r => !kept.includes(r)).map(([name, revision, actor]) => [name, revision, actor]), [['contact', '1', 'ada'], ['menu_foot', '1', 'ada'], ['site_design', '2', 'ada']]);
  // An address someone uses is theirs, so the new page starts off the site.
  assert.equal((await body('newer', 'contact', 'kit')).body.page_path, null);
  assert.deepEqual((await body('newer', 'site_design', 'kit')).body, { accent: '#1d2526', corners: 'square', paper: '#eef0ec' });
  const pages = (await schema('newer', 'kit')).collections.find(c => c.part === 'pages');
  assert.deepEqual(pages.fields.map((f: any) => f.id), ['page_template', 'page_title', 'page_path', 'lead', 'aside', 'poster']);
  assert.equal(pages.templates[1].help, 'Text.');
  assert.deepEqual([(await body('newer', 'home', 'kit')).body.words, (await body('newer', 'home', 'kit')).body.aside], ['Kept.', null]);
  const menus = async () => (await schema('newer', 'kit')).collections.find(c => c.part === 'menus').menus;
  assert.deepEqual(await menus(), ['menu_main', 'menu_foot']);
  await put('newer', parts); assert.deepEqual(await everything('newer'), now);
  await put('newer'); // The field comes back with what was in it.
  assert.deepEqual((await schema('newer', 'kit')).collections.find(c => c.part === 'pages').fields.map((f: any) => f.id), ['page_template', 'page_title', 'page_path', 'lead', 'words', 'poster']);
  assert.deepEqual(await everything('newer'), now); assert.deepEqual(await menus(), ['menu_main'], 'the other is still there, and no page has a place for it');
  const { menus: _, ...none } = PARTS; await put('newer', none); assert.deepEqual(await menus(), []); await put('newer'); assert.deepEqual(await menus(), ['menu_main']);
  await assert.rejects(put('newer', { ...PARTS, details: { fields: [field('phone', 'colour')], start: { phone: null } } }), /the field phone cannot become another/);
});

test('nobody adds to a part, renames it or links to it under Structure', async () => {
  await made('fixed');
  const revision = (await schema('fixed', 'ada')).collections.find(c => c.part === 'pages').revision, says = 'The site’s project says what this holds, so it can only be changed there.';
  assert.deepEqual(await change('fixed', 'ada', 'field', { make: 'field', collection: 'site_pages', base: revision, label: 'More', type: 'text', shared: true }), { status: 'invalid', issues: { label: says } });
  assert.deepEqual(await change('fixed', 'ada', 'name', { make: 'label', collection: 'site_pages', base: revision, label: 'Sheet', plural: 'Sheets' }), { status: 'invalid', issues: { label: says } });
  assert.deepEqual(await change('fixed', 'ada', 'link', { make: 'field', collection: 'exhibition', base: 1, label: 'Page', type: 'choice', target: 'site_pages', shared: true }), { status: 'invalid', issues: { target: 'Choose what this links to.' } });
  assert.equal((await change('fixed', 'ada', 'same', { ...ARTIST, label: 'Sheet', plural: 'Pages' })).issues?.plural, 'Something here has that name already.');
  // Their IDs are used like any other’s, so an owner's field gets another.
  assert.equal((await change('fixed', 'ada', 'phone', { make: 'field', collection: 'exhibition', base: 1, label: 'Phone', type: 'text', shared: true })).field.startsWith('phone-'), true);
});

test('a page is made with its title, template and address at once, or not at all', async () => {
  await made('making');
  const by = (who: string) => entriesOf(draftsHost(pool, async () => {}), who, 'making'), make = (values?: unknown, title = 'Find us', operation = 'make', who = 'kit') => by(who).create(title, operation, 'site_pages', values);
  const count = () => one("SELECT count(*)::int FROM site_drafts WHERE site = 'making'"), before = await count();
  assert.equal(await make({ page_path: '/about', page_template: 'plain' }), 'address');
  for (const no of [{ page_path: 'find us' }, { page_template: 'gone' }, { phone: '1' }, { nothing: 1 }, { page_title: 'Another' }, [], 'plain', null, { lead: '\0' }]) assert.equal(await make(no), 'values', JSON.stringify(no));
  assert.equal(await make({}, ' '), 'title');
  assert.equal(await make({ page_template: 'plain' }, 'Find us', 'make', 'jo'), 'denied');
  assert.equal(await count(), before);

  // Twice at once, as after a lost answer, is one page.
  const values = { page_path: '/find-us', page_template: 'plain', lead: 'By the steps.' }, [one_, two] = await Promise.all([make(values), make(values)]) as { id: string; title: string }[];
  assert.deepEqual(one_, two); assert.equal(await count(), Number(before) + 1);
  const { revision, body: held } = await body('making', one_!.id, 'ada');
  assert.deepEqual([revision, held], [1, { page_title: 'Find us', ...values, words: null, poster: null }]);
  assert.equal((await save('making', one_!.id, 'ada', 'moves', { page_path: null })).status, 'saved');
  assert.equal((await save('making', 'about', 'ada', 'takes', { page_path: '/find-us' })).status, 'saved');
  assert.deepEqual(await make(values), one_, 'its own first answer still');
  for (const other of [{ ...values, lead: 'Other' }, { page_path: '/find-us', page_template: 'plain' }, {}, undefined]) assert.equal(await make(other), 'mismatch', JSON.stringify(other));
  assert.equal(await make(values, 'Another title'), 'mismatch');

  // What an older screen sends. The rest can wait.
  const bare = await make(undefined, 'Later', 'later') as { id: string };
  assert.equal((await body('making', bare.id, 'kit')).body.page_template, null);
  assert.deepEqual(await make(undefined, 'Later', 'later'), bare);
  assert.deepEqual(await by('kit').entries('site_pages'), [{ id: 'about', title: 'About' }, { id: one_!.id, title: 'Find us' }, { id: bare.id, title: 'Later' }, { id: 'home', title: 'Visit' }]);
  assert.deepEqual(await by('kit').entries('site_details'), [{ id: 'site_details', title: 'Site details' }]);
});

test('a page an editor makes is there for the team with all it began with, and one that is refused is nobody’s', async () => {
  await made('teams');
  const give = (who: string, ...jobs: string[]) => admin.query("SELECT give_jobs('teams', $1, $2::text[], 'ada')", [who, jobs]);
  await give('ed', 'editor'); await give('eve', 'editor'); await give('rea', 'reviewer'); await give('left', 'editor'); await give('left');
  const make = (who: string, path: string) => entriesOf(draftsHost(pool, async () => {}), who, 'teams').create('Find us', `make ${path}`, 'site_pages', { page_path: path, page_template: 'plain' });
  const grants = () => one("SELECT count(*)::int FROM draft_grants WHERE site = 'teams'"), before = await grants();
  assert.equal(await make('ed', '/about'), 'address'); assert.equal(await make('rea', '/us'), 'denied'); assert.equal(await make('left', '/us'), 'denied');
  assert.equal(await grants(), before);
  const { id } = await make('ed', '/us') as { id: string }, whole = { page_title: 'Find us', page_path: '/us', page_template: 'plain', lead: null, words: null, poster: null };
  for (const who of ['ada', 'eve', 'rea']) assert.deepEqual((await body('teams', id, who)).body, whole, who);
  assert.equal((await save('teams', id, 'eve', 'words', { words: 'By the steps.' })).status, 'saved'); assert.deepEqual(await save('teams', id, 'rea', 'no', { words: 'Mine' }), { status: 'denied' });
  assert.deepEqual(await as('left', 'teams').read(id), { status: 'denied' });
  // Whoever made it has it only for as long as they have the job.
  await give('ed');
  assert.deepEqual(await as('ed', 'teams').read(id), { status: 'denied' }); assert.equal(await make('ed', '/us'), 'denied', 'nor by asking again');
});

test('an agent lent a page is held to the same rules, and its refusals are on the record', async () => {
  await made('lent');
  const agent = await one("SELECT issue_agent('lent', 'ada', 'about', 'x', '[]', '{}', 1, 'x')");
  assert.equal(agent, 'invalid'); // no fields, for the shape of the call
  const id = String(await asServer("SELECT issue_agent('lent', 'ada', 'Writer', 'about', '[\"page_path\", \"page_template\", \"lead\"]', '{}', 1, repeat('a', 64))"));
  assert.equal(await asServer("SELECT issue_agent('lent', 'ada', 'Writer', 'menu_main', '[\"menu_items\"]', '{}', 1, repeat('b', 64))"), 'invalid'); // It would see nothing of it.
  const set = (operationId: string, field: string, value: string, baseRevision = 1) => as(id, 'lent').setField({ draftId: 'about', operationId, baseRevision, field, value });
  assert.deepEqual(await set('a', 'page_path', '/'), TAKEN);
  assert.deepEqual(await set('b', 'page_template', 'gone'), issue('page_template', 'This isn’t one of the choices. Choose another.'));
  assert.deepEqual(await set('c', 'page_path', '/us'), { status: 'saved', revision: 2 });
  const { activity } = JSON.parse(await asServer("SELECT read_activity('lent', 'about', 'ada', NULL)"));
  assert.deepEqual(activity.filter((a: any) => a.what === 'refused').map((a: any) => a.reason), ['invalid', 'invalid']);
});

test('an installation from before the new types takes them, and setting up again does nothing more', async () => {
  const says = () => one("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'collection_fields_type_check'"), now = await says();
  await record('older'); await exhibition('older', 'tides', { ada: FIELDS });
  await admin.query("ALTER TABLE collection_fields DROP CONSTRAINT collection_fields_type_check");
  // As it was: the rows of the other tests here would not fit it, so it only holds for new ones.
  await admin.query("ALTER TABLE collection_fields ADD CONSTRAINT collection_fields_type_check CHECK (type IN ('text', 'long-text', 'date', 'choice', 'image')) NOT VALID");
  const secret = JSON.parse(readFileSync(new URL('../../../.wiblet-local/test/state.json', import.meta.url), 'utf8')).secret;
  await setUp(database, secret); assert.equal(await says(), now);
  const id = await one("SELECT oid FROM pg_constraint WHERE conname = 'collection_fields_type_check'");
  await setUp(database, secret); assert.equal(await one("SELECT oid FROM pg_constraint WHERE conname = 'collection_fields_type_check'"), id);
  assert.equal((await save('older', 'tides', 'ada', 'after', { title: 'Tides' })).status, 'saved');
});
