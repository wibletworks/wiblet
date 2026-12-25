import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Json } from '../../admin/src/contracts.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { draftsPool } from '../src/database.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { planned, updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { project, remove } from './parts-project.ts';
import { reactSite } from './react-project.ts';

// A site that was imported in the plain way, used, and then written in React: docs/react-pages.md.
const work = mkdtempSync(join(tmpdir(), 'wiblet-react-')), entry = join(work, 'main.ts'), delivery = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, folders: string[] = [];
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
let state: Installation, on: Running, visitors: Awaited<ReturnType<typeof serveSite>>, owner: string;
const old = (): string => { const at = project({ change: m => { m.parts.menus.pop(); } }); folders.push(at); return at; };

const own = (...how: Parameters<typeof reactSite>): string => { const at = reactSite(...how); folders.push(at); return at; };
const update = (at: string, agreed?: string) => updateSite(state.database, at, { agreed, builds: delivery.builds });
async function bring(at: string): Promise<string> { const r = await update(at); assert.ok('plan' in r, r.status); assert.equal((await update(at, r.mark)).status, 'done'); return planned(r.plan); }
const read = async (id: string) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie: owner })).json.draft;
const save = async (id: string, change: { [fieldId: string]: Json }) => { const now = await read(id), r = await on.http('POST', `/api/entries/${id}/draft`, { cookie: owner, body: { draftId: id, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } }); assert.equal(r.json.status, 'saved', r.text); };
const drafts = async () => (await on.admin.query('SELECT m.name, d.revision::int, d.body FROM drafts.site_drafts m CROSS JOIN LATERAL drafts.read_draft(m.draft) d ORDER BY 1')).rows;
const ask = async (name: string, body: object) => (await on.http('POST', `/api/release/${name}`, { cookie: owner, body })).json;
const front = async () => (await fetch(visitors.origin)).text();
async function publish(): Promise<string> {
  const { serving, design, differences } = await ask('compare', { destinationId: 'test' }).then(r => { assert.ok(r.serving, JSON.stringify(r)); return r; });
  const made = await ask('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', ...(design?.next ? { design: design.next } : {}), changes: differences.map((d: any) => ({ recordId: d.recordId, fieldId: d.fieldId, value: d.draft })) }); assert.equal(made.status, 'frozen', JSON.stringify(made));
  const { candidate: c } = await ask('candidate', { candidateId: made.candidateId });
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(act, { operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion }), { status: 'applied' }, act);
  return c.id;
}

