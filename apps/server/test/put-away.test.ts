import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admin, ARTIST, artist, as, asServer, body, change, exhibition, FIELDS, one, PROJECT, record, rows, save } from './structure-world.ts';

// Putting away what an owner added: out of sight, with everything in it kept, and back again. What a release does with it is in release-put-away.test.ts.

/** A site that `own` owns and where `jo` creates exhibitions, with one that both can open. */
async function site(id: string) {
  await record(id, PROJECT);
  await admin.query("INSERT INTO site_owners VALUES ($1, 'own')", [id]);
  for (const person of ['own', 'jo']) await admin.query('SELECT let_create($1, $2)', [id, person]);
  await exhibition(id, 'tides', { own: FIELDS, jo: FIELDS });
  return id;
}
const FIELD = { make: 'field', collection: 'exhibition', type: 'text', shared: true };
const schema = async (id: string, who: string) => JSON.parse(await asServer('SELECT read_schema($1, $2)', id, who));
const kind = async (id: string, who: string, what = 'exhibition') => (await schema(id, who)).collections.find((c: { id: string }) => c.id === what);
const labels = async (id: string, who: string, what?: string) => (await kind(id, who, what)).fields.map((f: { label: string }) => f.label);
const revision = async (id: string, what = 'exhibition') => Number(await one('SELECT revision FROM newest($1, $2)', id, what));
let n = 0;
type Asked = { make?: string; collection?: string; field?: string | undefined; [part: string]: unknown };
/** One change by the owner, on what there is now. */
const does = async (id: string, asked: Asked) => change(id, 'own', `op-${n++}`, { ...asked, ...(asked.make === 'collection' ? {} : { base: await revision(id, asked.collection ?? 'exhibition'), collection: asked.collection ?? 'exhibition' }) });
const add = async (id: string, label: string, more: Asked = {}) => { const said = await does(id, { ...FIELD, label, ...more }); assert.equal(said.status, 'saved', JSON.stringify(said)); return said.field!; };
const issue = async (id: string, asked: Asked) => { const said = await does(id, asked) as { status: string; issues?: object }; assert.equal(said.status, 'invalid', JSON.stringify(said)); return said.issues; };
const saved = async (id: string, asked: Asked) => { const said = await does(id, asked); assert.equal(said.status, 'saved', JSON.stringify(said)); };

test('a field that is put away leaves every form, keeps its values, and comes back where it was', async () => {
  const id = await site('field-away'), a = await add(id, 'Season'), b = await add(id, 'Curator'), c = await add(id, 'Lender');
  assert.equal((await save(id, 'tides', 'jo', 's1', { [a]: 'Spring', [b]: 'Ada' })).status, 'saved');
  const before = await rows('SELECT revision, body FROM edits ORDER BY draft, revision');
  await saved(id, { make: 'away', field: a });
  assert.deepEqual((await labels(id, 'jo')).slice(-2), ['Curator', 'Lender']);
  assert.deepEqual((await labels(id, 'own')).slice(-2), ['Curator', 'Lender']);
  const [gone] = (await kind(id, 'own')).away;
  assert.deepEqual({ ...gone, at: 0 }, { id: a, label: 'Season', type: 'text', owner: 'site', shared: true, at: 0 });
  assert.equal((await kind(id, 'jo')).away, undefined, 'nobody else is told');
  assert.deepEqual(await rows('SELECT revision, body FROM edits ORDER BY draft, revision'), before);

  // Whoever had the page open loses nothing.
  assert.equal((await save(id, 'tides', 'jo', 's2', { [a]: 'Late spring' })).status, 'saved');
  await saved(id, { make: 'away', field: b });
  // In either order they go back between the same neighbours.
  await saved(id, { make: 'back', field: b });
  await saved(id, { make: 'back', field: a });
  assert.deepEqual((await labels(id, 'jo')).slice(-3), ['Season', 'Curator', 'Lender']);
  assert.equal((await kind(id, 'own')).away, undefined);
  const { body: now } = await body(id, 'tides', 'jo');
  assert.deepEqual([now[a], now[b], now[c]], ['Late spring', 'Ada', null]);
  await saved(id, { make: 'away', field: b }); await saved(id, { make: 'away', field: c });
  await saved(id, { make: 'back', field: b }); await saved(id, { make: 'back', field: c });
  assert.deepEqual((await labels(id, 'jo')).slice(-3), ['Season', 'Curator', 'Lender']);
});

