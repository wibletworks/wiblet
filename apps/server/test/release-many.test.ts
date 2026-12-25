import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Body, Json } from '../../admin/src/contracts.ts';
import type { Comparison, Difference } from '../../admin/src/release-contracts.ts';
import type { Value } from '../../../internal/persistence/gateway.ts';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { draftsHost } from '../src/database.ts';
import type { Content } from '../src/releases/design.ts';
import { releases } from '../src/releases/gateway.ts';
import { quarry, type Quarry } from './linked-world.ts';
import { manifest, project, remove } from './parts-project.ts';

// A comparison asks about all its fields at once. Here it is put beside the slow way, which asks about each field by itself, for people who see different parts of a mixed site.
let w: Quarry, other: Quarry | undefined, iris = '', oona = '', agent = '', artists = '';
const EXHIBITION = ['title', 'opens', 'closes', 'cover', 'summary', 'artist', 'room'];
before(async () => { w = await quarry('releasemany'); });
after(async () => { await other?.stop(); await w?.stop(); });

const same = (a: unknown, b: unknown) => { try { assert.deepStrictEqual(a, b); return true; } catch { return false; } };

interface Hand { actor: string; sponsor: string | null; client: string | null; name: string | null; revision?: number }
/** What a site’s entries are, said here once more in plain words, so that the slow way takes nothing from the code it checks. */
interface Site {
  w: Quarry;
  /** For each collection: the field that names its entries, those that go out, what it is if it isn’t just a page, and what to call one without a name, or any one. */
  of(collection: string, ...bodies: (Body | undefined)[]): { called: string; counted: string[]; kind?: string; nameless?: string; always?: string };
  /** Where a value leads. The kind of an entry is its collection. */
  targets(field: string, v: any, collectionOf: (id: string) => string): { kind: string; id: string }[];
  away?(collection: string, draft: Body, live: Body | undefined): boolean;
  unused: string[];
}
/** What `compare` says of differences, records, names and blockers, with a question or more for each field, each link and each entry. */
async function oneByOne({ w, of, targets, away, unused }: Site, who: string): Promise<Pick<Comparison, 'differences' | 'records' | 'names' | 'blockers'>> {
  const ask = async (statement: string, ...values: unknown[]) => (await w.server.query({ text: statement, values, rowMode: 'array' })).rows[0]?.[0] as string | undefined;
  const told = async <T>(statement: string, ...values: unknown[]): Promise<T> => JSON.parse(await ask(statement, ...values) ?? 'null') as T;
  const { bundle } = (await w.base.delivery.live())!, content = await told<Content>("SELECT c.body FROM releases.bundles b JOIN releases.contents c ON c.hash = b.manifest::json ->> 'content' WHERE b.hash = $1", bundle);
  const collections = await told<{ [id: string]: string }>('SELECT json_object_agg(name, collection) FROM entry_collections WHERE site = $1', w.SITE), to = (field: string, v: Json | undefined) => targets(field, v, id => collections[id]!);
  const ids = (await w.admin.query("SELECT DISTINCT name FROM draft_grants WHERE site = $1 AND actor = $2 AND action = 'read' ORDER BY 1", [w.SITE, who])).rows as { name: string }[];
  const drafts = new Map<string, { revision: number; body: Body }>();
  for (const { name } of ids) { const d = await told<{ revision: number; body: Body } | null>("SELECT json_build_object('revision', revision, 'body', body) FROM load_draft($1, $2, $3)", w.SITE, name, who); if (d) drafts.set(name, d); }
  const served = (id: string) => content.records[id] ?? content.linked?.[id] ?? content.parts?.[id], its = (id: string) => of(collections[id]!, drafts.get(id)?.body, served(id));
  const used = new Set([...[...drafts].filter(([id]) => collections[id] !== artists).map(([, d]) => d.body), ...Object.values(content.records)].flatMap(b => to('artist', b.artist).map(t => t.id)));
  const may = async (id: string, field: string, v: Json) => {
    if (!(await told<string[]>("SELECT to_json(granted_fields($1, $2, $3, 'read'))", w.SITE, id, who)).includes(field)) return false;
    for (const t of to(field, v)) if (await ask('SELECT hold_link($1, $2, $3, $4)', w.SITE, t.kind, t.id, who) !== 't') return false;
    return true;
  };
  const nameOf = (a: Hand) => a.client ? `${a.client}, an agent for ${a.name ?? 'someone'}` : a.name ?? undefined;
  const HAND = "'sponsor', d.sponsor, 'client', d.client, 'name', identity.person_name(coalesce(d.sponsor, w.who))";

  const differences: Difference[] = [], records: Comparison['records'] = {}, names: { [field: string]: { [id: string]: string } } = {}, blockers: Comparison['blockers'] = [];
  for (const [id, { revision, body }] of drafts) for (const field of collections[id] === artists && !used.has(id) || away?.(collections[id]!, body, served(id)) ? [] : its(id).counted) {
    if (!Object.hasOwn(body, field)) continue;
    const live = served(id)?.[field] ?? null, draft = body[field]!, { called, kind, nameless = kind ?? id, always } = its(id), part = [w.SITE, id, field, JSON.stringify(live)];
    if (same(live, draft) || live === null && (draft === '' || Array.isArray(draft) && !draft.length) || !await may(id, field, live)) continue;
    const authors = await told<Hand[]>("SELECT coalesce(json_agg(json_build_object('actor', a.actor, 'sponsor', a.sponsor, 'client', a.client, 'revision', a.revision, 'name', identity.person_name(coalesce(a.sponsor, a.actor))) ORDER BY a.revision DESC), '[]') FROM releases.authors($1, $2, $3, $4::jsonb, $5) a", ...part, revision);
    const before = await told<{ releaseId: string; head: number | null } | null>(`SELECT json_build_object('releaseId', a.release, 'head', coalesce(c.heads -> ($2::text || '.' || $3::text), c.heads -> $2::text)) FROM releases.activations a JOIN releases.candidates c ON c.id = a.candidate
      WHERE a.site = $1 AND c.fixed -> 'included' @> jsonb_build_array(jsonb_build_object('recordId', $2::text, 'fieldId', $3::text)) ORDER BY a.generation DESC LIMIT 1`, w.SITE, id, field);
    const had = await told<Hand[]>(`SELECT coalesce(json_agg(json_build_object('actor', w.who, ${HAND}) ORDER BY w.who), '[]') FROM (SELECT releases.writers($1, $2, $3, $4::jsonb, $5::jsonb) AS who
      UNION SELECT releases.writers($1, $2, $3, i -> 'before', $5::jsonb) FROM releases.candidates c, jsonb_array_elements(c.fixed -> 'included') i WHERE c.site = $1 AND i ->> 'recordId' = $2 AND i ->> 'fieldId' = $3 AND i -> 'after' = $5::jsonb
      UNION SELECT unnest(c.contributors) FROM releases.candidates c, jsonb_array_elements(c.fixed -> 'included') i WHERE c.site = $1 AND i ->> 'recordId' = $2 AND i ->> 'fieldId' = $3 AND i -> 'after' = $5::jsonb AND (i -> 'differsFromDraft')::boolean) w LEFT JOIN delegations d ON d.actor = w.who`, ...part, JSON.stringify(draft));
    const theirs = [...authors, ...had.filter(a => !had.some(x => x.sponsor === a.actor))].filter(a => a.actor !== who), others = [...new Set(theirs.map(a => nameOf(a) ?? 'Someone else'))], last = authors[0] && nameOf(authors[0]);
    const title = always ?? [served(id)?.[called], body[called]].find((t): t is string => typeof t === 'string' && t.trim() !== '') ?? nameless;
    differences.push({ recordId: id, recordTitle: title, fieldId: field, live, draft, ...(last ? { changedBy: last } : {}), ...(before && before.head !== null && before.head >= (authors[0]?.revision ?? 0) ? { corrected: { releaseId: before.releaseId } } : {}),
      ...(others.length ? { others } : authors.length ? { mine: true as const } : {}), ...(kind ? { kind } : {}) });
    if (unused.includes(field)) blockers.push({ id: `unused-${id}.${field}`, recordId: id, fieldId: field, message: 'The page design doesn’t show Room, so this stays in the draft.' });
    for (const t of [live, draft].flatMap(v => to(field, v))) (names[field] ??= {})[t.id] ??= String((t.kind === 'asset' ? content.links[field]?.[t.id]?.label : served(t.id)?.[of(t.kind).called])
      ?? await (t.kind === 'asset' ? ask("SELECT label FROM link_targets WHERE site = $1 AND kind = 'asset' AND id = $2", w.SITE, t.id) : ask('SELECT entry_name($1, $2)', w.SITE, t.id)));
  }
  for (const id of new Set(differences.map(d => d.recordId))) { records[id] = {}; for (const f of its(id).counted) { const v = served(id)?.[f] ?? null; if (await may(id, f, v)) records[id][f] = v; } }
  return { differences, records, names, blockers };
}
const picture = (v: any) => v?.asset ? [{ kind: 'asset', id: v.asset as string }] : [];
const steps = (): Site => ({
  w, unused: ['room'], of: c => c === 'exhibition' ? { called: 'title', counted: EXHIBITION } : { called: 'name', counted: ['name'], kind: 'Artist' },
  targets: (field, v) => field === 'cover' ? picture(v) : field === 'artist' && v ? [{ kind: artists, id: v }] : [],
});
const byRecord = <T extends { recordId: string }>(rows: T[]) => rows.toSorted((a, b) => a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0); // The order of the entries was never promised, and that of the fields in each is the site’s.
async function alike(who: string, site = steps()) {
  const c = await site.w.compare(who), slow = await oneByOne(site, who);
  assert.deepEqual({ differences: byRecord(c.differences), records: c.records, names: c.names, blockers: byRecord(c.blockers) }, { ...slow, differences: byRecord(slow.differences), blockers: byRecord(slow.blockers) }, who);
  return c;
}
const has = (c: Comparison, id: string, field: string) => c.differences.find(d => d.recordId === id && d.fieldId === field);