before(async () => {
  visitors = await serveSite(join(delivery.delivery, 'test'), await freePort()); state = await bare(); on = await run(state, entry, { publishing: installedPublishing(delivery) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201); owner = await on.signIn(ada);
  const at = old(); await importSite(state.database, at); await openPublishing(state.database, delivery, visitors.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
});
after(async () => { await on?.stop(); await visitors?.stop(); stopDatabase(); for (const at of folders) remove(at); rmSync(work, { recursive: true, force: true }); });

test('a site moves to React with every word kept, and visitors see nothing until it is published', { timeout: 60_000 }, async () => {
  const dusk = (await on.http('POST', '/api/exhibitions', { cookie: owner, body: { title: 'Dusk', operationId: 'dusk' } })).json.id as string; await save(dusk, { starts: '2027-02-01' });
  await save('home', { lead: 'Bring two coats.' }); await save('about', { words: 'Ours.', page_path: '/us' }); await save('site_details', { phone: '99' }); await publish();
  const before = await drafts(), seen = await front(), text = await bring(own());
  assert.match(seen, /Bring two coats/); assert.deepEqual(await drafts(), before, 'no draft has another word or another edit'); assert.equal(await front(), seen);
  assert.doesNotMatch(text, /Pages people edit|Menus|Site details|Gone|New/, 'there is nothing to say of the fields'); assert.match(text, /Different, with the same content: \/, \/us and \/walks\/<Dusk>\./);
  assert.equal((await update(own())).status, 'already');
  await publish(); const now = await front();
  assert.match(now, /<p class="lead">Bring two coats\.<\/p>/); assert.match(now, /<img [^>]*src="\/[^"]+"[^>]*alt="A paper lamp"/, 'the picture is a file of the site'); assert.doesNotMatch(now, /data:|data-wb|<script/);
  assert.ok(now.includes(`<li><a href="/walks/${dusk}">Dusk</a></li>`), now); assert.match(await (await fetch(`${visitors.origin}/walks/${dusk}`)).text(), /<h1>Dusk<\/h1><p>From <span>2027-02-01<\/span><\/p>/);
  assert.match(await (await fetch(`${visitors.origin}/nowhere`)).text(), /There is nothing here/);
});

test('the editor’s pages are drawn from the same code, with the marks', async () => {
  await save('home', { lead: 'Not published.' });
  // The admin loads this module and draws with it at every letter.
  const { digest } = (await on.admin.query('SELECT digest FROM installation.sites')).rows[0];
  const { text } = await on.http('GET', `/workbench/site/${digest}.js`, { cookie: owner }), { render } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
  // Compiling keeps a few lines of React’s notice and none of Wiblet’s, and both licences ask for the whole of it.
  for (const licence of ['../src/react/LICENSE', '../node_modules/react/LICENSE']) { const whole = readFileSync(new URL(licence, import.meta.url), 'utf8').trim(); assert.match(whole, /^MIT License[\s\S]*Permission is hereby granted[\s\S]*WITHOUT WARRANTY/); assert.ok(text.includes(whole), licence); }
  const { html, occurrences } = render({ path: '/', records: {}, purpose: 'preview', look: () => '', page: { id: 'home', path: '/', title: 'Tonight', template: 'front', values: { lead: 'Not published.' } }, site: { pages: {}, menus: {}, details: {}, design: {} } });
  assert.match(html, /<p class="lead" data-wb-occurrence="lead:home">Not published\.<\/p>/); assert.ok(occurrences.length); assert.doesNotMatch(await front(), /Not published/);
});

test('an earlier release still draws after the site changed again', async () => {
  const seen = await front(); await bring(own([["<h1>{title}</h1>\n    {lead.filled", "<h1>{title}</h1><p>{text('hint', 'Lamps are by the gate.')}</p>\n    {lead.filled"]]));
  assert.equal(await front(), seen); assert.equal((await read('home')).body.hint, 'Lamps are by the gate.');
  await publish(); assert.match(await front(), /<p>Lamps are by the gate\.<\/p>/);
});

test('a collection that its owner made has pages in React, with only what the code asks for', async () => {
  const pool = draftsPool(state.database), me = (await on.admin.query('SELECT owner FROM installation.installation')).rows[0].owner as string;
  const as = async (sql: string, ...values: unknown[]) => (await pool.query({ text: sql, values, rowMode: 'array' })).rows[0]![0] as string, SITE = (await on.admin.query('SELECT id FROM installation.sites')).rows[0].id as string;
  let base = 0; const change = async (asked: object) => { const said = JSON.parse(await as('SELECT change_structure($1, $2, $3, $4::jsonb)', SITE, me, randomUUID(), JSON.stringify({ ...asked, ...(base ? { base } : {}) }))); assert.equal(said.status, 'saved', JSON.stringify(said)); base = said.revision; return said; };
  try {
    const text = await bring(own([['about, home,', "about, home, page('works', '/work', 'Work', () => <ul>{useEntries(works).filter(w => w.text('sold').value !== 'yes').map(w => <li key={w.id}><a href={w.path}>{w.title}</a></li>)}</ul>), entryPages('/work', Work, { of: works }),"]], "const works = collection('portfolio', { label: 'Portfolio item', plural: 'Portfolio' });\nconst Work = ({ entry }: { entry: CollectionEntry }) => <><h1>{entry.title}</h1><p>{entry.text('client')}</p></>;"));
    assert.match(text, /New: a page for each of Portfolio, at \/work\/…\./); assert.match(text, /There is no collection with the ID portfolio here/);
    await change({ make: 'collection', label: 'Portfolio', plural: 'Portfolio pieces', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' });
    for (const label of ['Client', 'Sold', 'Notes']) await change({ make: 'field', collection: 'portfolio', label, type: 'text', shared: true });
    const name = JSON.parse(await as('SELECT read_schema($1, $2)', SITE, me)).collections.find((c: any) => c.id === 'portfolio').nameField;
    for (const body of [{ [name]: 'The Long Table', client: 'Kit & co', notes: 'Ring first.' }, { [name]: 'Old bench', sold: 'yes' }]) await save((await as('SELECT create_once($1, $2, $3, $4)', SITE, me, randomUUID(), 'portfolio')).split(' ')[1]!, body);
    await publish(); const visit = async (path: string) => /<main>(.*)<\/main>/s.exec(await (await fetch(visitors.origin + path)).text())![1];
    assert.equal(await visit('/work'), '<ul><li><a href="/work/the-long-table">The Long Table</a></li></ul>'); assert.equal(await visit('/work/the-long-table'), '<h1>The Long Table</h1><p>Kit &amp; co</p>');
    assert.doesNotMatch((await on.admin.query('SELECT body::text FROM releases.contents')).rows.map(r => r.body).join(), /Ring first/, 'a release has nothing that no page asks for');
  } finally { await pool.end(); }
});
