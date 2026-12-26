import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { adminPool, draftsPool, setUp } from '../src/database.ts';
import { addFixture, DRAFT, SITE } from '../src/fixture.ts';
import { compose, fixtureLogin, localState, startDatabase } from '../src/local.ts';

// What the server's limited login can make the database do for agents. The people here are only names.
const dir = fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url));
const state = await localState(dir);
const database = { ...state.database, database: `issue_${Date.now()}` };
let admin: Pool, pool: Pool;
before(async () => {
  startDatabase(state);
  const root = adminPool(state.database);
  await root.query(`CREATE DATABASE ${database.database}`); await root.end();
  await setUp(database, state.secret);
  await addFixture(database, state.secret, fixtureLogin(dir));
  admin = adminPool(database); pool = draftsPool(database);
  await admin.query("INSERT INTO site_owners VALUES ($1, 'own'), ($1, 'own2'), ('elsewhere', 'far')", [SITE]);
  await grant('own', ['title', 'summary', 'artist']); await grant('ed', ['title', 'summary', 'artist']);
  await admin.query("INSERT INTO link_grants VALUES ($1, 'artist', 'alex-lee', 'own')", [SITE]);
});
after(async () => { await pool?.end(); await admin?.end(); compose(state, 'stop', 'db'); });

const grant = (actor: string, fields: string[], actions = ['read', 'save']) =>
  admin.query('INSERT INTO draft_grants SELECT $1, $2, $3, action, field FROM unnest($4::text[]) action, unnest($5::text[]) field', [SITE, DRAFT, actor, actions, fields]);
const hash = () => createHash('sha256').update(randomBytes(32)).digest('hex');
const one = async (sql: string, values: unknown[], db = pool) => (await db.query({ text: sql, values, rowMode: 'array' })).rows[0]?.[0] as string | null;
const issue = (who: string, { site = SITE, draft = DRAFT, fields = ['title'], links = {}, hours = 24, proof = hash() }: { site?: string; draft?: string; fields?: string[]; links?: object; hours?: number; proof?: string } = {}) =>
  one('SELECT issue_agent($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::int, $8)', [site, who, 'Example agent', draft, JSON.stringify(fields), JSON.stringify(links), hours, proof]);
const end = (who: string, agent: string, site = SITE) => one('SELECT end_agent($1, $2, $3)', [site, who, agent]);
const proven = (proof: string, site = SITE) => one('SELECT prove_agent($1, $2)', [site, proof]);
const count = async (table: string) => Number(await one(`SELECT count(*) FROM ${table}`, [], admin));
const uuid = /^[0-9a-f-]{36}$/;

test('only an owner of that site issues, and all of it is stored or none', async () => {
  const before = [await count('delegations'), await count('agent_tokens'), await count('draft_grants'), await count('delegation_events')];
  // Editing everything is not owning, and owning another site is not owning this one.
  for (const who of ['ed', 'far', 'nobody']) assert.equal(await issue(who), 'denied', who);
  // An owner lends only what they may do themselves now. Hidden and absent get one answer.
  await grant('own', ['opens'], ['read']);
  for (const wrong of [{ fields: ['closes'] }, { fields: ['title', 'nothing'] }, { fields: ['opens'] }, { draft: 'nowhere' }, { fields: ['title', 'artist'], links: { artist: ['sam-ray'] } },
    { fields: ['artist'], links: { artist: ['nowhere'] } }, { fields: ['title'], links: { artist: ['alex-lee'] } }, { fields: ['title'], links: { title: ['alex-lee'] } }]) assert.equal(await issue('own', wrong), 'denied', JSON.stringify(wrong));
  for (const wrong of [{ hours: 0 }, { hours: 721 }, { hours: -1 }, { fields: [] }, { proof: 'short' }]) assert.equal(await issue('own', wrong), 'invalid', JSON.stringify(wrong));
  assert.deepEqual([await count('delegations'), await count('agent_tokens'), await count('draft_grants') - 1, await count('delegation_events')], before);

  const proof = hash(), agent = await issue('own', { fields: ['title', 'artist'], links: { artist: ['alex-lee'] }, proof });
  assert.match(agent!, uuid);
  assert.equal(await proven(proof), `${agent} live`);
  assert.deepEqual((await admin.query('SELECT action, field FROM draft_grants WHERE actor = $1 ORDER BY 1, 2', [agent])).rows.map(r => `${r.action} ${r.field}`), ['read artist', 'read title', 'save artist', 'save title']);
  assert.deepEqual((await admin.query('SELECT sponsor, extract(epoch FROM expires_at - created_at)::int AS lasts FROM delegations WHERE actor = $1', [agent])).rows, [{ sponsor: 'own', lasts: 24 * 3600 }]);
  // An agent can't own a site, even if someone writes it down.
  await admin.query('INSERT INTO site_owners VALUES ($1, $2)', [SITE, agent]);
  assert.equal(await issue(agent!), 'denied');
  await assert.rejects(issue('own', { proof }), { code: '23505' });
});

