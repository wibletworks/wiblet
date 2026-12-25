import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentAccess, agentDrafts } from '../src/agents.ts';
import { activityOf } from '../src/activity.ts';
import { draftsHost } from '../src/database.ts';
import { admin, ARTIST, artist, as, asServer, body, change, exhibition, FIELDS, holding, one, pool, PROJECT, record, rows, save, waiting } from './structure-world.ts';

/** A site that `own` owns, where `jo` creates exhibitions, with one exhibition that both can open and `kit` can read until a day in 2030. */
const END = '2030-01-04 00:00:00+00';
async function site(id: string, project: object = PROJECT) {
  await record(id, project);
  await admin.query("INSERT INTO site_owners VALUES ($1, 'own')", [id]);
  for (const person of ['own', 'jo']) await admin.query('SELECT let_create($1, $2)', [id, person]);
  await exhibition(id, 'tides', { own: FIELDS, jo: FIELDS });
  await admin.query("INSERT INTO draft_grants SELECT $1, 'tides', 'kit', 'read', f, $3 FROM unnest($2::text[]) f", [id, FIELDS, END]);
  return id;
}
const LINK = { make: 'field', collection: 'exhibition', base: 1, label: 'Artist', type: 'choice', target: 'artist', shared: true };
/** The same with an Artist collection that exhibitions link to. Gives the field's ID. */
async function linked(id: string, artists: object = {}, link: object = {}) {
  await site(id);
  assert.equal((await change(id, 'own', 'artist', { ...ARTIST, ...artists })).collection, 'artist');
  const made = await change(id, 'own', 'link', { ...LINK, ...link });
  assert.equal(made.status, 'saved', JSON.stringify(made));
  return made.field;
}
const options = async (id: string, name: string, who: string, field: string) => { const said = await as(who, id).choices(name, field); return said.status === 'ok' ? said.choices : said.status; };
const schema = async (id: string, who: string) => JSON.parse(await asServer('SELECT read_schema($1, $2)', id, who));
const uses = async (id: string, name: string, who: string) => JSON.parse(await asServer('SELECT entry_uses($1, $2, $3)', id, name, who) ?? 'null');

test('an owner makes Artist, links it to exhibitions, and an editor picks one at once', async () => {
  const id = await site('first');
  assert.deepEqual(await change(id, 'own', 'artist', ARTIST), { status: 'saved', collection: 'artist', revision: 1 });
  const { field, ...made } = await change(id, 'own', 'link', LINK);
  assert.deepEqual(made, { status: 'saved', collection: 'exhibition', revision: 2 });
  assert.match(field, /^artist-[0-9a-f]{5}$/, 'the name is taken by the collection, and no number says how many there are');

  const iris = await artist(id, 'jo', 'Iris Calloway'), empty = await artist(id, 'own');
  await exhibition(id, 'banks', { jo: [...FIELDS, field] });
  assert.deepEqual(await options(id, 'tides', 'jo', field), [{ value: iris, label: 'Iris Calloway' }, { value: empty, label: 'No name yet' }]);
  for (const name of ['tides', 'banks']) assert.equal((await save(id, name, 'jo', 'pick', { [field]: iris })).status, 'saved');
  assert.deepEqual(await rows("SELECT l.field, l.collection, l.target, m.name FROM entry_links l JOIN site_drafts m USING (draft) WHERE l.site = 'first' ORDER BY m.name"), [[field, 'artist', iris, 'banks'], [field, 'artist', iris, 'tides']]);

  // Correcting the name once corrects it in both. Someone who may only read artists can choose one and not change it.
  assert.equal((await save(id, iris, 'jo', 'correct', { name: 'Iris Galloway' })).status, 'saved');
  assert.equal((await options(id, 'banks', 'jo', field) as { label: string }[])[0]!.label, 'Iris Galloway');
  assert.deepEqual((await body(id, iris, 'kit')).readOnly, ['name']);
  assert.deepEqual(await save(id, iris, 'kit', 'no', { name: 'Mine' }), { status: 'denied' });
  assert.deepEqual((await options(id, 'tides', 'kit', field) as { value: string }[]).map(o => o.value), [iris, empty]);
});

test('two artists may link to each other, and an artist to an exhibition', async () => {
  const id = 'round'; await linked(id);
  const taught = (await change(id, 'own', 'taught', { ...LINK, collection: 'artist', label: 'Taught by' })).field, shown = (await change(id, 'own', 'shown', { ...LINK, collection: 'artist', base: 2, label: 'First shown in', target: 'exhibition' })).field;
  const [iris, oona] = [await artist(id, 'jo', 'Iris'), await artist(id, 'jo', 'Oona')];
  await save(id, 'tides', 'jo', 'title', { title: 'Tides' });
  assert.equal((await save(id, iris, 'jo', 'a', { [taught]: oona, [shown]: 'tides' })).status, 'saved');
  assert.equal((await save(id, oona, 'jo', 'b', { [taught]: iris })).status, 'saved');
  assert.deepEqual((await body(id, iris, 'kit')).body, { name: 'Iris', [taught]: oona, [shown]: 'tides' });
  assert.deepEqual([await options(id, iris, 'jo', shown), await uses(id, 'tides', 'kit')], [[{ value: 'tides', label: 'Tides' }], [{ id: iris, collection: 'artist', field: shown, title: 'Iris' }]]);
});

