import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { agentDrafts } from '../src/agents.ts';
import { setUp } from '../src/database.ts';
import { localState } from '../src/local.ts';
import { dataUrl, png } from './picture-kit.ts';
import { admin, as, asServer, body, database, exhibition, FIELDS, holding, one, pool, record, rows, save, waiting } from './structure-world.ts';

/** `own` owns it, `jo` may create exhibitions until a day in 2030, `kit` may use its one imported picture until then and read one exhibition, `lea` only opens that. */
const END = '2030-01-04 00:00:00+00', SVG = 'data:image/svg+xml,sea';
async function site(id: string) {
  await admin.query("INSERT INTO link_fields VALUES ($1, 'cover', 'asset')", [id]);
  await record(id);
  await admin.query("INSERT INTO site_owners VALUES ($1, 'own')", [id]);
  for (const person of ['own', 'jo']) await admin.query('SELECT let_create($1, $2)', [id, person]);
  await admin.query("UPDATE draft_creators SET expires_at = $2 WHERE site = $1 AND actor = 'jo'", [id, END]);
  await admin.query("INSERT INTO link_targets VALUES ($1, 'asset', 'sea', 'Sea', $2)", [id, SVG]);
  await admin.query("INSERT INTO link_grants SELECT $1, 'asset', 'sea', w, e FROM (VALUES ('own', NULL::timestamptz), ('kit', $2)) x(w, e)", [id, END]);
  await exhibition(id, 'tides', { own: FIELDS, jo: FIELDS });
  await admin.query("INSERT INTO draft_grants SELECT $1, 'tides', w, 'read', f FROM unnest($2::text[]) f, unnest('{kit,lea}'::text[]) w", [id, FIELDS]);
  return id;
}
const add = (id: string, who: string, operation: string, { name = 'Harbour', picture = dataUrl(png(4, 3)), width = 4, height = 3 } = {}) => asServer('SELECT add_picture($1, $2, $3, $4, $5, $6, $7)', id, who, operation, name, picture, width, height) as Promise<string>;
const added = async (...asked: Parameters<typeof add>) => { const said = await add(...asked); assert.match(said, /^new /); return said.slice(4); };
const list = async (id: string, who: string) => JSON.parse(await asServer('SELECT list_pictures($1, $2)', id, who)) as { mayAdd: boolean; pictures: any[] };
const read = async (id: string, who: string, picture: string) => JSON.parse(await asServer('SELECT read_picture($1, $2, $3)', id, who, picture) ?? 'null');
const correct = async (id: string, who: string, picture: string, base: number, words: unknown) => JSON.parse(await asServer('SELECT correct_picture($1, $2, $3, $4, $5::jsonb)', id, who, picture, base, JSON.stringify(words)));
const labels = async (id: string, who: string) => { const said = await as(who, id).choices('tides', 'cover'); return said.status === 'ok' ? said.choices.map(c => c.label) : said.status; };

test('an owner or whoever may make entries adds a picture, and everyone who uses the site’s pictures has it at once', async () => {
  const id = await site('added'), file = png(4, 3), harbour = await added(id, 'jo', 'one');
  assert.deepEqual(await rows("SELECT actor, expires_at::text FROM link_grants WHERE site = $1 AND id = $2 ORDER BY 1", id, harbour), [['jo', END], ['kit', END], ['own', null]], 'each with the same end, and nobody else');
  assert.deepEqual(await labels(id, 'kit'), ['Harbour', 'Sea']);
  assert.deepEqual(await read(id, 'kit', harbour), { id: harbour, label: 'Harbour', src: dataUrl(file) });
  const { mayAdd, pictures } = await list(id, 'kit'), [mine, sea] = pictures;
  assert.ok(!Number.isNaN(Date.parse(mine.at)));
  assert.deepEqual([mayAdd, { ...mine, at: '' }], [false, { id: harbour, label: 'Harbour', revision: 0, credit: '', alt: '', type: 'image/png', width: 4, height: 3, bytes: file.length, at: '', uses: [] }]);
  assert.deepEqual(sea, { id: 'sea', label: 'Sea', revision: 0, credit: '', alt: '', type: 'image/svg+xml', uses: [] }, 'nobody knows more of one that came with the project');
  assert.deepEqual(await rows("SELECT actor, operation, sha256 FROM pictures WHERE site = $1", id), [['jo', 'one', createHash('sha256').update(file).digest('hex')]]);
  assert.equal((await save(id, 'tides', 'jo', 'pick', { cover: { asset: harbour, alt: 'A harbour.' } })).status, 'saved');
  await added(id, 'own', 'one'); // The same ID from someone else is another request.
});