test('an owner or the delegator ends an agent, at once and for good', async () => {
  const proof = hash(), agent = (await issue('own', { proof }))!;
  // Someone who may not end it can't tell it from one that isn't there.
  for (const who of ['ed', 'far', 'nobody', agent]) assert.equal(await end(who, agent), 'denied', who);
  assert.equal(await end('own', 'nothing'), 'denied');
  assert.equal(await end('far', agent, 'elsewhere'), 'denied');
  assert.equal(await proven(proof), `${agent} live`);
  assert.equal(await end('own2', agent), 'ended');
  assert.equal(await proven(proof), `${agent} ended`);
  assert.equal(await end('own', agent), 'ended'); // Asked again after a lost reply.
  assert.deepEqual((await admin.query('SELECT who, what FROM delegation_events WHERE actor = $1 ORDER BY id', [agent])).rows, [{ who: 'own', what: 'issued' }, { who: 'own2', what: 'ended' }]);
  // The delegator can still end it after losing the site.
  const second = hash(), later = (await issue('own2', { proof: second, fields: ['title'] }));
  assert.equal(later, 'denied', 'owning a site grants no field on it');
  await grant('own2', ['title']);
  const mine = (await issue('own2', { proof: second }))!;
  await admin.query("DELETE FROM site_owners WHERE actor = 'own2'");
  assert.equal(await issue('own2'), 'denied');
  assert.equal(await end('own2', mine), 'ended');
});

test('ending waits for a save of that agent already under way, and nothing lands after it', { timeout: 30_000 }, async () => {
  const agent = (await issue('own'))!, save = 'SELECT save_field($1, $2, $3, $4, $5::bigint, $6, $7::jsonb)';
  const base = Number(await one('SELECT coalesce(max(revision), 0) FROM edits', [], admin));
  const saving = await pool.connect();
  try {
    await saving.query('BEGIN');
    assert.equal(await one(save, [SITE, DRAFT, agent, 'under-way', base, 'title', '"Under way"'], saving as unknown as Pool), String(base + 1));
    let done = false;
    const ending = end('own', agent).then(said => { done = true; return said; });
    for (let i = 0; ; i++) {
      if (Number(await one("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%end_agent%'", [], admin))) break;
      assert.ok(i < 200, 'ending did not wait'); await delay(20);
    }
    assert.equal(done, false);
    await saving.query('COMMIT');
    assert.equal(await ending, 'ended');
  } finally { await saving.query('ROLLBACK'); saving.release(); }
  assert.equal(await one(save, [SITE, DRAFT, agent, 'after', base + 1, 'title', '"After"']), 'denied');
  assert.deepEqual((await admin.query('SELECT operation FROM edits WHERE actor = $1', [agent])).rows, [{ operation: 'under-way' }]);
});

test('proof is one exact hash on one site, and time ends it', async () => {
  const proof = hash(), agent = (await issue('own', { proof, hours: 720 }))!;
  for (const wrong of [hash(), proof.toUpperCase(), proof.slice(0, -1), '', agent]) assert.equal(await proven(wrong), null, wrong);
  assert.equal(await proven(proof, 'elsewhere'), null);
  await admin.query("UPDATE delegations SET expires_at = clock_timestamp() + interval '300 milliseconds' WHERE actor = $1", [agent]);
  assert.equal(await proven(proof), `${agent} live`);
  await delay(350);
  assert.equal(await proven(proof), `${agent} ended`);
});

test('unknown proofs are counted by the minute, not one row each', async () => {
  for (let n = 0; n < 5; n++) await one('SELECT count_unproven($1)', [SITE]);
  const { rows } = await admin.query('SELECT site, tries FROM unproven_agents');
  assert.ok(rows.length <= 2); assert.equal(rows.reduce((n, r) => n + Number(r.tries), 0), 5);
});

test('the list shows an owner every agent on the site, others only what they lent, and nobody a hash', async () => {
  const proof = hash(), agent = (await issue('own', { proof }))!;
  const seen = async (who: string, site = SITE) => JSON.parse((await one('SELECT list_agents($1, $2)', [site, who]))!) as any[];
  const mine = (await seen('own')).find(a => a.id === agent);
  assert.deepEqual(Object.keys(mine).sort(), ['client', 'ended', 'expiresAt', 'id', 'yours']);
  assert.deepEqual([mine.client, mine.ended, mine.yours], ['Example agent', false, true]);
  assert.ok((await seen('own2')).every(a => a.yours), 'no longer an owner');
  assert.deepEqual([await seen('ed'), await seen('own', 'elsewhere'), await seen('far', 'elsewhere')], [[], [], []]);
  assert.ok(!JSON.stringify(await seen('own')).includes(proof));
});