test('who gets an artist follows the two choices, when it is made, with the same end', async () => {
  const held = (id: string, name: string) => rows("SELECT actor, action, field, expires_at::text FROM draft_grants WHERE site = $1 AND name = $2 ORDER BY 1, 2, 3", id, name);
  for (const [id, seenBy, keptBy, kit, jo] of [['open', 'everyone', 'creators', ['read'], ['read', 'save']], ['shown', 'everyone', 'owners', ['read'], ['read']], ['shut', 'owners', 'owners', [], []]] as const) {
    await linked(id, { seenBy, keptBy });
    await admin.query("INSERT INTO draft_grants SELECT site, name, 'gone', action, field, '2020-01-01' FROM draft_grants WHERE site = $1 AND actor = 'jo'", [id]);
    await admin.query("INSERT INTO delegations (site, sponsor, client, expires_at) VALUES ($1, 'own', 'Agent', '2030-01-01')", [id]);
    const agent = await one('SELECT actor FROM delegations WHERE site = $1', id);
    await admin.query("INSERT INTO draft_grants VALUES ($1, 'tides', $2, 'read', 'title')", [id, agent]);
    if (keptBy === 'owners') assert.equal(await asServer('SELECT create_once($1, $2, $3, $4)', id, 'jo', 'x', 'artist'), null);
    assert.equal(await asServer('SELECT create_once($1, $2, $3, $4)', id, 'kit', 'x', 'artist'), null);
    assert.equal(await asServer('SELECT create_once($1, $2, $3, $4)', id, agent, 'x', 'artist'), null);
    const name = await artist(id, 'own', 'Iris');
    assert.deepEqual(await held(id, name), [...jo.map(a => ['jo', a, 'name', null]), ...kit.map(a => ['kit', a, 'name', END.replace('+00', '+00')]), ['own', 'read', 'name', null], ['own', 'save', 'name', null]], id);
  }
});

test('an artist someone can’t see leaves no trace, and takes the field with it when access ends', async () => {
  const id = 'hidden', field = await linked(id, { keptBy: 'owners' });
  const iris = await artist(id, 'own', 'Iris'), oona = await artist(id, 'own', 'Oona Hidden');
  await admin.query('SELECT end_access($1, $2, $3)', [id, 'jo', [oona]]);
  assert.deepEqual((await options(id, 'tides', 'jo', field) as { value: string }[]).map(o => o.value), [iris]);
  const wrong = await save(id, 'tides', 'jo', 'guess', { [field]: 'never-made' });
  assert.equal(wrong.status, 'invalid');
  assert.deepEqual(await save(id, 'tides', 'jo', 'hidden', { [field]: oona }), wrong, 'one answer for hidden and absent');
  assert.deepEqual(await save(id, 'tides', 'jo', 'itself', { [field]: 'tides' }), wrong, 'an exhibition is no artist');
  assert.equal((await save(id, 'tides', 'own', 'choose', { [field]: oona })).status, 'saved');
  const seen = await body(id, 'tides', 'jo');
  assert.ok(!(field in seen.body) && !JSON.stringify(seen).includes(oona));
  assert.equal(await options(id, 'tides', 'jo', field), 'unlisted', 'as for a field that doesn’t exist');
  assert.equal(await options(id, 'tides', 'jo', 'nothing'), 'unlisted');
  assert.deepEqual([await uses(id, oona, 'jo'), await uses(id, 'never-made', 'jo'), await uses(id, iris, 'jo')], [null, null, []]);
  assert.deepEqual(await uses(id, oona, 'own'), [{ id: 'tides', collection: 'exhibition', field, title: 'No name yet' }]);

  // Someone who can open the exhibition but not its Artist field learns nothing from the artist.
  await admin.query("DELETE FROM draft_grants WHERE site = $1 AND name = 'tides' AND actor = 'kit' AND field = $2", [id, field]);
  assert.deepEqual([await uses(id, oona, 'kit'), (await body(id, oona, 'kit')).body], [[], { name: 'Oona Hidden' }]);
});