test('asked all at once or one by one, everyone gets the same differences, with the same authors, corrections, names and reasons', async () => {
  const { 'slow-granite': granite, 'a-ladder-for-rain': rain } = w.fixtures as { [id: string]: Body };
  for (const [id, body] of [['granite', granite], ['rain', rain], ['cellar', granite], ['attic', rain], ['new', granite]] as const) await w.exhibition(id, body!);
  ({ artists } = await w.withArtists());
  await w.structure({ make: 'field', collection: 'exhibition', base: 2, label: 'Room', type: 'text', shared: false }); // For owners only, and the page design has no place for it.
  iris = await w.person('Iris Calloway'); oona = await w.person('Oona Blyth'); await w.person('Nobody links here');
  for (const [id, who] of [['granite', iris], ['rain', oona], ['cellar', iris]] as const) await w.edit('jo', id, { artist: who, room: 'North' });
  const { rows: [{ actor }] } = await w.admin.query("INSERT INTO delegations (site, sponsor, client, expires_at) VALUES ($1, 'ana', 'Helper', now() + interval '1 hour') RETURNING actor", [w.SITE]); agent = actor;
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, e, $2, a, f FROM unnest('{granite,new}'::text[]) e, unnest('{read,save}'::text[]) a, unnest('{title,summary}'::text[]) f", [w.SITE, agent]);

  // Two are published, with an artist. One date is corrected on the way out, so the draft’s own is older than what is served.
  await w.publish(await w.made(await w.freeze([...['granite', 'rain'].flatMap(id => w.whole(id, id === 'granite' ? granite! : rain!)), w.change('granite', 'artist', iris), w.change(iris, 'name', 'Iris Calloway')])));
  await w.publish(await w.made(await w.freeze([w.change('rain', 'opens', '2027-06-01')])));
  await w.edit(agent, 'granite', { summary: 'Fewer words.' }); await w.edit('jo', 'granite', { summary: 'Fewer words, and then some.' });
  // Ana’s words, taken back and typed again by Jo: they are still hers.
  await w.edit('ana', 'rain', { summary: 'Rain on the stairs.' }); await w.edit('jo', 'rain', { summary: rain!.summary! }); await w.edit('jo', 'rain', { summary: 'Rain on the stairs.' });
  await w.edit('jo', 'granite', { opens: '2027-04-04', artist: oona }); await w.edit('ana', iris, { name: 'Iris C.' }); await w.edit('ana', 'attic', { title: '  ' });

  // Sam lacks one field and one artist. Eve has two of the exhibitions, with three fields. Kit reads everything an owner shares.
  await w.endAccess('sam', iris); await w.admin.query("DELETE FROM draft_grants WHERE site = $1 AND actor = 'sam' AND name = 'granite' AND field = 'summary'", [w.SITE]);
  await w.admin.query(`INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, e, 'eve', 'read', f FROM unnest('{rain,new}'::text[]) e, unnest('{title,opens,artist}'::text[]) f`, [w.SITE]);
  await w.allow('sam', ['prepare']); await w.allow('eve', ['prepare']); await w.allow(agent, ['prepare']);

  const [jo, kit, sam, eve] = [await alike('jo'), await alike('kit'), await alike('sam'), await alike('eve')];
  // Each kind of answer is there, so the two ways can’t agree on nothing.
  assert.equal(has(jo, 'granite', 'opens')!.mine, true);
  assert.deepEqual(has(jo, 'granite', 'summary')!.others, ['Helper, an agent for Ana']);
  assert.deepEqual(has(jo, 'rain', 'summary')!.others, ['Ana']);
  assert.ok(has(jo, 'rain', 'opens')!.corrected && has(jo, iris, 'name') && jo.blockers.length && jo.names!.cover);
  assert.ok(!has(kit, 'granite', 'room') && has(kit, 'granite', 'summary') && !has(sam, 'granite', 'summary') && has(sam, 'granite', 'opens'));
  // The draft names someone Sam knows, and what is served someone Sam doesn’t.
  assert.ok(has(jo, 'granite', 'artist') && !has(sam, 'granite', 'artist') && !('artist' in sam.records.granite!));
  assert.doesNotMatch(JSON.stringify(sam), new RegExp(`Iris|${iris}`)); assert.ok(!has(eve, 'rain', 'artist'), 'Eve can’t see that artist');
  assert.deepEqual([...new Set(eve.differences.map(d => d.recordId))].sort(), ['new', 'rain']);
  // An agent has no part in publishing, whatever rows name it, and neither has a stranger.
  assert.deepEqual([await w.compare(agent), await w.compare('mo')], [null, null]);
});