test('what came with the project and what names an entry stay, and nothing is done to what is away but bringing it back', async () => {
  const id = await site('may-not'), f = await add(id, 'Season');
  assert.match(JSON.stringify(await issue(id, { make: 'away', field: 'opens' })), /came with the site’s project/);
  assert.match(JSON.stringify(await issue(id, { make: 'away', links: [] })), /came with the site’s project/);
  await saved(id, ARTIST);
  const { nameField } = await kind(id, 'own', 'artist');
  assert.match(JSON.stringify(await issue(id, { make: 'away', collection: 'artist', field: nameField })), /what each entry is called/);
  assert.deepEqual(await issue(id, { make: 'back', field: f }), { field: 'This field isn’t put away.' });
  await saved(id, { make: 'away', field: f });
  assert.deepEqual(await issue(id, { make: 'away', field: f }), { field: 'There is no such field here.' });
  assert.deepEqual(await issue(id, { make: 'label', field: f, label: 'Time of year' }), { field: 'There is no such field here.' });
  await saved(id, { make: 'away', collection: 'artist', links: [] });
  for (const asked of [{ make: 'label', label: 'Maker', plural: 'Makers' }, { ...FIELD, label: 'Born' }, { make: 'order', fields: [] }, { make: 'away', links: [] }, { make: 'back', field: 'x' }])
    assert.deepEqual(await issue(id, { ...asked, collection: 'artist' }), { collection: 'This collection is put away. Bring it back first.' }, JSON.stringify(asked));
  // Asked for as nobody may.
  assert.equal((await change(id, 'jo', 'jo-1', { make: 'away', collection: 'exhibition', base: 1, field: f })).status, 'denied');
  assert.equal((await does(id, { make: 'away' })).status, 'invalid');
  assert.equal((await does(id, { make: 'away', field: f, links: [] })).status, 'invalid');
});

test('a name is free once what had it is away, and what comes back then needs another', async () => {
  const id = await site('names'), f = await add(id, 'Season');
  await saved(id, { make: 'away', field: f });
  const other = await add(id, 'Season');
  assert.notEqual(other, f, 'an ID is never used again');
  assert.deepEqual(await issue(id, { make: 'back', field: f }), { label: 'Something here has that name already.' });
  await saved(id, { make: 'back', field: f, label: 'Old season' });
  assert.deepEqual((await labels(id, 'jo')).slice(-2), ['Old season', 'Season']);

  await saved(id, ARTIST);
  await saved(id, { make: 'away', collection: 'artist', links: [] });
  await saved(id, ARTIST);
  const back = { make: 'back', collection: 'artist' };
  assert.deepEqual(await issue(id, back), { label: 'Something here has that name already.' });
  assert.deepEqual(await issue(id, { ...back, label: 'Maker', plural: 'Artists' }), { plural: 'Something here has that name already.' });
  assert.deepEqual(await issue(id, { ...back, label: '', plural: 'Makers' }), { label: 'Give this a name.' });
  await saved(id, { ...back, label: 'Maker', plural: 'Makers' });
  assert.equal((await kind(id, 'jo', 'artist')).plural, 'Makers');
});