test('an agent may choose the artists it was lent and no others, while its sponsor may', async () => {
  const id = 'lent', field = await linked(id);
  const iris = await artist(id, 'own', 'Iris'), oona = await artist(id, 'own', 'Oona');
  const host = draftsHost(pool, async () => {}), access = agentAccess(host, 'own', id);
  const ask = (ids: string[]) => access.issue({ client: 'Agent', draftId: 'tides', fields: ['title', field], links: { [field]: ids } });
  assert.equal(await ask(['never-made']), 'denied');
  const made = await ask([iris]) as { id: string };
  const bot = agentDrafts(pool, made.id, id), set = (operationId: string, baseRevision: number, value: string) => bot.setField({ draftId: 'tides', operationId, baseRevision, field, value });
  assert.deepEqual(await bot.choices('tides', field), { status: 'ok', choices: [{ value: iris, label: 'Iris' }] });
  assert.equal((await set('hidden', 0, oona)).status, 'invalid');
  assert.deepEqual(await set('pick', 0, iris), { status: 'saved', revision: 1 });
  assert.deepEqual(await bot.setField({ draftId: iris, operationId: 'rename', baseRevision: 1, field: 'name', value: 'Mine' }), { status: 'denied' });
  // What it sees of the structure is what it was lent, in the site's own words.
  assert.deepEqual(JSON.parse(await asServer('SELECT read_entry_schema($1, $2, $3)', id, 'tides', made.id)), { collection: { id: 'exhibition', label: 'Exhibition' }, fields: [
    { id: 'title', label: 'Title', type: 'text', display: 'title' }, { id: field, label: 'Artist', type: 'choice', choices: [{ value: iris, label: 'Iris' }] }] });
  assert.equal(await asServer('SELECT read_entry_schema($1, $2, $3)', id, oona, made.id), null);

  const { agents: [listed] } = await access.list() as { agents: any[] };
  assert.deepEqual([listed.lent, listed.choices], [[{ draftId: 'tides', fields: [field, 'title'] }], ['Iris']]);
  const did = await activityOf(host, 'own', id)(iris, null) as { activity: { what: string }[] };
  assert.deepEqual(did.activity.map(a => a.what), ['refused', 'saved'], 'letting it in isn’t there, because being lent a name is no act on that artist');
  // Its sponsor loses the artist, so it does too.
  await admin.query('SELECT end_access($1, $2, $3)', [id, 'own', [iris]]);
  assert.ok(!(field in ((await bot.read('tides')) as any).draft.body));
});

test('the same request gets the same answer, and every refusal says only what is wrong', async () => {
  const id = await site('asked'), again = await change(id, 'own', 'artist', ARTIST);
  assert.deepEqual(await change(id, 'own', 'artist', ARTIST), again);
  assert.deepEqual(await change(id, 'own', 'artist', { ...ARTIST, label: 'Venue' }), { status: 'mismatch' });
  const link = await change(id, 'own', 'link', LINK);
  assert.deepEqual(await change(id, 'own', 'link', LINK), link);
  assert.deepEqual(await change(id, 'own', 'late', { ...LINK, label: 'Late' }), { status: 'stale' });
  for (const who of ['jo', 'kit', 'nobody']) assert.deepEqual(await change(id, who, 'mine', ARTIST), { status: 'denied' });
  const NEXT = { ...LINK, base: 2, label: 'Venue' }, taken = 'Something here has that name already.';
  for (const [asked, part, says] of [
    [{ ...ARTIST, label: 'artists', plural: 'People' }, 'label', taken], [{ ...ARTIST, label: 'Person', plural: ' exhibition' }, 'plural', 'Use one line, with no space around it.'],
    [{ ...ARTIST, label: '  ' }, 'label', 'Give this a name.'], [{ ...ARTIST, label: 'A\nB' }, 'label', 'Use one line, with no space around it.'], [{ ...ARTIST, label: 7 }, 'label', 'Give this a name.'],
    [{ ...ARTIST, label: 'Person', plural: 'People', seenBy: null }, 'seenBy', 'Choose who can see these.'], [{ ...ARTIST, label: 'Person', plural: 'People', seenBy: 'owners' }, 'keptBy', 'Someone who can add these can see them too.'],
    [{ ...NEXT, label: 'ARTIST' }, 'label', taken], [{ ...NEXT, target: 'nothing' }, 'target', 'Choose what this links to.'], [{ ...NEXT, type: 'text' }, 'target', 'Choose what this links to.'],
    [{ ...NEXT, type: 'image' }, 'target', 'Choose what this links to.'], [{ ...NEXT, type: 'image', target: undefined }, 'type', 'A picture field here comes only with the site’s project.'], [{ ...NEXT, type: 'menu', target: undefined }, 'type', 'Choose what this holds.'], [{ ...NEXT, collection: 'nothing' }, 'collection', 'There is no such collection here.'],
    [{ ...NEXT, ready: 'artist' }, 'ready', 'The page design has no place for this, or has one already.'],
    [{ make: 'label', collection: 'exhibition', base: 2, field: 'title', label: 'Name' }, 'label', 'This came with the site’s project, so it can only be renamed there.'],
    [{ make: 'label', collection: 'exhibition', base: 2, label: 'Show', plural: 'Shows' }, 'label', 'This came with the site’s project, so it can only be renamed there.'],
    [{ make: 'label', collection: 'artist', base: 1, field: 'title', label: 'Other' }, 'field', 'There is no such field here.'],
  ] as [object, string, string][]) assert.deepEqual(await change(id, 'own', 'wrong', asked), { status: 'invalid', issues: { [part]: says } }, JSON.stringify(asked));
  for (const asked of [{}, [], { make: 'nothing' }, { ...ARTIST, more: 1 }, { ...LINK, base: 2, shared: 'yes' }, { make: 'label', collection: 'artist', base: 1, field: null, label: 'X' }]) assert.deepEqual(await change(id, 'own', 'wrong', asked), { status: 'invalid' });
  assert.equal(await one("SELECT count(*)::int FROM schema_revisions WHERE site = 'asked'"), 3);
  // Refusals are on the record, without what was asked.
  assert.deepEqual(await rows("SELECT actor, name, outcome, count(*)::int FROM refused_saves WHERE site = 'asked' GROUP BY 1, 2, 3 ORDER BY 1, 3"),
    [['jo', null, 'denied', 1], ['kit', null, 'denied', 1], ['nobody', null, 'denied', 1], ['own', null, 'invalid', 24], ['own', null, 'mismatch', 1], ['own', null, 'stale', 1]]);
  // The same for an entry: once for each request, and never as something else.
  const make = (what: string) => asServer('SELECT create_once($1, $2, $3, $4)', id, 'jo', 'once', what);
  const first = await make('artist');
  assert.deepEqual([await make('artist'), await make('exhibition'), await make('nothing')], [first.replace('new', 'again'), 'mismatch', null]);
});