test('nobody else adds one, and what they try leaves nothing', async () => {
  const id = await site('refused');
  await admin.query("INSERT INTO delegations (site, sponsor, client, expires_at) VALUES ($1, 'own', 'Agent', '2030-01-01')", [id]);
  const agent = await one('SELECT actor FROM delegations WHERE site = $1', id) as string;
  await admin.query("INSERT INTO link_grants VALUES ($1, 'asset', 'sea', $2)", [id, agent]);
  await admin.query("INSERT INTO site_owners VALUES ($1, $2)", [id, agent]); // Not even with rows that name it.
  await admin.query("INSERT INTO draft_creators VALUES ($1, 'late', '{title}', '{title}', '2020-01-01')", [id]);
  for (const who of ['kit', 'lea', 'nobody', 'late', agent]) assert.equal(await add(id, who, 'no'), 'denied', who);
  assert.equal(await add('elsewhere', 'own', 'no'), 'denied', 'another site');
  for (const wrong of [{ name: '' }, { name: ' x' }, { name: 'a\nb' }, { name: 'x'.repeat(201) }, { picture: SVG }, { picture: 'data:image/gif;base64,R0lG' }, { picture: 'data:image/png;base64,' }, { width: 0 }, { width: 10_000, height: 5001 }, { picture: dataUrl(png(4, 3, { padding: 1_000_000 })) }])
    assert.equal(await add(id, 'own', 'wrong', wrong), 'invalid', JSON.stringify(wrong).slice(0, 60));
  assert.equal(await add(id, 'own', ''), 'invalid');
  assert.deepEqual(await rows('SELECT id FROM link_targets WHERE site = $1', id), [['sea']]);
  await added(id, 'own', 'yes');
  assert.deepEqual((await rows("SELECT actor FROM link_grants WHERE site = $1 AND id <> 'sea' ORDER BY 1", id)).flat(), ['jo', 'kit', 'own'], 'an agent and a right that ran out get nothing');
  assert.deepEqual(await labels(id, 'lea'), []);
});

test('one request makes one picture, however often and however close together it is sent', async () => {
  const id = await site('repeated'), both = await Promise.all([add(id, 'jo', 'one'), add(id, 'jo', 'one')]);
  const [first] = both.map(s => s.split(' ')[1]!);
  assert.deepEqual(both.sort(), [`again ${first}`, `new ${first}`]);
  assert.equal(await add(id, 'jo', 'one'), `again ${first}`);
  assert.deepEqual([await add(id, 'jo', 'one', { name: 'Other' }), await add(id, 'jo', 'one', { picture: dataUrl(png(4, 3, { grey: 7 })) })], ['mismatch', 'mismatch']);
  assert.equal((await correct(id, 'own', first!, 0, { label: 'Port', credit: '', alt: '' })).status, 'saved');
  assert.equal(await add(id, 'jo', 'one'), `again ${first}`, 'the name it was asked for with still counts');
  const other = await added(id, 'jo', 'two'); assert.notEqual(other, first, 'the same bytes on purpose are another picture');
  assert.equal(await one("SELECT count(*)::int FROM pictures WHERE site = $1", id), 2);
  // A repeat needs today's rights.
  await admin.query("DELETE FROM link_grants WHERE site = $1 AND actor = 'jo' AND id = $2", [id, first]);
  assert.equal(await add(id, 'jo', 'one'), 'denied');
  await admin.query("DELETE FROM draft_creators WHERE site = $1 AND actor = 'jo'", [id]);
  assert.equal(await add(id, 'jo', 'two'), 'denied');
});

