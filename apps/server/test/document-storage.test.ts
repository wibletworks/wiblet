import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setUp } from '../src/database.ts';
import { localState } from '../src/local.ts';
import { admin, as, asServer, body, database, exhibition, FIELDS, holding, one, record, rows, save, waiting } from './structure-world.ts';

/** `own` owns it, `jo` and `al` may create exhibitions, `kit` reads one of them, `lea` only its title. The field `cover` is for a document here. */
async function site(id: string) {
  await admin.query("INSERT INTO link_fields VALUES ($1, 'cover', '_file')", [id]);
  await record(id);
  await admin.query("INSERT INTO site_owners VALUES ($1, 'own')", [id]);
  for (const person of ['own', 'jo', 'al']) await admin.query('SELECT let_create($1, $2)', [id, person]);
  await exhibition(id, 'tides', { own: FIELDS, jo: FIELDS });
  await admin.query("INSERT INTO draft_grants SELECT $1, 'tides', 'kit', 'read', f FROM unnest($2::text[]) f UNION ALL SELECT $1, 'tides', 'lea', 'read', 'title'", [id, FIELDS]);
  return id;
}
const hash = (text: string) => createHash('sha256').update(text).digest('hex'), ALL = 2_000_000_000;
const add = (id: string, who: string, operation: string, { name = 'Price list', type = 'pdf', bytes = 100, file = hash(id), most = ALL } = {}) => asServer('SELECT add_document($1, $2, $3, $4, $5, $6, $7, $8)', id, who, operation, name, type, bytes, file, most) as Promise<string>;
const added = async (...asked: Parameters<typeof add>) => { const said = await add(...asked); assert.match(said, /^new /); return said.slice(4); };
const list = async (id: string, who: string) => JSON.parse(await asServer('SELECT list_documents($1, $2)', id, who)) as { mayAdd: boolean; documents: any[] };
const remove = async (id: string, who: string, document: string) => JSON.parse(await asServer('SELECT remove_document($1, $2, $3)', id, who, document));
const rename = async (id: string, who: string, document: string, base: number, name: string) => JSON.parse(await asServer('SELECT name_document($1, $2, $3, $4, $5)', id, who, document, base, name));
const find = async (id: string, who: string, document: string) => JSON.parse(await asServer('SELECT find_document($1, $2, $3)', id, document, who) ?? 'null');
const kept = (...hashes: string[]) => asServer('SELECT array_to_json(kept_files($1))', `{${hashes.join()}}`).then(t => JSON.parse(t as string));
const use = (id: string, who: string, name: string, document: string | null, words?: string) => save(id, name, who, `${name}-${document}-${words}`, { cover: document && { file: document, ...(words ? { words } : {}) } });

test('whoever may add pictures adds a document, and everyone who uses the site has it at once', async () => {
  const id = await site('doc-added'), price = await added(id, 'jo', 'one');
  const { mayAdd, documents: [mine, ...more] } = await list(id, 'al');
  assert.ok(!Number.isNaN(Date.parse(mine.at)));
  assert.deepEqual([mayAdd, more, { ...mine, at: '' }], [true, [], { id: price, label: 'Price list', revision: 0, type: 'pdf', bytes: 100, at: '', mayRemove: false, uses: [] }]);
  assert.deepEqual((await list(id, 'jo')).documents.map(d => [d.mayRemove, d.used]), [[true, false]]); assert.deepEqual(await find(id, 'jo', price), { label: 'Price list', type: 'pdf', bytes: 100, sha256: hash(id) });
  assert.equal((await use(id, 'jo', 'tides', price, 'What it costs')).status, 'saved');
  assert.deepEqual((await body(id, 'tides', 'jo')).body.cover, { file: price, words: 'What it costs' });
  for (const wrong of [price, { asset: price }, { file: price, words: 7 }, { file: price, alt: 'x' }, [price]]) assert.equal((await save(id, 'tides', 'jo', JSON.stringify(wrong), { cover: wrong })).status, 'invalid', JSON.stringify(wrong));
  assert.equal((await use(id, 'jo', 'tides', 'nothing')).status, 'invalid');
  for (const who of ['kit', 'lea', 'nobody']) assert.equal(await add(id, who, 'no'), 'denied', who);
  assert.equal(await add('elsewhere', 'own', 'no'), 'denied'); assert.equal(await find(id, 'nobody', price), null); assert.deepEqual(await list(id, 'nobody'), { mayAdd: false, documents: [] });
  for (const wrong of [{ name: '' }, { name: 'a\nb' }, { type: 'PDF' }, { type: 'x/y' }, { bytes: 0 }, { file: '../etc' }]) assert.equal(await add(id, 'own', 'wrong', wrong), 'invalid', JSON.stringify(wrong));
  await assert.rejects(admin.query('DELETE FROM documents'), /only added to/);
});