test('a new field starts closed, with the same ends, and nobody gains an entry', async () => {
  const id = await site('closed');
  await exhibition(id, 'untitled', { own: ['summary'], jo: ['summary'] }); // They can't read its title.
  const got = async (field: string) => await rows('SELECT name, actor, action, expires_at::text FROM draft_grants WHERE site = $1 AND field = $2 ORDER BY 1, 2, 3', id, field);
  const own = [['tides', 'own', 'read', null], ['tides', 'own', 'save', null]];
  const credit = await change(id, 'own', 'credit', { make: 'field', collection: 'exhibition', base: 1, label: 'Credit', help: 'Who took the picture.', type: 'text', shared: false });
  assert.deepEqual([credit.field, await got('credit')], ['credit', own]);
  const venue = await change(id, 'own', 'venue', { make: 'field', collection: 'exhibition', base: 2, label: 'Venue', type: 'text', shared: true });
  assert.deepEqual(await got(venue.field), [['tides', 'jo', 'read', null], ['tides', 'jo', 'save', null], ['tides', 'kit', 'read', END], ...own]);
  assert.deepEqual((await rows('SELECT actor, granted, declared FROM draft_creators WHERE site = $1 ORDER BY 1', id)).map(([who, granted, declared]) => [who, (granted as string[]).sort(), (declared as string[]).sort()]),
    [['jo', [...FIELDS, 'venue'].sort(), [...FIELDS, 'credit', 'venue'].sort()], ['own', [...FIELDS, 'credit', 'venue'].sort(), [...FIELDS, 'credit', 'venue'].sort()]]);
  await admin.query('SELECT let_create($1, $2)', [id, 'jo']);
  assert.ok(!(await one("SELECT 'credit' = ANY (granted) FROM draft_creators WHERE site = $1 AND actor = 'jo'", id)), 'letting them create again gives no more');
  assert.deepEqual((await body(id, 'tides', 'own')).body, { title: null, opens: null, cover: null, summary: null, credit: null, venue: null });

  // What each person can learn of the structure. A field out of sight changes nothing they get.
  assert.deepEqual((await schema(id, 'kit')).collections.map((c: any) => [c.id, c.mayAdd, 'revision' in c, c.fields.map((f: any) => f.id)]), [['exhibition', false, false, [...FIELDS, 'venue']]]);
  const before = await schema(id, 'jo');
  await change(id, 'own', 'secret', { make: 'field', collection: 'exhibition', base: 3, label: 'Secret', type: 'text', shared: false });
  await change(id, 'own', 'people', { ...ARTIST, seenBy: 'owners', keptBy: 'owners' });
  await change(id, 'own', 'to them', { ...LINK, base: 4, label: 'Painter' });
  const after = await schema(id, 'jo');
  assert.notEqual(after.mark, before.mark);
  assert.deepEqual([after.collections.length, after.collections[0].fields.at(-1)], [1, { id: 'painter', label: 'Painter', type: 'choice' }], 'what it links to is out of sight');
  assert.deepEqual(await schema(id, 'nobody'), { mayChange: false, collections: [], mark: (await schema(id, 'nobody else')).mark });
  const all = await schema(id, 'own');
  assert.deepEqual([all.mayChange, all.collections.map((c: any) => [c.id, c.owner, c.revision, c.fields.length])], [true, [['exhibition', 'project', 5, 8], ['artist', 'site', 1, 1]]]);
});