test('a collection goes with the fields that link to it, says so first, and comes back with them', async () => {
  const id = await site('kind-away');
  await saved(id, ARTIST);
  const link = await add(id, 'Artist', { type: 'choice', target: 'artist' }), second = await add(id, 'Guest', { type: 'choice', target: 'artist' }), last = await add(id, 'Season');
  await saved(id, { make: 'collection', label: 'Venue', plural: 'Venues', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' });
  const host = await add(id, 'Host', { collection: 'venue', type: 'choice', target: 'artist' }), self = await add(id, 'Teacher', { collection: 'artist', type: 'choice', target: 'artist' });
  const iris = await artist(id, 'jo', 'Iris Calloway');
  await save(id, 'tides', 'jo', 'link', { [link]: iris });
  const listed = async (who: string) => JSON.parse(await asServer('SELECT agent_entries($1, $2, $3, $4, NULL)', id, who, 'artist', '')).entries.length;
  assert.equal(await listed('jo'), 1);

  assert.equal((await does(id, { make: 'away', collection: 'artist', links: [link] })).status, 'stale', 'one that nobody was told of');
  const asked = { make: 'away', collection: 'artist', base: await revision(id, 'artist'), links: [host, second, link] };
  const done = await change(id, 'own', 'take', asked);
  assert.equal(done.status, 'saved');
  assert.deepEqual(await change(id, 'own', 'take', asked), done, 'the same request again');
  for (const who of ['own', 'jo']) assert.deepEqual((await schema(id, who)).collections.map((c: { id: string }) => c.id).sort(), ['exhibition', 'venue']);
  const { away: [away] } = await schema(id, 'own');
  assert.deepEqual([away.id, away.plural, away.entries, away.fields.map((f: { id: string }) => f.id).includes(self), typeof away.at], ['artist', 'Artists', 1, true, 'string']);
  assert.equal((await schema(id, 'jo')).away, undefined);
  assert.deepEqual((await kind(id, 'own')).away.map((f: { id: string; with: string }) => [f.id, f.with]), [[second, 'artist'], [link, 'artist']].sort());
  // Nobody makes one, links to one or finds where one was used.
  assert.equal(await one('SELECT create_entry($1, $2, $3)', id, 'jo', 'artist'), null);
  assert.deepEqual(await issue(id, { ...FIELD, label: 'Painter', type: 'choice', target: 'artist' }), { target: 'Choose what this links to.' });
  assert.deepEqual(JSON.parse(await asServer('SELECT entry_uses($1, $2, $3)', id, iris, 'jo')), []);
  assert.deepEqual(await issue(id, { make: 'back', field: link }), { field: 'It links to a collection that is put away. Bring that back first.' });
  // What was open there can still be saved.
  assert.equal((await save(id, iris, 'jo', 'late', { [(await rows("SELECT name_field FROM collections WHERE site = $1 AND id = 'artist'", id))[0]![0] as string]: 'Iris M. Calloway' })).status, 'saved');

  // Another Guest was added meanwhile, so the first stays away by itself.
  await add(id, 'Guest');
  await saved(id, { make: 'back', collection: 'artist' });
  assert.deepEqual((await labels(id, 'jo')).slice(-3), ['Artist', 'Season', 'Guest']);
  assert.deepEqual((await kind(id, 'own')).away.map((f: { id: string; with?: string }) => [f.id, f.with]), [[second, undefined]]);
  assert.deepEqual((await labels(id, 'jo', 'venue')), ['Name', 'Host']);
  const said = await as('jo', id).choices('tides', link);
  assert.deepEqual(said, { status: 'ok', choices: [{ value: iris, label: 'Iris M. Calloway' }] });
  assert.equal((await body(id, 'tides', 'jo')).body[link], iris);
  await saved(id, { make: 'back', field: second, label: 'Second guest' });
  assert.ok(last);
});

test('a collection that is away can lead to another that goes, and both come back whole', async () => {
  const id = await site('both-away');
  await saved(id, ARTIST);
  await saved(id, { make: 'collection', label: 'Venue', plural: 'Venues', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' });
  const host = await add(id, 'Host', { collection: 'venue', type: 'choice', target: 'artist' });
  await saved(id, { make: 'away', collection: 'venue', links: [] });
  await saved(id, { make: 'away', collection: 'artist', links: [host] });
  await saved(id, { make: 'back', collection: 'venue' });
  assert.deepEqual(await labels(id, 'jo', 'venue'), ['Name'], 'nothing leads to what is away');
  await saved(id, { make: 'back', collection: 'artist' });
  assert.deepEqual(await labels(id, 'jo', 'venue'), ['Name', 'Host']);
});

test('two owners at once: the second is told that something changed', async () => {
  const id = await site('two'), f = await add(id, 'Season'), base = await revision(id);
  await admin.query("INSERT INTO site_owners VALUES ($1, 'two')", [id]);
  const said = await Promise.all(['own', 'two'].map((who, n) => change(id, who, `both-${n}`, { make: 'away', collection: 'exhibition', base, field: f })));
  assert.deepEqual(said.map(s => s.status).sort(), ['saved', 'stale']);
  assert.equal(await revision(id), base + 1);
});

test('people who come meanwhile have it when it returns, and new entries have the field', async () => {
  const id = await site('meanwhile'), f = await add(id, 'Season');
  await saved(id, { make: 'away', field: f });
  const made = await one('SELECT create_entry($1, $2, NULL)', id, 'jo') as string;
  assert.ok(Object.hasOwn((await body(id, made, 'jo')).body, f));
  await saved(id, { make: 'back', field: f });
  assert.equal((await save(id, made, 'jo', 'one', { [f]: 'Autumn' })).status, 'saved');
});

test('a newer version of the project leaves what is away where it is', async () => {
  const id = await site('updated'), f = await add(id, 'Season'), kept = await add(id, 'Curator');
  await saved(id, { make: 'away', field: f });
  const next = { ...PROJECT, fields: PROJECT.fields.slice(0, -1) };
  await admin.query('SELECT update_project($1, $2::jsonb, $3::jsonb)', [id, JSON.stringify(next), JSON.stringify(Object.fromEntries(await rows('SELECT field, kind FROM link_fields WHERE site = $1', id) as [string, string][]))]);
  assert.deepEqual((await kind(id, 'own')).away.map((x: { id: string }) => x.id), [f]);
  await saved(id, { make: 'back', field: f });
  assert.deepEqual((await kind(id, 'own')).fields.slice(-2).map((x: { id: string }) => x.id), [f, kept]);
});