test('the words can be corrected by whoever may add pictures, and everyone reads the new name', async () => {
  const id = await site('words'), words = { label: 'Low tide', credit: 'Iris Calloway', alt: 'Wet sand and two boats.' };
  assert.deepEqual(await correct(id, 'own', 'sea', 0, words), { status: 'saved', revision: 1 });
  assert.deepEqual(await correct(id, 'own', 'sea', 0, words), { status: 'saved', revision: 1 }, 'again adds nothing');
  assert.deepEqual(await correct(id, 'own', 'sea', 0, { ...words, label: 'High tide' }), { status: 'stale' });
  assert.deepEqual(await labels(id, 'kit'), ['Low tide']); assert.equal((await read(id, 'kit', 'sea')).label, 'Low tide');
  assert.deepEqual((await list(id, 'kit')).pictures[0], { id: 'sea', ...words, revision: 1, type: 'image/svg+xml', uses: [] });
  assert.deepEqual(await rows("SELECT label, src FROM link_targets WHERE site = $1", id), [['Sea', SVG]], 'the picture is as it was');
  // jo may add pictures and was never given this one. kit was, and may not add. One answer for that and for none.
  for (const [who, picture] of [['jo', 'sea'], ['kit', 'sea'], ['lea', 'sea'], ['own', 'nothing']] as const) assert.deepEqual(await correct(id, who, picture, 1, { ...words, label: 'Mine' }), { status: 'denied' }, who);
  for (const [wrong, issues] of [[{ label: ' ' }, { label: 'Give this a name.' }], [{ credit: 'x'.repeat(201) }, { credit: 'Use 200 characters or fewer.' }], [{ alt: 'a\nb' }, { alt: 'Use one line, with no space around it.' }], [{ alt: 7 }, { alt: 'This has to be text.' }]] as const)
    assert.deepEqual(await correct(id, 'own', 'sea', 1, { ...words, ...wrong }), { status: 'invalid', issues });
  for (const odd of [null, [], {}, { label: 'x' }, { ...words, src: 'x' }]) assert.deepEqual(await correct(id, 'own', 'sea', 1, odd), { status: 'invalid' });
  const both = await Promise.all(['One', 'Two'].map(label => correct(id, 'own', 'sea', 1, { ...words, label })));
  assert.deepEqual(both.map(r => r.status).sort(), ['saved', 'stale']);
  for (const change of ['UPDATE pictures SET width = 1', 'DELETE FROM picture_words', "UPDATE picture_words SET label = 'x'", 'TRUNCATE pictures']) await assert.rejects(admin.query(change), /only added to/);
});

