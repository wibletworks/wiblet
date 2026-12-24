import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admin, as, body, change, exhibition, FIELDS, one, pool, PROJECT, record, rows, save } from './structure-world.ts';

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

test('the project’s collection never takes the ID of one of its fields', async () => {
  const project = { ...PROJECT, label: 'Room', fields: [...PROJECT.fields, { id: 'room', label: 'Room', type: 'text' }] };
  await record('clash', project); await record('clash', project);
  const [[id]] = await rows("SELECT id FROM collections WHERE site = 'clash'") as [[string]];
  assert.match(id, /^room-[0-9a-f]{5}$/);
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

test('a newer version of the project adds and retires fields, and leaves every edit and everyone else’s work alone', async () => {
  await admin.query("INSERT INTO link_fields VALUES ('newer', 'cover', 'asset')"); await record('newer'); await exhibition('newer', 'tides', { jo: FIELDS, kit: ['title'], sam: ['opens'] });
  await admin.query("INSERT INTO site_owners VALUES ('newer', 'jo'); SELECT let_create('newer', 'jo'), let_create('newer', 'kit')");
  await admin.query("UPDATE draft_grants SET expires_at = '2100-01-01' WHERE site = 'newer' AND actor = 'kit'");
  assert.equal((await change('newer', 'jo', 'credit', { make: 'field', collection: 'exhibition', base: 1, label: 'Credit', type: 'text', shared: false })).status, 'saved');
  await save('newer', 'tides', 'jo', 'words', { title: 'Tides', opens: '2027-03-06', summary: 'Words', credit: 'Studio North' });
  const update = (project: object, links: object = { cover: 'asset' }) => one('SELECT update_project($1, $2::jsonb, $3::jsonb)', 'newer', JSON.stringify(project), JSON.stringify(links));
  const edits = () => rows("SELECT e.revision, e.body::text FROM edits e JOIN site_drafts m USING (draft) WHERE m.site = 'newer' ORDER BY 1"), before = await edits();
  const newest = async () => (await one("SELECT definition FROM newest('newer', 'exhibition')")) as any;

  const [title, opens, cover, summary] = PROJECT.fields, room = { id: 'room', label: 'Room', type: 'text' };
  const next = { ...PROJECT, label: 'Show', fields: [title, room, { ...summary, type: 'text', label: 'Words' }, cover] };
  assert.equal(await update(next), '3'); assert.equal(await update(next), '3', 'the same again adds nothing');
  const now = await newest();
  assert.deepEqual([now.label, now.plural, now.fields.map((f: any) => f.id), now.retired.map((f: any) => f.id)], ['Show', 'Shows', ['title', 'room', 'summary', 'cover', 'credit'], ['opens']]);
  assert.deepEqual(await edits(), before);
  assert.deepEqual((await body('newer', 'tides', 'jo')).body, { title: 'Tides', room: null, opens: '2027-03-06', cover: null, summary: 'Words', credit: 'Studio North' });
  // Whoever had the title gets the new field, with the same end. Nobody else does.
  assert.deepEqual(await rows("SELECT actor, action, expires_at IS NOT NULL FROM draft_grants WHERE site = 'newer' AND field = 'room' ORDER BY 1, 2"), [['jo', 'read', false], ['jo', 'save', false], ['kit', 'read', true], ['kit', 'save', true]]);
  assert.deepEqual(await rows("SELECT actor, 'room' = ANY (granted) FROM draft_creators WHERE site = 'newer' ORDER BY 1"), [['jo', true], ['kit', true]]);
  // Sam could read only the field that went. A collection with nothing in it would be no use.
  assert.deepEqual((await one("SELECT read_schema('newer', 'sam')") as any).collections, []);
  assert.ok(!(await one("SELECT read_schema('newer', 'jo')") as any).collections[0].fields.some((f: any) => f.id === 'opens'));
  // The next change by an owner starts from it, and what is retired stays so.
  assert.equal((await change('newer', 'jo', 'name', { make: 'label', collection: 'exhibition', base: 3, field: 'credit', label: 'Thanks' })).revision, 4);
  assert.deepEqual((await newest()).retired.map((f: any) => f.id), ['opens']);
  assert.equal(await update({ ...PROJECT, fields: [title, opens, cover, summary] }), '5');
  assert.deepEqual([(await newest()).fields.map((f: any) => f.id), (await newest()).retired.map((f: any) => f.id)], [['title', 'opens', 'cover', 'summary', 'credit'], ['room']]);
  assert.deepEqual(await edits(), before);

  for (const [wrong, links, says] of [
    [{ ...PROJECT, fields: [title, { ...opens, type: 'text' }] }, {}, /opens cannot become another/], [{ ...PROJECT, fields: [title, { ...cover, type: 'choice' }] }, { cover: 'artists' }, /cover cannot become another/],
    [{ ...PROJECT, fields: [title, { id: 'credit', label: 'Credit', type: 'text' }] }, {}, /credit cannot become another/], [{ ...PROJECT, titleField: 'summary' }, { cover: 'asset' }, /names an entry cannot change/],
  ] as [object, object, RegExp][]) await assert.rejects(update(wrong, links), says);
  assert.equal(await one("SELECT max(revision) FROM schema_revisions WHERE site = 'newer'"), '5');
  await assert.rejects(pool.query("SELECT update_project('newer', '{}', '{}')"), { code: '42501' });

  // What an earlier version was ready for keeps its ID, because a release made with that version can come back.
  await update({ ...PROJECT, ready: [{ id: 'patron', label: 'Patron', type: 'text', sample: 'Someone' }] }); await update(PROJECT);
  const added = await change('newer', 'jo', 'patron', { make: 'field', collection: 'exhibition', base: 7, label: 'Patron', type: 'date', shared: false });
  assert.match(added.field ?? '', /^patron-[0-9a-f]{5}$/, JSON.stringify(added));
});

test('an agent can’t write in a field the project no longer has, and can again when it is back', async () => {
  await admin.query("INSERT INTO link_fields VALUES ('lent', 'cover', 'asset')"); await record('lent'); await exhibition('lent', 'tides', { jo: FIELDS });
  const agent = await one("INSERT INTO delegations (site, sponsor, client, expires_at) VALUES ('lent', 'jo', 'Helper', now() + interval '1 hour') RETURNING actor") as string;
  await admin.query("INSERT INTO draft_grants SELECT 'lent', 'tides', $1, a, f FROM unnest('{read,save}'::text[]) a, unnest('{opens,title}'::text[]) f", [agent]);
  const set = async (field: string, value: string) => (await as(agent, 'lent').setField({ draftId: 'tides', operationId: `${field} ${value}`, baseRevision: Number(await one("SELECT coalesce(max(e.revision), 0) FROM edits e JOIN site_drafts m USING (draft) WHERE m.site = 'lent'")), field, value })).status;
  const update = (fields: object[]) => admin.query('SELECT update_project($1, $2::jsonb, $3::jsonb)', ['lent', JSON.stringify({ ...PROJECT, fields }), '{"cover": "asset"}']);
  assert.equal(await set('opens', '2027-03-06'), 'saved');
  await update(PROJECT.fields.filter(f => f.id !== 'opens'));
  assert.deepEqual([await set('opens', '2027-03-07'), await set('title', 'Tides')], ['denied', 'saved']);
  assert.deepEqual((await body('lent', 'tides', agent)).body, { title: 'Tides' });
  assert.equal((await save('lent', 'tides', 'jo', 'typed', { opens: '2027-03-08' })).status, 'saved', 'what a person had typed is still stored');
  await update(PROJECT.fields);
  assert.equal(await set('opens', '2027-03-09'), 'saved');
});

test('the server’s login can read the structure and never write it', async () => {
  for (const table of ['collections', 'collection_fields', 'schema_revisions', 'entry_collections', 'edit_schemas', 'entry_links']) {
    await pool.query(`SELECT FROM ${table}`);
    for (const change of [`DELETE FROM ${table}`, `INSERT INTO ${table} DEFAULT VALUES`]) await assert.rejects(pool.query(change), { code: '42501' }, change);
    await assert.rejects(admin.query(`DELETE FROM ${table}`), /only added to/);
  }
  await assert.rejects(pool.query("SELECT record_project('grown', '{}')"), { code: '42501' });
});