test('a rename changes no entry, link or ID', async () => {
  const id = 'renamed', field = await linked(id), iris = await artist(id, 'jo', 'Iris');
  await save(id, 'tides', 'jo', 'pick', { [field]: iris });
  const stored = () => rows("SELECT e.*::text, l.*::text FROM edits e JOIN site_drafts m USING (draft) LEFT JOIN entry_links l USING (draft, revision) WHERE m.site = 'renamed' ORDER BY 1");
  const before = await stored();
  assert.equal((await change(id, 'own', 'one', { make: 'label', collection: 'artist', base: 1, label: 'Maker', plural: 'Makers' })).revision, 2);
  assert.equal((await change(id, 'own', 'two', { make: 'label', collection: 'exhibition', base: 2, field, label: 'Made by' })).revision, 3);
  assert.deepEqual(await stored(), before);
  const { collections } = await schema(id, 'jo');
  assert.deepEqual(collections.map((c: any) => [c.id, c.label, c.plural, c.fields.at(-1).label, c.fields.at(-1).target]), [['exhibition', 'Exhibition', 'Exhibitions', 'Made by', 'artist'], ['artist', 'Maker', 'Makers', 'Name', undefined]]);
  assert.deepEqual(await options(id, 'tides', 'jo', field), [{ value: iris, label: 'Iris' }]);
});

test('an owner puts the fields that were added in order, and corrects the help of one, and nothing else changes', async () => {
  const id = await site('ordered'), add = async (collection: string, base: number, label: string, help?: string) => (await change(id, 'own', label, { make: 'field', collection, base, label, type: 'text', shared: true, ...(help ? { help } : {}) })).field as string;
  await change(id, 'own', 'artist', ARTIST);
  const lender = await add('exhibition', 1, 'Lender', 'Who lent it.'), notes = await add('exhibition', 2, 'Notes'), hang = await add('exhibition', 3, 'Hang'), born = await add('artist', 1, 'Born in'), site_ = await add('artist', 2, 'Website');
  await save(id, 'tides', 'jo', 'words', { [lender]: 'The harbour office' });
  const stored = () => rows("SELECT e.*::text FROM edits e JOIN site_drafts m USING (draft) WHERE m.site = 'ordered' ORDER BY 1"), grants = () => rows("SELECT g::text FROM draft_grants g WHERE site = 'ordered' ORDER BY 1"), before = [await stored(), await grants()];
  const fields = async (who = 'jo') => Object.fromEntries((await schema(id, who)).collections.map((c: any) => [c.id, c.fields.map((f: any) => f.id)]));
  const order = { make: 'order', collection: 'exhibition', base: 4, fields: [hang, lender, notes] };
  assert.deepEqual(await change(id, 'own', 'order', order), { status: 'saved', collection: 'exhibition', revision: 5 });
  assert.deepEqual(await change(id, 'own', 'order', order), { status: 'saved', collection: 'exhibition', revision: 5 }, 'the same request again');
  assert.deepEqual(await change(id, 'own', 'as it is', { ...order, base: 5 }), { status: 'saved', collection: 'exhibition', revision: 5 }, 'the order there is already makes no revision');
  assert.equal((await change(id, 'own', 'order 2', { make: 'order', collection: 'artist', base: 3, fields: [site_, born] })).status, 'saved');
  const [[name]] = await rows("SELECT name_field FROM collections WHERE site = 'ordered' AND id = 'artist'") as [[string]];
  assert.deepEqual(await fields(), { exhibition: [...FIELDS, hang, lender, notes], artist: [name, site_, born] }, 'what came with the project stays first, and so does a name');
  // Anything but all of those once, and nobody but an owner.
  for (const wrong of [[hang, lender], [hang, lender, notes, notes], [hang, lender, notes, 'title'], [hang, lender, 'nothing'], [], [1, 2, 3]])
    assert.deepEqual(Object.keys((await change(id, 'own', 'wrong', { ...order, base: 5, fields: wrong })).issues ?? {}), ['fields'], JSON.stringify(wrong));
  for (const wrong of ['hang', null, { 0: hang }]) assert.deepEqual(await change(id, 'own', 'wrong', { ...order, base: 5, fields: wrong }), { status: 'invalid' });
  assert.deepEqual(await change(id, 'own', 'late', order), { status: 'stale' }); assert.deepEqual(await change(id, 'jo', 'mine', { ...order, base: 5 }), { status: 'denied' });

  // Help goes with a field's name. Left out, it stays, and an empty one takes it away.
  const says = async () => (await schema(id, 'jo')).collections[0].fields.find((f: any) => f.id === lender), label = (base: number, more: object) => change(id, 'own', `help ${base}`, { make: 'label', collection: 'exhibition', base, field: lender, label: 'Lender', ...more });
  await label(5, { label: 'Lent by' }); assert.deepEqual(await says(), { id: lender, label: 'Lent by', type: 'text', help: 'Who lent it.' });
  await label(6, { help: 'For the loan form.' }); assert.equal((await says()).help, 'For the loan form.');
  await label(7, { help: ' ' }); assert.equal('help' in await says(), false);
  assert.deepEqual(await label(8, { help: 'x'.repeat(301) }), { status: 'invalid', issues: { help: 'Use one line of 300 characters or fewer.' } }); assert.deepEqual(await label(8, { help: 7 }), { status: 'invalid' });
  assert.deepEqual(await change(id, 'own', 'kind', { make: 'label', collection: 'artist', base: 4, label: 'Artist', plural: 'Artists', help: 'x' }), { status: 'invalid' }, 'a collection has none');
  assert.deepEqual([await stored(), await grants()], before);
});

