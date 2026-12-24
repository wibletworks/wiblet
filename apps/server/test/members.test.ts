import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentAccess } from '../src/agents.ts';
import { draftsHost } from '../src/database.ts';
import { admin, ARTIST, artist, as, asServer, body, change, exhibition, FIELDS, holding, one, pool, record, rows, save, waiting } from './structure-world.ts';

// What someone gets once an owner of a site gives them a job, in every entry there is and every one made later.
/** `own` owns it. `kit` has what a local command gives: the exhibition there is, and the right to make more. */
async function site(id: string) {
  await record(id);
  await admin.query("INSERT INTO site_owners VALUES ($1, 'own')", [id]);
  for (const person of ['own', 'kit']) await admin.query('SELECT let_create($1, $2)', [id, person]);
  await exhibition(id, 'tides', { own: FIELDS, kit: FIELDS });
  await exhibition(id, 'hers', { kit: FIELDS });
  return id;
}
const give = (id: string, who: string, ...jobs: string[]) => admin.query('SELECT give_jobs($1, $2, $3::text[], $4)', [id, who, jobs, 'own']);
const make = async (id: string, who: string, title: string, what?: string) => {
  const [how, name] = String(await asServer("SELECT create_once($1, $2, $3, nullif($4, ''))", id, who, title, what ?? '')).split(' ');
  assert.equal(how, 'new'); return name!;
};
/** Each entry someone can open, with the fields they may read there and those they may save. */
const holds = async (id: string, who: string) => Object.fromEntries(await rows(`SELECT name, string_agg(field, ' ' ORDER BY field) FILTER (WHERE action = 'read') || ' / ' || coalesce(string_agg(field, ' ' ORDER BY field) FILTER (WHERE action = 'save'), '')
  FROM draft_grants WHERE site = $1 AND actor = $2 GROUP BY name`, id, who));
const all = (id: string) => rows("SELECT 'g', to_jsonb(g)::text FROM draft_grants g WHERE site = $1 UNION ALL SELECT 'c', to_jsonb(c)::text FROM draft_creators c WHERE site = $1 UNION ALL SELECT 'o', to_jsonb(o)::text FROM site_owners o WHERE site = $1 ORDER BY 1, 2", id);
const ALL = [...FIELDS].sort().join(' ');

test('until an owner gives someone a job, an entry belongs to whoever made it, as before', async () => {
  const id = await site('before'), was = await all(id);
  assert.deepEqual(await rows('SELECT * FROM team($1)', id), []);
  const made = await make(id, 'kit', 'one');
  assert.deepEqual([(await holds(id, 'own'))[made], (await holds(id, 'kit'))[made]], [undefined, `${ALL} / ${ALL}`]);
  assert.equal((await all(id)).length, was.length + 2 * FIELDS.length);
});