test('the list says where each is used, as far as this person can read, and leaves no trace of anything else', async () => {
  const id = await site('used'), harbour = await added(id, 'own', 'one'), secret = await added(id, 'own', 'two', { name: 'Private view' });
  await admin.query("DELETE FROM link_grants WHERE site = $1 AND id = $2 AND actor <> 'own'", [id, secret]);
  await exhibition(id, 'banks', { own: FIELDS }); await exhibition(id, 'untitled', { own: FIELDS }); await exhibition(id, 'plan', { own: FIELDS });
  await admin.query("INSERT INTO draft_grants SELECT $1, 'untitled', 'kit', 'read', f FROM unnest('{cover}'::text[]) f UNION ALL SELECT $1, 'plan', 'kit', 'read', 'title'", [id]);
  for (const [name, title, asset] of [['tides', 'Tides', harbour], ['banks', 'Banks', harbour], ['untitled', 'Not told', harbour], ['plan', 'Plan', harbour]] as const)
    assert.equal((await save(id, name, 'own', 'fill', { title, cover: { asset, alt: 'x' } })).status, 'saved');
  const uses = async (who: string, picture: string) => (await list(id, who)).pictures.find(p => p.id === picture)?.uses.map((u: any) => [u.id, u.field, u.title]);
  assert.deepEqual(await uses('own', harbour), [['banks', 'cover', 'Banks'], ['untitled', 'cover', 'Not told'], ['plan', 'cover', 'Plan'], ['tides', 'cover', 'Tides']]);
  assert.deepEqual(await uses('kit', harbour), [['untitled', 'cover', ''], ['tides', 'cover', 'Tides']], 'not one they can’t open, nor one whose cover they can’t read, and a title they can’t read is empty');
  assert.deepEqual([await uses('own', secret), await uses('kit', secret), await read(id, 'kit', secret), await read(id, 'kit', 'nothing')], [[], undefined, null, null]);
  const seen = JSON.stringify(await list(id, 'kit'));
  // What is out of sight changes nothing in their answer.
  await save(id, 'banks', 'own', 'swap', { cover: { asset: secret, alt: 'x' } }); await added(id, 'own', 'three', { name: 'Another' }).then(p => admin.query("DELETE FROM link_grants WHERE site = $1 AND id = $2 AND actor = 'kit'", [id, p]));
  await correct(id, 'own', secret, 0, { label: 'Still private', credit: '', alt: '' });
  assert.equal(JSON.stringify(await list(id, 'kit')), seen);
  assert.deepEqual(await list(id, 'lea'), { mayAdd: false, pictures: [] }); assert.deepEqual(await list(id, 'nobody'), { mayAdd: false, pictures: [] });
  await save(id, 'tides', 'own', 'none', { cover: null }); assert.deepEqual(await uses('kit', harbour), [['untitled', 'cover', '']]);
});

test('a long list comes with the pictures it has room for and the one in the draft, and the rest by name', async () => {
  const id = await site('long'), large = dataUrl(png(4, 3, { padding: 900_000 })), ids: { [name: string]: string } = {};
  for (const name of ['Alder', 'Birch', 'Cedar']) ids[name] = await added(id, 'own', name, { name, picture: large });
  const drawn = async (who = 'own') => { const said = await as(who, id).choices('tides', 'cover'); return said.status === 'ok' ? said.choices.map(c => [c.label, !!c.src]) : said.status; };
  assert.deepEqual(await drawn(), [['Alder', true], ['Birch', false], ['Cedar', false], ['Sea', false]]);
  await save(id, 'tides', 'own', 'pick', { cover: { asset: ids.Cedar!, alt: 'x' } });
  assert.deepEqual(await drawn(), [['Alder', true], ['Birch', false], ['Cedar', true], ['Sea', false]]);
  assert.equal((await read(id, 'own', ids.Birch!)).src, large);
  // One they can't use takes no room in their list, which would tell of it.
  await admin.query("DELETE FROM link_grants WHERE site = $1 AND id = $2 AND actor = 'kit'", [id, ids.Alder]);
  assert.deepEqual(await drawn('kit'), [['Birch', true], ['Cedar', true], ['Sea', false]]);
});

test('a right that ends while a picture is being added leaves nothing, and an agent uses only what it was lent', async () => {
  const id = await site('ending');
  const ends = await holding(t => t.query("DELETE FROM draft_creators WHERE site = $1 AND actor = 'jo'", [id])), late = add(id, 'jo', 'late');
  await waiting(); await ends.end(); assert.equal(await late, 'denied');
  const harbour = await added(id, 'own', 'one');
  assert.equal(await one("SELECT count(*)::int FROM link_grants WHERE site = $1 AND actor = 'jo'", id), 0);
  const agent = await asServer('SELECT issue_agent($1, $2, $3, $4, $5::jsonb, $6::jsonb, 1, $7)', id, 'own', 'Agent', 'tides', '["title","cover"]', '{"cover":["sea"]}', createHash('sha256').update('x').digest('hex')) as string;
  const said = await agentDrafts(pool, agent, id).choices('tides', 'cover');
  assert.deepEqual(said, { status: 'ok', choices: [{ value: 'sea', label: 'Sea', src: SVG }] });
  assert.deepEqual([await read(id, agent, harbour), (await list(id, agent)).pictures.map(p => p.id)], [null, ['sea']]);
  assert.deepEqual(await correct(id, agent, 'sea', 0, { label: 'x', credit: '', alt: '' }), { status: 'denied' });
  assert.ok(await body(id, 'tides', 'own'));
});