test('the server’s login reaches none of this except through those questions', async () => {
  for (const sql of ['SELECT * FROM site_owners', "INSERT INTO site_owners VALUES ('a','b')", 'SELECT * FROM agent_tokens', "INSERT INTO agent_tokens VALUES ('a','b')", 'DELETE FROM agent_tokens',
    'SELECT * FROM agent_replacements', 'DELETE FROM agent_replacements', 'SELECT * FROM credential_events', 'DELETE FROM credential_events',
    'SELECT * FROM delegation_events', 'DELETE FROM delegation_events', 'SELECT * FROM unproven_agents', 'UPDATE unproven_agents SET tries = 0']) {
    await assert.rejects(pool.query(sql), { code: '42501' }, sql);
  }
  // RESTRICT checks the replacement foreign key before any truncate trigger fires.
  await assert.rejects(admin.query('TRUNCATE agent_tokens'), {
    code: '0A000', detail: /Table "agent_replacements" references "agent_tokens"/,
  });
  for (const sql of [
    'UPDATE agent_tokens SET hash = repeat($$a$$, 64)', 'DELETE FROM agent_tokens', 'TRUNCATE agent_tokens CASCADE',
    'UPDATE agent_replacements SET hash = repeat($$a$$, 64)', 'DELETE FROM agent_replacements', 'TRUNCATE agent_replacements',
    'UPDATE credential_events SET caller = $$x$$', 'DELETE FROM credential_events', 'TRUNCATE credential_events',
    'UPDATE delegation_events SET who = $$x$$', 'DELETE FROM delegation_events', 'TRUNCATE delegation_events',
  ]) await assert.rejects(admin.query(sql), { code: 'P0001', message: /cannot change/ }, sql);
});

test('owner descendants retain the human root, parent and earliest deadline across renewal and revocation', async () => {
  const create = async (issuer: string, hours: number, owner = true) => {
    const client = await pool.connect();
    const proof = hash();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('wiblet.issuing_agent', $1, true)", [issuer]);
      const scope = { whole: true, collections: [], entries: [], private: owner, activity: owner, saves: owner, adds: owner,
        ...(owner ? { preset: 'owner-v1' } : {}) };
      const id = (await client.query("SELECT let_in($1,'own','Example',$2::jsonb,$3::int,$4) AS id",
        [SITE,JSON.stringify(scope),hours,proof])).rows[0].id as string;
      assert.match(id, uuid);
      await client.query('COMMIT');
      return { id, proof };
    } finally { client.release(true); }
  };
  const root = await create('', 1), child = await create(root.id, 0), grandchild = await create(child.id, 0, false);
  const visible = async (id: string) => (await admin.query(
    'SELECT sponsor,issuer,expires_at::text AS deadline,own_until::text AS requested FROM delegations WHERE actor=$1',[id])).rows[0];
  const chain = async (actor: string, who = 'own') => {
    const raw = await one('SELECT held_owner_chain($1,$2,$3)', [SITE,who,actor]);
    return raw && JSON.parse(raw);
  };
  const initial = await chain(child.id);
  assert.deepEqual(initial.links.map((l: { agent: string }) => l.agent), [root.id,child.id]);
  assert.equal(initial.links[0].expires, initial.links[1].expires);
  assert.equal(await chain(child.id, 'own2'), null);
  assert.equal(await chain(grandchild.id), null);
  const before = await visible(root.id);
  assert.deepEqual(await visible(child.id), { sponsor: 'own', issuer: root.id, deadline: before.deadline, requested: 'infinity' });
  assert.deepEqual(await visible(grandchild.id), { sponsor: 'own', issuer: child.id, deadline: before.deadline, requested: 'infinity' });
  await assert.rejects(create(grandchild.id, 1), /inactive issuing authority/);
  assert.equal(await one("SELECT renew_agent($1,'own',$2,24)", [SITE,root.id]), 'renewed');
  const after = await visible(root.id);
  assert.notEqual(after.deadline, before.deadline);
  assert.equal((await visible(grandchild.id)).deadline, after.deadline);
  assert.equal(await end('own', child.id), 'ended');
  assert.equal(await chain(child.id), null);
  assert.equal(await proven(grandchild.proof), grandchild.id + ' ended');
  assert.equal(await proven(root.proof), root.id + ' live');
  assert.equal(await one("SELECT renew_agent($1,'own',$2,48)", [SITE,root.id]), 'renewed');
  assert.equal(await proven(child.proof), child.id + ' ended');
  await assert.rejects(create(child.id, 1), /inactive issuing authority/);
  const next = await create(root.id, 0);
  await end('own', root.id);
  assert.equal(await proven(next.proof), next.id + ' ended');
  const fresh = await create('', 0);
  assert.equal(await proven(next.proof), next.id + ' ended');
  assert.equal(await proven(fresh.proof), fresh.id + ' live');
  const protectedChild = await create(fresh.id, 0, false);
  const independent = await issue('own');
  await admin.query("SELECT drafts.end_owner_keys($1,'own','own')", [SITE]);
  assert.equal(await proven(fresh.proof), fresh.id + ' ended');
  assert.equal(await proven(protectedChild.proof), protectedChild.id + ' ended');
  assert.equal(await one('SELECT expires_at > clock_timestamp() FROM delegations WHERE actor=$1', [independent]), 't');
  assert.equal(await chain(fresh.id), null);
  const replacement = await create('', 0);
  const current = await chain(replacement.id);
  assert.equal(current.owner, initial.owner);
  assert.notEqual(current.credentials, initial.credentials);
  assert.equal(current.links[0].expires, 'never');
  await admin.query("DELETE FROM site_owners WHERE site=$1 AND actor='own'", [SITE]);
  await admin.query("INSERT INTO site_owners(site,actor) VALUES ($1,'own')", [SITE]);
  assert.equal(await chain(replacement.id), null);
  assert.equal(await proven(replacement.proof), replacement.id + ' ended');
  const nextTenure = await create('', 1);
  assert.notEqual((await chain(nextTenure.id)).owner, current.owner);
  await end('own', nextTenure.id);
  await end('own', independent!);
});

