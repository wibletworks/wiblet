import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { draftGateway, type Json } from '../../../internal/persistence/gateway.ts';
import { adminPool, draftsHost, draftsPool, setUp } from '../src/database.ts';
import { compose, localState, startDatabase } from '../src/local.ts';

// A site's structure in the real database, asked with the server's limited login. The people here are only names.
const state = await localState(fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url)));
const database = { ...state.database, database: `structure_${Date.now()}` };
let admin: Pool, pool: Pool;
before(async () => {
  startDatabase(state);
  const root = adminPool(state.database);
  await root.query(`CREATE DATABASE ${database.database}`); await root.end();
  await setUp(database, state.secret);
  admin = adminPool(database); pool = draftsPool(database);
});
after(async () => { await pool?.end(); await admin?.end(); compose(state, 'stop', 'db'); });

const PROJECT = { label: 'Exhibition', titleField: 'title', fields: [
  { id: 'title', label: 'Title', type: 'text', display: 'title' }, { id: 'opens', label: 'Opens', type: 'date' },
  { id: 'cover', label: 'Cover image', type: 'image', options: [] }, { id: 'summary', label: 'Description', type: 'long-text' }] };
const FIELDS = PROJECT.fields.map(f => f.id);
const rows = async (sql: string, ...values: unknown[]) => (await admin.query({ text: sql, values, rowMode: 'array' })).rows as unknown[][];
const one = async (sql: string, ...values: unknown[]) => (await rows(sql, ...values))[0]?.[0];
const as = (who: string, site: string) => draftGateway(draftsHost(pool, async () => {}), who, site);
const record = (site: string, project: object = PROJECT) => admin.query('SELECT record_project($1, $2::jsonb)', [site, JSON.stringify(project)]);
async function exhibition(site: string, name: string, who: { [person: string]: string[] }) {
  await admin.query('SELECT create_draft($1, $2, $3::text[])', [site, name, FIELDS]);
  for (const [person, fields] of Object.entries(who)) await admin.query("INSERT INTO draft_grants SELECT $1, $2, $3, a, f FROM unnest('{read,save}'::text[]) a, unnest($4::text[]) f", [site, name, person, fields]);
}
const body = async (site: string, name: string, who: string) => { const said = await as(who, site).read(name); assert.equal(said.status, 'ok'); return (said as Extract<typeof said, { status: 'ok' }>).draft; };
const save = async (site: string, name: string, who: string, operationId: string, change: { [field: string]: Json }) => {
  const now = await body(site, name, who);
  return as(who, site).save({ draftId: name, operationId, baseRevision: now.revision, body: { ...now.body, ...change } });
};

test('a site from before gets its project’s collection once, with every draft it has and nothing else changed', async () => {
  await admin.query("INSERT INTO link_fields VALUES ('old', 'cover', 'asset')");
  await exhibition('old', 'tides', { jo: FIELDS }); await exhibition('old', 'banks', { jo: ['title'] });
  await exhibition('beside', 'tides', { jo: FIELDS });
  assert.equal((await save('old', 'tides', 'jo', 'first', { title: 'Tides' })).status, 'saved');
  const held = () => rows("SELECT m.name, e.revision, e.actor, e.operation, e.body::text FROM edits e JOIN site_drafts m USING (draft) WHERE m.site = 'old' ORDER BY 1, 2");
  const rights = () => rows("SELECT g::text FROM draft_grants g WHERE site = 'old' ORDER BY 1");
  const [edits, grants] = [await held(), await rights()];

  await Promise.all([record('old'), record('old')]); // Two servers starting at once.
  await record('old', { ...PROJECT, label: 'Something else' }); // Only the first is ever written down.
  assert.deepEqual(await rows("SELECT id, owner, name_field, seen_by, kept_by FROM collections WHERE site = 'old'"), [['exhibition', 'project', 'title', null, null]]);
  assert.deepEqual(await rows("SELECT id, type, target, owner, shared FROM collection_fields WHERE site = 'old' ORDER BY id"),
    [['cover', 'image', 'asset', 'project', true], ['opens', 'date', null, 'project', true], ['summary', 'long-text', null, 'project', true], ['title', 'text', null, 'project', true]]);
  const [[revision, actor, definition]] = await rows("SELECT revision, actor, definition FROM schema_revisions WHERE site = 'old'") as [[string, null, any]];
  assert.deepEqual([revision, actor, definition.label, definition.plural, definition.fields.map((f: any) => f.id), 'options' in definition.fields[2]], ['1', null, 'Exhibition', 'Exhibitions', FIELDS, false]);
  assert.deepEqual(await rows("SELECT name, collection FROM entry_collections WHERE site = 'old' ORDER BY 1"), [['banks', 'exhibition'], ['tides', 'exhibition']]);
  assert.deepEqual([await held(), await rights()], [edits, grants]);
  assert.equal(await one("SELECT count(*)::int FROM entry_collections WHERE site = 'beside'"), 0);

  // What the first edit was checked against isn't known. A later one says.
  await exhibition('old', 'later', { jo: FIELDS });
  assert.equal(await one("SELECT collection FROM entry_collections WHERE site = 'old' AND name = 'later'"), 'exhibition');
  assert.deepEqual(await save('old', 'tides', 'jo', 'second', { summary: 'Words' }), { status: 'saved', revision: 2 });
  assert.deepEqual(await rows("SELECT s.revision, s.schema FROM edit_schemas s JOIN site_drafts m USING (draft) WHERE m.site = 'old'"), [['2', '1']]);
  assert.deepEqual(await as('jo', 'old').save({ draftId: 'tides', operationId: 'first', baseRevision: 0, body: { title: 'Tides', opens: null, cover: null, summary: null } }), { status: 'saved', revision: 1 });
});