test('one request makes one document, and the name can be corrected', async () => {
  const id = await site('doc-again'), both = await Promise.all([add(id, 'jo', 'one'), add(id, 'jo', 'one')]), [price] = both.map(s => s.split(' ')[1]!);
  assert.deepEqual(both.sort(), [`again ${price}`, `new ${price}`]);
  assert.deepEqual([await add(id, 'jo', 'one', { name: 'Other' }), await add(id, 'jo', 'one', { file: hash('other') })], ['mismatch', 'mismatch']);
  assert.deepEqual(await rename(id, 'al', price!, 0, 'Prices'), { status: 'saved', revision: 1 }); assert.deepEqual(await rename(id, 'al', price!, 0, 'Prices'), { status: 'saved', revision: 1 });
  assert.deepEqual([await rename(id, 'al', price!, 0, 'Late'), await rename(id, 'kit', price!, 1, 'x'), await rename(id, 'al', price!, 1, ' ')], [{ status: 'stale' }, { status: 'denied' }, { status: 'invalid', issues: { label: 'Give this a name.' } }]);
  assert.equal((await list(id, 'jo')).documents[0].label, 'Prices'); assert.equal((await find(id, 'jo', price!)).label, 'Prices');
  const said = await as('jo', id).choices('tides', 'cover'); assert.deepEqual(said, { status: 'ok', choices: [{ value: price, label: 'Prices', about: 'PDF, 1 kB' }] });
});

test('all documents together have a limit, and the same file twice counts once', async () => {
  const id = await site('doc-full'), before = Number(await one('SELECT document_bytes()')), most = before + 250;
  const first = await added(id, 'jo', 'one', { most }); await added(id, 'jo', 'two', { most, file: hash('second') });
  assert.equal(await add(id, 'jo', 'three', { most, file: hash('third') }), 'full');
  await added(id, 'jo', 'same', { most, name: 'Again' });
  assert.deepEqual((await Promise.all(['a', 'b'].map(n => add(id, 'jo', n, { most, bytes: 40, file: hash(`last ${n}`) })))).map(s => s.split(' ')[0]).sort(), ['full', 'new'], 'two at once can’t both have the last room');
  assert.equal(Number(await one('SELECT document_bytes()')), before + 240);
  assert.equal((await remove(id, 'jo', first)).status, 'removed'); assert.equal(Number(await one('SELECT document_bytes()')), before + 240, 'the other one has the same file');
});

test('only what nothing uses can be taken out, and by whom', async () => {
  const id = await site('doc-remove'), price = await added(id, 'jo', 'one');
  await use(id, 'jo', 'tides', price);
  const where = { id: 'tides', collection: 'exhibition', field: 'cover', title: (await body(id, 'tides', 'own')).body.title || 'No name yet' };
  const [said] = (await list(id, 'jo')).documents; assert.deepEqual([said.used, said.uses], [true, [where]]);
  assert.deepEqual(await remove(id, 'own', price), { status: 'used', uses: [where], more: false });
  assert.deepEqual([await remove(id, 'al', price), await remove(id, 'kit', price), await remove(id, 'own', 'nothing')], Array(3).fill({ status: 'denied' }), 'not a colleague, who neither owns the site nor added it');
  // Somewhere that this person can't see. They hear only that there is more.
  await exhibition(id, 'secret', { own: FIELDS }); await use(id, 'own', 'secret', price); await use(id, 'jo', 'tides', null);
  assert.deepEqual(await remove(id, 'jo', price), { status: 'used', uses: [], more: true });
  assert.deepEqual((await list(id, 'jo')).documents.map(d => [d.used, d.uses]), [[true, []]]); assert.equal((await list(id, 'al')).documents[0].used, undefined);
  await use(id, 'own', 'secret', null);
  assert.deepEqual(await remove(id, 'jo', price), { status: 'removed' }); assert.deepEqual(await remove(id, 'jo', price), { status: 'removed' }, 'asked again');
  assert.deepEqual([(await list(id, 'own')).documents, await find(id, 'own', price), (await use(id, 'own', 'tides', price, 'back')).status], [[], null, 'invalid']);
  assert.equal(await add(id, 'jo', 'one'), 'denied', 'the same request doesn’t bring it back');
  // Nor does anyone who comes later get it.
  await admin.query("SELECT give_jobs($1, 'new', '{editor}', 'own')", [id]); assert.deepEqual((await list(id, 'new')).documents, []);
});