test('rotation preserves live descendants, refuses another root and invalidates only the replaced proof', async () => {
  const scope = JSON.stringify({ preset: 'owner-v1', whole: true, collections: [], entries: [],
    saves: true, adds: true, private: true, activity: true });
  await admin.query("INSERT INTO site_owners(site, actor) VALUES ($1,'rotation-a'),($1,'rotation-b')",[SITE]);
  async function grantFor(who: string, parent = '') {
    const client = await pool.connect(), proof = hash();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('wiblet.issuing_agent',$1,true)", [parent]);
      const id = (await client.query('SELECT let_in($1,$2,$3,$4::jsonb,0,$5) AS id',
        [SITE,who,'Rotation test',scope,proof])).rows[0].id as string;
      assert.match(id,uuid);
      await client.query('COMMIT');
      return { id, proof };
    } finally { client.release(true); }
  }
  const a = await grantFor('rotation-a'), b = await grantFor('rotation-b');
  const child = await grantFor('rotation-a',a.id);
  const rotate = (human: string, caller: string, target: string, replacement: string, expected = '0', op = 'step') =>
    one('SELECT replace_agent_token($1,$2,$3,$4,$5::bigint,$6,$7)',[SITE,human,caller,target,expected,op,replacement]);
  assert.equal(await rotate('rotation-a','rotation-a',b.id,hash()),'denied');
  assert.equal(await rotate('rotation-b','rotation-b',a.id,hash()),'denied');
  assert.equal(await rotate('rotation-a',child.id,a.id,hash()),'denied');
  assert.equal(await rotate('rotation-a',b.id,child.id,hash()),'denied');
  const next = hash();
  assert.equal(await rotate('rotation-a','rotation-a',a.id,next),'rotated');
  assert.equal(await proven(a.proof),null);
  assert.equal(await proven(next),a.id+' live');
  assert.equal(await proven(child.proof),child.id+' live');
  assert.equal(await rotate('rotation-a','rotation-a',a.id,hash(),'0','new'),'repeated');
  assert.equal(await rotate('rotation-a','rotation-a',a.id,hash(),'1','step'),'repeated');
  const another = hash();
  assert.equal(await rotate('rotation-a',a.id,child.id,another),'rotated');
  assert.equal(await proven(child.proof),null);
  assert.equal(await proven(another),child.id+' live');
  const state = (await admin.query('SELECT sponsor,issuer,isfinite(expires_at) AS finite FROM delegations WHERE actor=$1',[child.id])).rows[0];
  assert.deepEqual(state,{ sponsor: 'rotation-a', issuer: a.id, finite: false });
  assert.equal(await end('rotation-b',a.id),'ended');
  assert.equal(await proven(next),a.id+' ended');
  assert.equal(await proven(another),child.id+' ended');
  assert.equal(await rotate('rotation-a','rotation-a',a.id,hash(),'1','again'),'denied');
  assert.equal(await end('rotation-b',b.id),'ended');
  await assert.rejects(pool.query('SELECT * FROM agent_replacements'), /permission denied/);
  await assert.rejects(admin.query('DELETE FROM agent_replacements'), /cannot change/);
});