test('so they do on a site with pages, settings and a menu that goes to several of them', async () => {
  const at = project(), it = other = await quarry('releasemanyparts', at).finally(() => remove(at)), { SITE } = it, { schema } = it.project;
  const own = ['page_template', 'page_title', 'page_path'], { fields, templates } = manifest().parts.pages, shown = (t: Json | undefined) => fields.map(f => f.id as string).filter(f => templates.find(x => x.id === t)?.fields.includes(f));
  const site: Site = {
    w: it, unused: [], targets: (field, v, collectionOf) => field === 'menu_items' ? (v ?? []).filter((i: any) => i.entry).map((i: any) => ({ kind: collectionOf(i.entry), id: i.entry })) : ['cover', 'poster'].includes(field) ? picture(v) : [],
    of: (c, ...bodies) => c === 'site_pages' ? { called: 'page_title', counted: [...own, ...shown(bodies.map(b => b?.page_template).find(t => t))], nameless: 'Page' } : c === 'site_menus' ? { called: 'menu_name', counted: ['menu_items'], kind: 'Menu' }
      : c === 'site_details' ? { called: 'phone', counted: ['phone'], always: 'Site details' } : c === 'site_design' ? { called: 'accent', counted: ['accent', 'corners'], always: 'Design' } : { called: 'title', counted: ['title', 'starts', 'cover'] },
    away: (c, draft, live) => c === 'site_pages' && draft.page_path === null && !live?.page_path,
  };
  await it.exhibition('dusk', { title: 'Dusk', starts: '2027-02-01', cover: { asset: 'lamp', alt: 'A lamp' } }); await it.exhibition('dawn', { title: 'Dawn', starts: null, cover: null });
  await it.admin.query('SELECT put_parts($1, $2, $3::jsonb, $4::jsonb)', [SITE, 'jo', JSON.stringify(schema.parts), JSON.stringify(Object.fromEntries(it.project.links.map(l => [l.field, l.kind])))]);
  // Sam lacks the name of one page, so nothing that links to it is there for Sam. Eve has the menu, and no page that it goes to.
  await it.admin.query("DELETE FROM draft_grants WHERE site = $1 AND actor = 'sam' AND name = 'about' AND field = 'page_title'", [SITE]);
  await it.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, n, 'eve', 'read', f FROM (VALUES ('menu_main', '{menu_name,menu_items}'::text[]), ('dusk', '{title}'), ('site_details', '{phone}')) x(n, fs), unnest(fs) f", [SITE]);
  for (const who of ['sam', 'eve']) await it.allow(who, ['prepare']);
  const everyone = async () => { const out: { [who: string]: Comparison } = {}; for (const who of ['jo', 'kit', 'sam', 'eve']) out[who] = await alike(who, site); return out as { jo: Comparison; kit: Comparison; sam: Comparison; eve: Comparison }; };

  const first = await everyone(), ids = (c: Comparison) => [...new Set(c.differences.map(d => d.recordId))].sort();
  assert.deepEqual(ids(first.jo), ['about', 'dawn', 'dusk', 'home', 'menu_main', 'site_design', 'site_details']); assert.deepEqual(first.jo.names!.menu_items, { home: 'Tonight', about: 'About' });
  assert.ok(!has(first.sam, 'menu_main', 'menu_items') && has(first.sam, 'about', 'page_path') && !has(first.sam, 'about', 'page_title')); assert.deepEqual(ids(first.eve), ['dusk', 'site_details']);
  await it.publish(await it.made(await it.freeze(first.jo.differences.map(d => it.change(d.recordId, d.fieldId, d.draft)))));

  // The menu goes somewhere else in the draft, where Sam may see everything. What is served still goes to a page that Sam may not.
  await it.edit('ana', 'menu_main', { menu_items: [{ label: 'Tonight', entry: 'home' }, { label: 'Dusk', entry: 'dusk' }] }); await it.edit('jo', 'menu_foot', { menu_items: [{ label: 'About', entry: 'about' }] });
  await it.edit('ana', 'about', { page_template: 'front', poster: { asset: 'lamp', alt: 'A lamp' }, words: 'Kept, and not shown.' }); await it.edit('jo', 'home', { lead: 'Bring two coats.' });
  await it.edit('jo', 'site_details', { phone: '02 345' }); await it.edit('jo', 'site_design', { corners: 'round' }); const off = await it.person(null, 'ana', 'site_pages');
  const { jo, kit, sam, eve } = await everyone();
  assert.deepEqual(ids(jo), ['about', 'home', 'menu_foot', 'menu_main', 'site_design', 'site_details'], `${off} has no address`);
  assert.deepEqual(jo.names!.menu_items, { home: 'Tonight', about: 'About', dusk: 'Dusk' }); assert.deepEqual(has(jo, 'menu_main', 'menu_items')!.others, ['Ana']); assert.ok(has(kit, 'menu_main', 'menu_items') && !has(jo, 'about', 'words'));
  assert.ok(Object.hasOwn((await it.editor('sam').read('menu_main') as { draft: { body: Body } }).draft.body, 'menu_items'), 'Sam sees the draft of it');
  assert.ok(!has(sam, 'menu_main', 'menu_items') && !has(sam, 'menu_foot', 'menu_items') && !sam.records.menu_main && !sam.names!.menu_items && has(sam, 'about', 'poster')); assert.deepEqual(ids(eve), ['site_details']);
  assert.deepEqual(await it.freeze([it.change('menu_main', 'menu_items', has(jo, 'menu_main', 'menu_items')!.draft)], {}, 'sam'), { status: 'denied' });
});