test('a date says which other it follows only to someone who can see that one', async () => {
  const id = 'dates', day = (field: string, more = {}) => ({ id: field, label: field, type: 'date', ...more }), project = { ...PROJECT, fields: [...PROJECT.fields.filter(f => f.id !== 'opens'), day('opens'), day('ends', { notBefore: 'opens' })] };
  await record(id, project); await admin.query("INSERT INTO site_owners VALUES ('dates', 'own')");
  const ids = project.fields.map(f => f.id); await exhibition(id, 'tides', { own: ids, jo: ['title', 'ends'] });
  const both = async (who: string) => [(await schema(id, who)).collections[0].fields, JSON.parse(await one("SELECT read_entry_schema('dates', 'tides', $1)::text", who) as string).fields].map(fields => fields.find((f: any) => f.id === 'ends').notBefore);
  assert.deepEqual(await both('own'), ['opens', 'opens']);
  assert.deepEqual(await both('jo'), [undefined, undefined]);
});

test('a field the page design is ready for gets exactly that ID, once', async () => {
  const id = await site('ready', { ...PROJECT, ready: [{ id: 'artist', label: 'Artist', type: 'choice' }, { id: 'credit', label: 'Credit', type: 'text' }] });
  assert.deepEqual((await schema(id, 'own')).collections[0].ready.map((r: any) => r.id), ['artist', 'credit']);
  const { collection } = await change(id, 'own', 'artist', ARTIST);
  assert.match(collection, /^artist-[0-9a-f]{5}$/, 'that ID waits for the field');
  assert.equal((await change(id, 'own', 'wrong', { ...LINK, target: collection, ready: 'credit' })).issues?.ready, 'The page design has no place for this, or has one already.');
  assert.equal((await change(id, 'own', 'link', { ...LINK, label: 'Painter', target: collection, ready: 'artist' })).field, 'artist');
  assert.match((await change(id, 'own', 'again', { ...LINK, base: 2, target: collection, ready: 'artist' })).issues!.ready!, /has one already/);
  assert.deepEqual((await schema(id, 'own')).collections[0].ready.map((r: any) => r.id), ['credit']);
  assert.ok(!('ready' in (await schema(id, 'jo')).collections[0]));
});