test('an agent can’t add or take out a document', async () => {
  const id = await site('doc-agent'), price = await added(id, 'own', 'one');
  const agent = await asServer('SELECT issue_agent($1, $2, $3, $4, $5::jsonb, $6::jsonb, 1, $7)', id, 'own', 'Agent', 'tides', '["title","cover"]', JSON.stringify({ cover: [price] }), hash('agent')) as string;
  assert.deepEqual([await add(id, agent, 'x'), await remove(id, agent, price), await rename(id, agent, price, 0, 'x')], ['denied', { status: 'denied' }, { status: 'denied' }]);
  assert.deepEqual((await list(id, agent)).documents.map(d => [d.id, d.mayRemove]), [[price, false]]);
});

test('using a document and taking it out at the same moment ends in one of the two', async () => {
  const id = await site('doc-race'), price = await added(id, 'own', 'one');
  const uses = await holding(t => t.query("SELECT hold_link($1, '_file', $2, 'jo')", [id, price])), late = remove(id, 'own', price); // A save holds this until it is done.
  await waiting(); await uses.end(); assert.equal((await late).status, 'removed');
  const next = await added(id, 'own', 'two', { file: hash('race') });
  const goes = await holding(t => t.query("SELECT remove_document($1, 'own', $2)", [id, next])), saving = use(id, 'jo', 'tides', next);
  await waiting(); await goes.end(); assert.equal((await saving).status, 'invalid');
  for (let i = 0; i < 15; i++) {
    const one = await added(id, 'own', `r${i}`, { file: hash(`race ${i}`) }), [used, gone] = await Promise.all([use(id, 'jo', 'tides', one), remove(id, 'own', one)]);
    assert.ok((used.status === 'saved') !== (gone.status === 'removed'), `${used.status} and ${gone.status}`);
  }
});

test('a file stays while a library or a release has it, and a day longer', async () => {
  const id = await site('doc-kept'), price = await added(id, 'own', 'one', { file: hash('kept') });
  assert.deepEqual(await kept(hash('kept'), hash('unknown')), [hash('kept')]);
  await remove(id, 'own', price); assert.deepEqual(await kept(hash('kept')), [hash('kept')]);
  const ago = async (days: number) => { await admin.query('ALTER TABLE document_ends DISABLE TRIGGER keep_pictures'); await admin.query(`UPDATE document_ends SET at = clock_timestamp() - interval '${days} days' WHERE site = $1`, [id]); await admin.query('ALTER TABLE document_ends ENABLE TRIGGER keep_pictures'); };
  await ago(2); assert.deepEqual(await kept(hash('kept')), []);
  await added(id, 'own', 'two', { file: hash('kept') }); assert.deepEqual(await kept(hash('kept')), [hash('kept')], 'someone added it again');
});

test('a database from before there were documents goes on unchanged after the next start', async () => {
  const id = await site('doc-setup'), state = await localState(new URL('../../../.wiblet-local/test/', import.meta.url).pathname), price = await added(id, 'own', 'one'), before = await list(id, 'own');
  await setUp(database, state.secret); assert.deepEqual(await list(id, 'own'), before, 'nor does a second start change any'); assert.ok(price);
  const kept = () => rows('SELECT e.*::text, g.*::text FROM edits e JOIN site_drafts m USING (draft) LEFT JOIN draft_grants g USING (site, name) WHERE m.site = $1 ORDER BY 1, 2', id), was = await kept();
  await admin.query('DROP FUNCTION list_documents, add_document, remove_document, name_document, find_document, document_uses, document_places, may_remove_document, document_bytes, kept_files CASCADE; DROP TABLE document_ends, document_names, documents');
  await setUp(database, state.secret);
  assert.deepEqual(await kept(), was); assert.deepEqual((await list(id, 'own')).documents, []);
  await added(id, 'own', 'later');
});