/** What Jo or Kit asks the database in one call, and the answer. */
async function asked<T>(work: (people: ReturnType<typeof releases>) => Promise<T>, actor = 'jo') {
  let n = 0;
  const host = draftsHost(w.server, async () => {}), counting = { transact: <R>(run: (value: Value) => Promise<R>) => host.transact(value => run((...a) => { n++; return value(...a); })) };
  const said = await work(releases(counting, { actor, name: actor }, w.SITE, w.base));
  return { n, said };
}
let fresh: string[] = [], waiting: Difference[] = [];
const freezing = (ids: string[]) => asked(async people => { const r = await people.freeze({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), note: '', changes: waiting.filter(d => ids.includes(d.recordId) && d.fieldId !== 'room').map(d => w.change(d.recordId, d.fieldId, d.draft)) }); assert.equal(r.status, 'frozen', JSON.stringify(r)); return r; });

test('it takes as many questions for five hundred new exhibitions as for one, and an answer well inside the limit', async () => {
  const compared = () => asked(async people => (await people.compare({ destinationId: 'test' }))!), few = await compared();
  await w.admin.query(`DO $$ DECLARE made text; called text; BEGIN FOR i IN 1..500 LOOP
    called := gen_random_uuid(); made := create_draft('${w.SITE}', called);
    INSERT INTO draft_grants SELECT '${w.SITE}', called, actor, action, field FROM draft_grants WHERE site = '${w.SITE}' AND name = 'cellar' AND actor IN ('jo', 'ana', 'kit');
    PERFORM save_edit(made, 'ana', 'first', 0, (SELECT body FROM read_draft((SELECT draft FROM site_drafts WHERE site = '${w.SITE}' AND name = 'cellar'))) || jsonb_build_object('title', 'Number ' || i));
  END LOOP; END $$`);
  // As a minute after an import. many.test.ts says what is missing.
  await w.admin.query('ANALYZE drafts, edits, site_drafts, draft_fields, entry_collections, draft_grants');
  const many = await compared();
  assert.equal(many.said.differences.length, few.said.differences.length + 500 * 7);
  assert.equal(many.n, few.n);
  // That there is an answer says that it took under 7 seconds, because the database ends it then. It takes about 1.5, and field by field there never was one.
  // One copy of a hundred of them asks no more than a copy of one does, but for keeping its pages.
  waiting = many.said.differences;
  fresh = [...new Set(waiting.filter(d => d.draft === 'North').map(d => d.recordId))].filter(id => !['granite', 'rain', 'cellar'].includes(id));
  const [one, hundred] = [await freezing(fresh.slice(0, 1)), await freezing(fresh.slice(0, 100))];
  assert.equal(hundred.n - one.n, 99);
});

