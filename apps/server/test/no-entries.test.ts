import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { load, sound, worthALook } from '../src/project.ts';
import { updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// A project that has neither "schema" nor "fixtures": docs/reference/project-files.md
const work = mkdtempSync(join(tmpdir(), 'wiblet-none-')), at = join(work), entry = join(work, 'main.ts'), builds = join(work, 'designs');
const manifest = { format: 1, id: 'lamp', name: 'The Lamp', template: 'site.tsx' }, put = (more: object = {}) => writeFileSync(join(at, 'wiblet.json'), JSON.stringify({ ...manifest, ...more }));
const page = (body: string, pages = '') => writeFileSync(join(at, 'site.tsx'), `import { collection, entryPages, page, site, text, useEntries } from 'wiblet';
const Home = () => <h1>${body}</h1>;
export const { parts, pages, render } = site({ layout: ({ children }: { children?: any }) => <html><head><title>Lamp</title></head><body>{children}</body></html>, pages: [page('home', '/', 'Home', Home)${pages}] });`);
let state: Installation, on: Running, owner: string;
before(async () => {
  writeFileSync(entry, ''); put(); page("{text('lead', 'Lit at six.')}");
  state = await bare(); on = await run(state, entry);
  const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201); owner = await on.signIn(ada);
});
after(async () => { await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });
const site = async () => (await on.http('GET', '/api/installation', { cookie: owner })).json.site, main = async () => (await on.http('GET', '/api/schema', { cookie: owner })).json.collections.find((c: { main?: true }) => c.main);
const update = async () => { const said = await updateSite(state.database, at, { builds }); assert.ok('plan' in said, said.status); assert.deepEqual(said.plan.refused, []); assert.equal((await updateSite(state.database, at, { builds, agreed: said.mark })).status, 'done'); return said.plan; };

test('it is sound with one page and nothing else, and what is wrong is still found', async () => {
  const p = await sound(at);
  assert.deepEqual([p.pages, p.schema.none, p.schema.plural], [['/'], true, 'Site entries']);
  assert.deepEqual(await worthALook(p), []);
  page('{(null as any).x}'); await assert.rejects(sound(at), /site\.tsx:2/);
  page("{text('lead', 'Lit at six.')}");
});

test('a page or a list of entries that nobody could ever make is told', async () => {
  page("{text('lead', 'Lit at six.')}", ", entryPages('/news', ({ entry }) => <h1>{entry.title}</h1>)");
  await assert.rejects(sound(at), /There is a page for each entry, under \/news, and wiblet\.json says nothing[^]*\{ of: collection\('event'\) \}/);
  page("{text('lead', 'Lit at six.')}{useEntries().map(e => <i key={e.id}>{e.title}</i>)}");
  assert.deepEqual((await worthALook(await sound(at))).map(w => w.says), ['A list of entries is on a page, and wiblet.json says nothing of what an entry is, so it stays empty.']);
  // Names that anyone would use are free.
  page("{text('title', 'The lamp')}{useEntries(collection('entry')).map(e => <i key={e.id}>{e.title} {e.text('name')}</i>)}");
  assert.deepEqual(await worthALook(await sound(at)), []);
  page("{text('lead', 'Lit at six.')}");
});

test('without entries no other project is any different: its digest has nothing new in it', async () => {
  const schema = { label: 'Lamp', titleField: 'title', fields: [{ id: 'title', label: 'Title', type: 'text' }] };
  writeFileSync(join(at, 'fixtures.json'), '{ "one": { "title": "One" } }'); put({ schema, fixtures: 'fixtures.json' });
  assert.ok(!('none' in (await load(at)).schema)); put();
});

test('an installation says so until the project has entries of its own, and then they take that place', async () => {
  await importSite(state.database, at);
  assert.equal((await site()).none, true); assert.equal((await main()).plural, 'Site entries');
  put({ schema: { label: 'Lamp', titleField: 'entry_title', fields: [{ id: 'entry_title', label: 'Title', type: 'text' }, { id: 'lit', label: 'Lit', type: 'date' }] }, fixtures: 'fixtures.json' });
  writeFileSync(join(at, 'fixtures.json'), '{ "one": { "entry_title": "One", "lit": null } }');
  page("{text('lead', 'Lit at six.')}", ", entryPages('/lamps', ({ entry }) => <h1>{entry.title} {entry.date('lit')}</h1>)");
  assert.match(JSON.stringify((await update()).says), /Site entries are now called Lamps/);
  assert.ok(!('none' in await site())); assert.deepEqual([(await main()).plural, (await main()).fields.length], ['Lamps', 2]);
  // Taking them out again loses nothing: the field leaves the form, as in any project.
  put(); page("{text('lead', 'Lit at six.')}"); await update(); assert.equal((await site()).none, true);
});