test('someone with a job has every picture added later, and none once their access is taken away', async () => {
  const id = await site('jobs'), give = (who: string, ...jobs: string[]) => admin.query('SELECT give_jobs($1, $2, $3::text[], $4)', [id, who, jobs, 'own']), names = async (who: string) => (await list(id, who)).pictures.map(p => p.label);
  await give('ed', 'editor'); await give('rea', 'reviewer');
  await added(id, 'own', 'one');
  assert.deepEqual([await names('ed'), await names('rea'), await labels(id, 'ed')], [['Harbour', 'Sea'], ['Harbour', 'Sea'], ['Harbour', 'Sea']]);
  assert.deepEqual([(await list(id, 'ed')).mayAdd, (await list(id, 'rea')).mayAdd, await add(id, 'rea', 'no')], [true, false, 'denied'], 'whoever may make entries may add pictures too');
  const theirs = await added(id, 'ed', 'two', { name: 'Kiln' });
  assert.deepEqual([await names('own'), await names('rea')], [['Harbour', 'Kiln', 'Sea'], ['Harbour', 'Kiln', 'Sea']]);
  assert.deepEqual(await rows("SELECT actor, expires_at::text FROM link_grants WHERE site = $1 AND id = $2 ORDER BY 1", id, theirs), [['ed', null], ['jo', END], ['kit', END], ['own', null], ['rea', null]], 'those from before there were jobs go on as they were');
  // Taking it away waits for a picture being added, and takes that one too. One added after it doesn’t reach them.
  const making = await holding(t => t.query('SELECT add_picture($1, $2, $3, $4, $5, $6, $7)', [id, 'own', 'three', 'Rope', dataUrl(png(4, 3)), 4, 3])), leaving = give('ed');
  await waiting(); await making.end(); await leaving;
  await added(id, 'own', 'four', { name: 'Tar' });
  assert.deepEqual([await list(id, 'ed'), await read(id, 'ed', theirs), await add(id, 'ed', 'five'), await correct(id, 'ed', theirs, 0, { label: 'x', credit: '', alt: '' })], [{ mayAdd: false, pictures: [] }, null, 'denied', { status: 'denied' }]);
  assert.equal(await one("SELECT count(*)::int FROM link_grants WHERE site = $1 AND actor = 'ed'", id), 0);
  assert.deepEqual(await names('rea'), ['Harbour', 'Kiln', 'Rope', 'Sea', 'Tar']);
  // And back again they have all of it.
  await give('ed', 'reviewer'); assert.equal((await names('ed')).length, 5);
});

test('a database from before pictures could be added goes on unchanged after the next start', async () => {
  const id = await site('before');
  await save(id, 'tides', 'own', 'pick', { title: 'Tides', cover: { asset: 'sea', alt: 'x' } });
  const state = await localState(new URL('../../../.wiblet-local/test/', import.meta.url).pathname);
  const kept = () => rows("SELECT e.*::text, g.*::text, t.*::text FROM edits e JOIN site_drafts m USING (draft) LEFT JOIN draft_grants g USING (site, name) LEFT JOIN link_targets t USING (site) WHERE m.site = $1 ORDER BY 1, 2, 3", id), before = await kept();
  // What such a database lacks. The readers made since then go with the tables they read.
  await admin.query('DROP FUNCTION list_pictures, read_picture, correct_picture, add_picture, target_label, lent_agents CASCADE; DROP TABLE pictures, picture_words');
  await setUp(database, state.secret); await setUp(database, state.secret);
  assert.deepEqual(await kept(), before);
  assert.deepEqual((await list(id, 'own')).pictures, [{ id: 'sea', label: 'Sea', revision: 0, credit: '', alt: '', type: 'image/svg+xml', uses: [{ id: 'tides', collection: 'exhibition', field: 'cover', title: 'Tides' }] }]);
  assert.deepEqual(await labels(id, 'kit'), ['Sea']); await added(id, 'own', 'first');
});