test('an editor and a reviewer get what is shared, now and later, whoever makes it', async () => {
  const id = await site('jobs');
  await change(id, 'own', 'artist', ARTIST);
  await change(id, 'own', 'venue', { ...ARTIST, label: 'Venue', plural: 'Venues', keptBy: 'owners' });
  await change(id, 'own', 'fee', { ...ARTIST, label: 'Fee', plural: 'Fees', seenBy: 'owners', keptBy: 'owners' });
  await change(id, 'own', 'note', { make: 'field', collection: 'exhibition', base: 1, label: 'Note', type: 'text', shared: false });
  const [iris, yard, fee] = [await artist(id, 'own', 'Iris'), await artist(id, 'own', undefined, 'venue'), await artist(id, 'own', undefined, 'fee')];
  await admin.query("INSERT INTO link_targets VALUES ($1, 'asset', 'kite', 'Kite', 'data:image/svg+xml,x')", [id]);
  const name = await one("SELECT name_field FROM collections WHERE site = $1 AND id = 'artist'", id), venue = await one("SELECT name_field FROM collections WHERE site = $1 AND id = 'venue'", id);

  await give(id, 'ed', 'editor'); await give(id, 'rea', 'reviewer');
  assert.deepEqual(await holds(id, 'ed'), { tides: `${ALL} / ${ALL}`, hers: `${ALL} / ${ALL}`, [iris]: `${name} / ${name}`, [yard]: `${venue} / ` });
  assert.deepEqual(await holds(id, 'rea'), { tides: `${ALL} / `, hers: `${ALL} / `, [iris]: `${name} / `, [yard]: `${venue} / ` });
  assert.ok(!(fee in await holds(id, 'ed')));
  // The owner has everything from now on, what others had made until then too.
  assert.equal((await holds(id, 'own')).hers, `${[...FIELDS, 'note'].sort().join(' ')} / ${[...FIELDS, 'note'].sort().join(' ')}`);
  assert.deepEqual(await rows("SELECT actor FROM link_grants WHERE site = $1 AND id = 'kite' ORDER BY 1", id), [['ed'], ['own'], ['rea']]);

  for (const who of ['own', 'ed', 'kit']) {
    const made = await make(id, who, `by ${who}`);
    assert.deepEqual([(await holds(id, 'ed'))[made], (await holds(id, 'rea'))[made]], [`${ALL} / ${ALL}`, `${ALL} / `], who);
    assert.match(String((await holds(id, 'own'))[made]), /note.*note/);
  }
  const oona = await artist(id, 'ed', 'Oona'), secret = await artist(id, 'own', undefined, 'fee');
  assert.deepEqual([(await holds(id, 'rea'))[oona], (await holds(id, 'own'))[oona], (await holds(id, 'ed'))[secret]], [`${name} / `, `${name} / ${name}`, undefined]);
  for (const [who, what] of [['rea', ''], ['rea', 'artist'], ['ed', 'venue']] as const) assert.equal(await asServer("SELECT create_once($1, $2, 'no', nullif($3, ''))", id, who, what), null, `${who} ${what}`);

  // A field added later follows the same rule, because it goes by who has the entry's name.
  const room = await change(id, 'own', 'room', { make: 'field', collection: 'exhibition', base: 2, label: 'Room', type: 'text', shared: true });
  assert.deepEqual([(await body(id, 'tides', 'ed')).readOnly, (await body(id, 'tides', 'rea')).readOnly!.sort()], [[], [...FIELDS, room.field].sort()]);
  assert.deepEqual(await save(id, 'tides', 'rea', 'no', { title: 'Mine' }), { status: 'denied' });
  assert.equal((await save(id, 'tides', 'ed', 'yes', { cover: { asset: 'kite', alt: 'A kite.' } })).status, 'saved');
});

test('someone on a site with nothing in it yet sees what it is for', async () => {
  const id = 'new'; await record(id); await admin.query("INSERT INTO site_owners VALUES ($1, 'own')", [id]); await admin.query("SELECT let_create($1, 'own')", [id]);
  await change(id, 'own', 'fee', { ...ARTIST, label: 'Fee', plural: 'Fees', seenBy: 'owners', keptBy: 'owners' });
  await give(id, 'rea', 'reviewer');
  const seen = JSON.parse(await asServer('SELECT read_schema($1, $2)', id, 'rea'));
  assert.deepEqual(seen.collections.map((c: any) => [c.id, c.mayAdd, c.fields.length]), [['exhibition', false, FIELDS.length]]);
});