test('publishing a hundred pages asks as much as publishing three', async () => {
  const activated = async (ids: string[]) => {
    const c = await w.made((await freezing(ids)).said);
    assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });
    const { n, said } = await asked(people => people.activate(w.intent(c)), 'kit');
    assert.deepEqual(said, { status: 'applied' });
    return n;
  };
  assert.equal(await activated(fresh.slice(0, 1)), await activated(fresh.slice(1, 100)));
});

test('pictures that are too large for one answer together all go out, byte for byte', async () => {
  const large = [1, 2, 3].map(n => Buffer.alloc(5e6, n));
  for (const [n, bytes] of large.entries()) {
    await w.admin.query("INSERT INTO link_targets VALUES ($1, 'asset', $2, 'Large', $3)", [w.SITE, `large-${n}`, `data:image/png;base64,${bytes.toString('base64')}`]);
    for (const person of ['jo', 'ana', 'kit']) await w.admin.query("INSERT INTO link_grants VALUES ($1, 'asset', $2, $3)", [w.SITE, `large-${n}`, person]);
    await w.edit('jo', fresh[n]!, { cover: { asset: `large-${n}`, alt: 'Large.' } });
  }
  await w.publish(await w.made(await w.freeze(large.map((_, n) => w.change(fresh[n]!, 'cover', { asset: `large-${n}`, alt: 'Large.' })))));
  const site = w.base.delivery, { media } = await site.manifest((await site.live())!.bundle);
  for (const bytes of large) assert.ok((await site.file(media.find(m => m.file === sha256(bytes))!.file)).equals(bytes));
});