test('a field added later is empty in older entries, for whoever reads, saves or repeats', async () => {
  await record('grown'); // No draft yet.
  await exhibition('grown', 'tides', { jo: FIELDS, kit: ['title'] });
  assert.deepEqual(await save('grown', 'tides', 'jo', 'words', { title: 'Tides', summary: 'Words' }), { status: 'saved', revision: 1 });
  const before = await body('grown', 'tides', 'kit'), lost = { draftId: 'tides', operationId: 'lost', baseRevision: 1, field: 'title', value: 'Low water' };
  assert.deepEqual(await as('kit', 'grown').setField(lost), { status: 'saved', revision: 2 });
  const old = await one("SELECT string_agg(e.body::text, ' ' ORDER BY revision) FROM edits e JOIN site_drafts m USING (draft) WHERE site = 'grown'");

  await admin.query("INSERT INTO collection_fields VALUES ('grown', 'credit', 'exhibition', 'site', 'text', NULL, true)");
  await admin.query("INSERT INTO draft_grants VALUES ('grown', 'tides', 'jo', 'read', 'credit'), ('grown', 'tides', 'kit', 'read', 'credit'), ('grown', 'tides', 'kit', 'save', 'credit')");
  assert.deepEqual((await body('grown', 'tides', 'jo')).body, { title: 'Low water', opens: null, cover: null, summary: 'Words', credit: null });
  assert.deepEqual((await body('grown', 'tides', 'jo')).readOnly, ['credit']);
  // Sending back the empty field they can only read is no change to it.
  assert.deepEqual(await save('grown', 'tides', 'jo', 'more', { summary: 'More words' }), { status: 'saved', revision: 3 });
  assert.deepEqual(await save('grown', 'tides', 'jo', 'no', { credit: 'Mine' }), { status: 'denied' });
  // A page from before leaves it out, so it has to look again.
  assert.deepEqual(await as('kit', 'grown').save({ draftId: 'tides', operationId: 'late', baseRevision: 3, body: { ...before.body, title: 'Late' } }), { status: 'stale' });
  assert.deepEqual(await as('kit', 'grown').setField(lost), { status: 'saved', revision: 2 }, 'the same request again, after the field was added');
  assert.deepEqual(await save('grown', 'tides', 'kit', 'credit', { credit: 'Studio North' }), { status: 'saved', revision: 4 });
  assert.equal(await one("SELECT string_agg(e.body::text, ' ' ORDER BY revision) FROM edits e JOIN site_drafts m USING (draft) WHERE site = 'grown' AND revision < 3"), old);
  assert.equal(await one("SELECT count(*)::int FROM edits e JOIN site_drafts m USING (draft) WHERE site = 'grown'"), 4);
});

test('a value of the wrong kind is refused by its field, and nothing is stored', async () => {
  await record('kinds'); await exhibition('kinds', 'tides', { jo: FIELDS });
  await exhibition('unknown', 'tides', { jo: FIELDS }); // A site with no collection yet.
  const issue = (field: string, says: string) => ({ status: 'invalid', issues: { [field]: says } }), text = 'This has to be text.', date = 'This has to be a real date, such as 2027-03-06.';
  for (const wrong of [42, true, ['Tides'], { text: 'Tides' }]) for (const field of ['title', 'summary']) assert.deepEqual(await save('kinds', 'tides', 'jo', 'wrong', { [field]: wrong }), issue(field, text));
  for (const wrong of ['today', '2027-02-30', '6 March 2027', '2027-03-06T10:00', '0000-01-01', 'infinity', 20270306]) assert.deepEqual(await save('kinds', 'tides', 'jo', 'wrong', { opens: wrong }), issue('opens', date), String(wrong));
  assert.deepEqual(await as('jo', 'kinds').setField({ draftId: 'tides', operationId: 'wrong', baseRevision: 0, field: 'title', value: 7 }), issue('title', text));
  assert.equal(await one("SELECT count(*)::int FROM edits e JOIN site_drafts m USING (draft) WHERE site = 'kinds'"), 0);
  let revision = 0;
  for (const right of [{ title: 'Tides', opens: '2028-02-29' }, { title: '', opens: '' }, { title: null, opens: null }]) assert.deepEqual(await save('kinds', 'tides', 'jo', `right-${revision}`, right), { status: 'saved', revision: ++revision });

  // What was stored before anyone checked stays, and its request can still be repeated.
  assert.equal((await save('unknown', 'tides', 'jo', 'early', { title: 42 })).status, 'saved');
  await record('unknown');
  assert.deepEqual(await as('jo', 'unknown').save({ draftId: 'tides', operationId: 'early', baseRevision: 0, body: { title: 42, opens: null, cover: null, summary: null } }), { status: 'saved', revision: 1 });
  assert.deepEqual(await save('unknown', 'tides', 'jo', 'beside', { summary: 'Words' }), { status: 'saved', revision: 2 });
  assert.deepEqual(await save('unknown', 'tides', 'jo', 'again', { title: 43 }), issue('title', text));
});

test('the server’s login can read the structure and never write it', async () => {
  for (const table of ['collections', 'collection_fields', 'schema_revisions', 'entry_collections', 'edit_schemas', 'entry_links']) {
    await pool.query(`SELECT FROM ${table}`);
    for (const change of [`DELETE FROM ${table}`, `INSERT INTO ${table} DEFAULT VALUES`]) await assert.rejects(pool.query(change), { code: '42501' }, change);
    await assert.rejects(admin.query(`DELETE FROM ${table}`), /only added to/);
  }
  await assert.rejects(pool.query("SELECT record_project('grown', '{}')"), { code: '42501' });
});