test('jobs change exactly what they should, and ending them leaves nothing but the name on what was written', async () => {
  const id = await site('ends');
  await change(id, 'own', 'note', { make: 'field', collection: 'exhibition', base: 1, label: 'Note', type: 'text', shared: false });
  await give(id, 'ed', 'owner');
  assert.match(String((await holds(id, 'ed')).tides), /note.*note/);
  assert.equal(await one('SELECT array_agg(jobs)::text FROM team($1)', id), '{{owner},{owner}}', 'the new owner and the one there was. Kit goes on as before');
  const agent = await agentAccess(draftsHost(pool, async () => {}), 'ed', id).issue({ client: 'Agent', draftId: 'tides', fields: ['title'] }) as { id: string };
  assert.equal((await save(id, 'tides', 'ed', 'a', { title: 'Tides' })).status, 'saved');
  await give(id, 'ed', 'editor');
  assert.deepEqual([await holds(id, 'ed'), await one("SELECT count(*)::int FROM site_owners WHERE site = $1 AND actor = 'ed'", id)], [{ tides: `${ALL} / ${ALL}`, hers: `${ALL} / ${ALL}` }, 0]);
  assert.ok(!(await one("SELECT 'note' = ANY (granted) FROM draft_creators WHERE site = $1 AND actor = 'ed'", id)));
  await give(id, 'ed', 'editor', 'reviewer');
  assert.deepEqual(await holds(id, 'ed'), { tides: `${ALL} / ${ALL}`, hers: `${ALL} / ${ALL}` });
  // Someone from before joins the team, and what they were lent for a while no longer ends.
  await admin.query("UPDATE draft_grants SET expires_at = '2030-01-01' WHERE site = $1 AND actor = 'kit'", [id]);
  await give(id, 'kit', 'reviewer');
  assert.deepEqual([await holds(id, 'kit'), await one("SELECT count(*)::int FROM draft_grants WHERE site = $1 AND actor = 'kit' AND expires_at IS NOT NULL", id)], [{ tides: `${ALL} / `, hers: `${ALL} / ` }, 0]);

  await give(id, 'ed');
  assert.equal(await one(`SELECT (SELECT count(*) FROM draft_grants WHERE site = $1 AND actor = 'ed') + (SELECT count(*) FROM link_grants WHERE site = $1 AND actor = 'ed') + (SELECT count(*) FROM draft_creators WHERE site = $1 AND actor = 'ed')
    + (SELECT count(*) FROM team($1) WHERE actor = 'ed') + (SELECT count(*) FROM delegations WHERE actor = $2 AND expires_at > clock_timestamp())`, id, agent.id), '0');
  assert.deepEqual(await rows('SELECT who, what FROM delegation_events WHERE actor = $1 ORDER BY id', agent.id), [['ed', 'issued'], ['own', 'ended']]);
  assert.equal(await one("SELECT e.actor FROM edits e JOIN site_drafts m USING (draft) WHERE m.site = $1 AND e.operation = 'a'", id), 'ed');
  assert.deepEqual(await save(id, 'tides', 'own', 'b', { title: 'Low water' }).then(r => r.status), 'saved');
  await assert.rejects(give(id, agent.id, 'editor'), /an agent has no job/);
});

test('an entry or a picture made beside someone who joins or leaves is theirs or not, never half', async () => {
  const id = await site('races');
  const making = await holding(t => t.query("SELECT create_entry($1, 'own', NULL)", [id])), joining = give(id, 'ed', 'editor');
  await waiting(); await making.end(); await joining;
  assert.equal(Object.keys(await holds(id, 'ed')).length, 3, 'the one being made too');
  const joins = await holding(t => t.query("SELECT give_jobs($1, 'rea', '{reviewer}', 'own')", [id])), made = make(id, 'kit', 'late');
  await waiting(); await joins.end();
  const late = await made; assert.equal((await holds(id, 'rea'))[late], `${ALL} / `);
  const leaves = await holding(t => t.query("SELECT give_jobs($1, 'ed', '{}', 'own')", [id])), after = make(id, 'own', 'after');
  const picture = admin.query("INSERT INTO link_targets VALUES ($1, 'asset', 'late', 'Late', 'data:image/svg+xml,x')", [id]).then(() => admin.query("SELECT share_target($1, 'asset', 'late')", [id]));
  await waiting(2); await leaves.end(); await after; await picture;
  assert.deepEqual([await holds(id, 'ed'), await rows('SELECT actor FROM link_grants WHERE site = $1 ORDER BY 1', id)], [{}, [['kit'], ['own'], ['rea']]], 'kit makes entries since before there were jobs');
  // A save under way ends first. One that waits finds that the right is gone.
  const page = await body(id, 'tides', 'kit'), taking = await holding(t => t.query("SELECT give_jobs($1, 'kit', '{reviewer}', 'own')", [id]));
  const typed = as('kit', id).save({ draftId: 'tides', operationId: 'late', baseRevision: page.revision, body: { ...page.body, title: 'Typed' } });
  await waiting(); await taking.end();
  assert.deepEqual(await typed, { status: 'denied' });
});

test('the server’s login can’t give anyone a job', async () => {
  for (const sql of ["SELECT give_jobs('races', 'x', '{editor}', 'own')", "SELECT share_target('races', 'asset', 'late')", "SELECT share_entry('races', 'tides')", "INSERT INTO members VALUES ('races', 'x', '{editor}')", 'SELECT * FROM members'])
    await assert.rejects(pool.query(sql), /permission denied/, sql);
});