test('what the site’s code asks for is made with the IDs it has there, all of it or nothing', async () => {
  const site = 'waited-for'; await record(site); await admin.query("INSERT INTO site_owners VALUES ($1, 'jo')", [site]); const kept = async () => one('SELECT count(*)::int FROM schema_revisions WHERE site = $1', site);
  const work = { make: 'collection', label: 'Work', plural: 'Works', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators', id: 'piece', fields: [{ id: 'made-by', label: 'Made by', type: 'text' }, { id: 'photo', label: 'Photo', type: 'image' }, { id: 'after', label: 'Comes after', type: 'choice', target: 'piece' }] }, had = await kept();
  const no = async (change_: object, part: string, says: RegExp) => { const said = await change(site, 'jo', `no-${Math.random()}`, change_); assert.equal(said.status, 'invalid', JSON.stringify(change_)); assert.match(said.issues![part]!, says); };
  await no({ ...work, id: 'title' }, 'id', /The ID title can’t be used here/); await no({ ...work, id: 'Work' }, 'id', /can’t be used/); await no({ ...work, id: 'asset' }, 'id', /can’t be used/);
  const with_ = (...fields: object[]) => ({ ...work, fields });
  await no(with_({ id: 'cover', label: 'Cover', type: 'text' }), 'fields', /has the ID cover already/); await no(with_({ id: 'piece', label: 'X', type: 'text' }), 'fields', /ID piece already/); await no(with_({ id: 'a', label: 'A', type: 'text' }, { id: 'a', label: 'B', type: 'text' }), 'fields', /ID a already/);
  await no(with_({ id: 'a', label: 'name', type: 'text' }), 'fields', /is called name already/); await no(with_({ id: 'a', label: 'A', type: 'text' }, { id: 'b', label: 'a', type: 'text' }), 'fields', /called a already/); await no(with_({ id: 'a', label: ' ', type: 'text' }), 'fields', /a: Give this a name/);
  for (const f of [{ type: 'menu' }, { type: 3 }, {}]) await no(with_({ id: 'a', label: 'A', ...f }), 'fields', /a: Choose what this holds/);
  for (const f of [{ type: 'choice' }, { type: 'choice', target: 'gone' }, { type: 'choice', target: 3 }, { type: 'text', target: 'piece' }]) await no(with_({ id: 'a', label: 'A', ...f }), 'fields', /a: Choose what this links to/);
  for (const f of [{ label: 'A', type: 'text' }, { id: 'A', label: 'A', type: 'text' }, { id: 'a', label: 'A', type: 'text', shared: false }, 'a', null]) await no(with_(f as object), 'fields', /no ID that can be used/);
  for (const odd of [{ ...work, fields: undefined }, { ...work, id: undefined }, { ...work, fields: {} }, { ...work, id: 3 }]) assert.deepEqual(await change(site, 'jo', 'odd', odd), { status: 'invalid' });
  assert.deepEqual(await change(site, 'someone', 'x', work), { status: 'denied' }); assert.equal(await kept(), had, 'nothing of all that is there');

  const made = await change(site, 'jo', 'make', work); assert.deepEqual(made, { status: 'saved', collection: 'piece', revision: 1 }); assert.deepEqual(await change(site, 'jo', 'make', work), made, 'the same request does it once');
  assert.deepEqual(await rows("SELECT id, type, target, owner, shared FROM collection_fields WHERE site = $1 AND collection = 'piece' ORDER BY id COLLATE \"C\"", site), [['after', 'choice', 'piece', 'site', true], ['made-by', 'text', null, 'site', true], ['photo', 'image', 'asset', 'site', true], ['piece-name', 'text', null, 'site', true]]);
  const read = async () => (JSON.parse(await asServer('SELECT read_schema($1, $2)', site, 'jo')) as { collections: any[] }).collections.find(c => c.id === 'piece'), now = await read();
  assert.deepEqual([now.nameField, now.fields.map((f: any) => [f.id, f.label, f.type])], ['piece-name', [['piece-name', 'Name', 'text'], ['made-by', 'Made by', 'text'], ['photo', 'Photo', 'image'], ['after', 'Comes after', 'choice']]]);
  const first = await artist(site, 'jo', undefined, 'piece'); assert.equal((await save(site, first, 'jo', 'one', { 'piece-name': 'One', after: first })).status, 'saved');

  const more = { make: 'fields', collection: 'piece', base: 1, fields: [{ id: 'story', label: 'Story', type: 'long-text' }, { id: 'shown', label: 'Shown', type: 'date' }] };
  await no({ ...more, fields: [...more.fields, { id: 'photo', label: 'Again', type: 'image' }] }, 'fields', /ID photo already/); await no({ ...more, fields: [{ id: 'x', label: 'Made By', type: 'text' }] }, 'fields', /called Made By already/); await no({ ...more, collection: 'exhibition' }, 'collection', /came with the site’s project/);
  for (const fields of [[], {}, undefined]) assert.equal((await change(site, 'jo', 'odd', { ...more, fields })).status, 'invalid');
  assert.deepEqual(await change(site, 'jo', 'more', more), { status: 'saved', collection: 'piece', revision: 2 }); assert.equal((await change(site, 'jo', 'late', { ...more, fields: [{ id: 'y', label: 'Y', type: 'text' }] })).status, 'stale');
  assert.deepEqual(Object.keys((await body(site, first, 'jo')).body).sort(), ['after', 'made-by', 'photo', 'piece-name', 'shown', 'story'], 'an entry from before has them, empty'); assert.equal((await save(site, first, 'jo', 'two', { story: 'Long.', shown: '2027-03-06' })).status, 'saved');
  // An owner can add a picture field without the code asking, too.
  const own = await change(site, 'jo', 'own', { make: 'field', collection: 'piece', base: 2, label: 'Back', type: 'image', shared: true }); assert.equal(own.field, 'back'); assert.equal(await one("SELECT kind FROM link_fields WHERE site = $1 AND field = 'back'", site), 'asset');
  assert.equal((await change(site, 'jo', 'odd-target', { make: 'field', collection: 'piece', base: 3, label: 'Side', type: 'image', target: 'piece', shared: true })).status, 'invalid');
});

test('two changes at once, and a save or an end of access beside one, leave nothing half done', async () => {
  const id = await site('races');
  // One request sent twice, and two people with one name.
  await admin.query("INSERT INTO site_owners VALUES ('races', 'ann')");
  const [a, b, c] = await Promise.all([change(id, 'own', 'artist', ARTIST), change(id, 'own', 'artist', ARTIST), change(id, 'ann', 'other', ARTIST)]);
  const won = [a, b, c].filter(r => r.status === 'saved');
  assert.ok(won.length && won.length < 3 && [a, b, c].every(r => r.status === 'saved' || r.issues?.label));
  assert.deepEqual(a, b);
  assert.equal(await one("SELECT count(*)::int FROM collections WHERE site = 'races'"), 2);
  const both = await Promise.all(['One', 'Two'].map((label, n) => change(id, ['own', 'ann'][n]!, label, { make: 'field', collection: 'exhibition', base: 1, label, type: 'text', shared: true })));
  assert.deepEqual(both.map(r => r.status).sort(), ['saved', 'stale']);

  // A save under way ends first. One that waits for a new field finds its page is old.
  const page = await body(id, 'tides', 'jo'), send = (operationId: string, title: string) => as('jo', id).save({ draftId: 'tides', operationId, baseRevision: page.revision, body: { ...page.body, title } });
  const adding = await holding(t => t.query('SELECT change_structure($1, $2, $3, $4::jsonb)', [id, 'own', 'three', JSON.stringify({ make: 'field', collection: 'exhibition', base: 2, label: 'Three', type: 'text', shared: true })]));
  const late = send('late', 'Typed'), entry = asServer('SELECT create_once($1, $2, $3)', id, 'jo', 'beside');
  await waiting(2); await adding.end();
  assert.deepEqual(await late, { status: 'stale' });
  assert.deepEqual(await one("SELECT array_agg(field ORDER BY field) FROM draft_grants WHERE site = 'races' AND name = $1 AND action = 'save'", (await entry).split(' ')[1]), [...FIELDS, both[0]!.field ?? both[1]!.field, 'three'].sort());

  // Access that ends beside a new field: nothing is left, whichever is first.
  const four = { make: 'field', collection: 'exhibition', base: 3, label: 'Four', type: 'text', shared: true };
  const first = await holding(t => t.query('SELECT change_structure($1, $2, $3, $4::jsonb)', [id, 'own', 'four', JSON.stringify(four)]));
  const ending = admin.query("SELECT end_access($1, 'kit')", [id]);
  await waiting(); await first.end(); await ending;
  const second = await holding(t => t.query("SELECT end_access($1, 'jo', '{tides}')", [id]));
  const five = change(id, 'own', 'five', { ...four, base: 4, label: 'Five' });
  await waiting(); await second.end();
  assert.equal((await five).status, 'saved');
  assert.equal(await one("SELECT count(*)::int FROM draft_grants WHERE site = 'races' AND name = 'tides' AND actor IN ('jo', 'kit')"), 0);

  // Access that ends beside a new artist, whose grants copy what others have now.
  const all = () => admin.query("SELECT let_create('races', 'jo')").then(() => admin.query("INSERT INTO draft_grants SELECT 'races', 'tides', 'jo', 'read', unnest($1::text[]) ON CONFLICT DO NOTHING", [FIELDS]));
  const left = () => one("SELECT count(*)::int FROM draft_grants WHERE site = 'races' AND actor = 'jo'");
  await all();
  const making = await holding(t => t.query("SELECT create_entry('races', 'own', 'artist')"));
  await admin.query("DELETE FROM draft_creators WHERE site = 'races' AND actor = 'jo'");
  const end = admin.query("SELECT end_access('races', 'jo')");
  await waiting(); await making.end(); await end;
  assert.equal(await left(), 0);
  await all();
  const stopping = await holding(async t => { await t.query("SELECT end_access('races', 'jo')"); await t.query("DELETE FROM draft_creators WHERE site = 'races' AND actor = 'jo'"); });
  const made = asServer('SELECT create_once($1, $2, $3, $4)', id, 'own', 'after', 'artist');
  await waiting(); await stopping.end(); await made;
  assert.equal(await left(), 0);
  // And beside someone's own repeat of a request whose answer they lost. It goes on to that entry's draft in the same transaction.
  await all();
  const repeat = () => asServer('SELECT create_once($1, $2, $3, $4)', id, 'jo', 'lost', 'artist'); assert.match(await repeat() as string, /^new /);
  const ends = await holding(t => t.query("SELECT end_access('races', 'jo')")), again = repeat();
  await waiting(); await ends.client.query("DELETE FROM draft_creators WHERE site = 'races' AND actor = 'jo'"); await ends.end();
  assert.equal(await again, null); assert.equal(await left(), 0);
  // And beside a new field, which holds everyone who can make entries.
  await all();
  const last = await holding(t => t.query("SELECT end_access('races', 'jo')")), nine = change(id, 'own', 'nine', { ...four, base: 5, label: 'Nine' });
  await waiting(); await last.client.query("DELETE FROM draft_creators WHERE site = 'races' AND actor = 'jo'"); await last.end();
  assert.equal((await nine).status, 'saved'); assert.equal(await left(), 0);

  // The right to change it ends while a change waits.
  const turn = await holding(t => t.query("DELETE FROM site_owners WHERE site = 'races'"));
  const none = change(id, 'own', 'six', { ...four, base: 6, label: 'Six' });
  await waiting(); await turn.end();
  assert.deepEqual(await none, { status: 'denied' });
});

test('choosing an artist and taking it away wait for each other', async () => {
  const id = 'waits', field = await linked(id), iris = await artist(id, 'own', 'Iris');
  const taking = await holding(t => t.query('SELECT end_access($1, $2, $3)', [id, 'jo', [iris]]));
  const pick = save(id, 'tides', 'jo', 'pick', { [field]: iris });
  await waiting(); await taking.end();
  assert.equal((await pick).status, 'invalid');
  assert.equal(await one("SELECT count(*)::int FROM entry_links WHERE site = 'waits'"), 0);
});
