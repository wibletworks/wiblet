import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';
import type { Host } from '../../../internal/persistence/gateway.ts';
import { queueDatabase } from '../attention-fixture/database.mts';
import { importNotice } from '../src/attention-host/bridge.ts';
import { reviewRoute } from '../src/attention-host/route.ts';
import type { Action } from '../src/attention/queue.ts';
import { authenticatorSchema, enrolmentSchema } from '../src/authenticator.ts';
import { adminPool, draftsPool, identityPool, type DatabaseSettings } from '../src/database.ts';
import type { Session } from '../src/identity.ts';
import { establish } from '../src/installation.ts';
import { reviewAuthority, type Caller, type ReviewGrantRequest } from '../src/review-authority.ts';
import { bare } from './installation-kit.ts';

// Two real PostgreSQL databases with their own logins and locks: management, and a Test stage made by the Bridge's own code.
// Real session rows and agent keys, invented people. No sign-in screen, no network, and nothing is mounted.
const all: Action[] = ['status', 'request', 'acknowledge', 'handled'];
const id = (name: string) => name.padEnd(32, 'x');
const [owner, other, ada, kit, visitor] = ['owner', 'other', 'ada', 'kit', 'visitor'].map(id) as [string, string, string, string, string];
let site: string, installation: string, reviewsAt: string, admin: Pool, pool: Pool, identity: Pool, test_: Awaited<ReturnType<typeof queueDatabase>>, management: string, settings: DatabaseSettings;
let boss: Session, reviews: ReturnType<typeof reviewAuthority>, restart: () => typeof reviews, stage: { name: string; epoch: string };
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
/** Wraps the desk's transactions, to stop or lose one at an exact point. */
let around: (run: () => Promise<unknown>) => Promise<unknown> = run => run(), beforeCommit = async () => {};

before(async () => {
  test_ = await queueDatabase();
  const probe = await test_.stage.receive(), pin = test_.stage.pin(probe);
  site = pin.target.site; stage = { name: pin.name, epoch: pin.epoch }; installation = pin.target.installation; reviewsAt = pin.target.destination;
  const made = { ...await bare(), id: installation };
  settings = made.database; management = settings.database;
  await establish(made);
  admin = adminPool(made.database); pool = draftsPool(made.database); identity = identityPool(made.database);
  await identity.query(enrolmentSchema);
  for (const who of [owner, other, ada, kit, visitor]) {
    await admin.query(`INSERT INTO identity."user"(id,name,email,"emailVerified","createdAt","updatedAt",wiblet_totp) VALUES ($1,$1,$1||'@example.invalid',true,now(),now(),true)`, [who]);
    await admin.query("INSERT INTO identity.wiblet_authenticator(actor,sealed,spent) VALUES ($1,'synthetic',0)", [who]);
  }
  await identity.query(authenticatorSchema);
  await admin.query("INSERT INTO installation.sites(id,name,digest,schema,template) VALUES ($1,'Studio',$2,'{}','export {}')", [site, 'e'.repeat(64)]);
  for (const who of [owner, other]) await admin.query('INSERT INTO drafts.site_owners(site,actor) VALUES ($1,$2)', [site, who]);
  for (const who of [ada, kit]) await admin.query("INSERT INTO drafts.members(site,actor,jobs) VALUES ($1,$2,'{editor}')", [site, who]);
  await admin.query(readFileSync(new URL('../src/review-authority.sql', import.meta.url), 'utf8'));
  const desk: Host = { transact: async run => await around(() => test_.desk.host.transact(async value => { const said = await run(value); await beforeCommit(); return said; })) as never };
  restart = () => reviewAuthority({ management: pool, desk, authority: test_.authority.host, scope: { installation, workspace: 'local', site, destination: pin.target.destination } });
  reviews = restart();
  boss = await signIn(owner);
});
after(async () => { await Promise.all([admin, pool, identity].map(p => p?.end())); await test_?.stop(); });

async function signIn(actor: string, strict = true): Promise<Session> {
  const made = randomUUID();
  await admin.query(`INSERT INTO identity.session(id,"userId",token,"expiresAt","createdAt","updatedAt",wiblet_mfa) VALUES ($1,$2,$1,now()+interval '1 hour',now(),now(),$3)`, [made, actor, strict]);
  return { id: made, actor, name: actor };
}
/** An agent this owner let in, with its key. */
async function agent(sponsor: string) {
  const key = randomUUID(), { rows } = await admin.query("INSERT INTO drafts.delegations(site,sponsor,client,expires_at) VALUES ($1,$2,'Synthetic','infinity') RETURNING actor", [site, sponsor]);
  await admin.query('INSERT INTO drafts.agent_tokens(actor,hash) VALUES ($1,$2)', [rows[0].actor, sha(key)]);
  return { agent: rows[0].actor as string, proof: sha(key) };
}
const give = (actor: string, more: Partial<ReviewGrantRequest> = {}, by = boss) => reviews.grant(by, { actor, rights: all, resources: null, hours: 1, ...more });
/** A job the Bridge's own recorder left unknown, imported under the name that management gave it. */
async function uncertain() {
  const saved = await test_.stage.receive(), pin = test_.stage.pin(saved), resource = await reviews.resourceOf(saved.receipt);
  await test_.stage.send(saved.job, false);
  assert.equal(await importNotice(test_.importer.host, async () => ({ ...pin, target: { ...pin.target, resource } })), true);
  return resource;
}
const status = (who: Caller, resource: string) => Promise.resolve(reviews.desk(who).review(resource)?.('status', {}) ?? null);
const press = (who: Caller, resource: string, action: Action, version: number, request = randomUUID()) => reviews.desk(who).review(resource)!(action, { resource, version, request });
const refused = async (who: Caller, resource: string, why: string) => {
  assert.equal(await status(who, resource), null, why);
  assert.equal(await reviews.desk(who).list(), null, why);
};
const versions = async (resource: string) => (await test_.db.query('SELECT count(*)::int AS n FROM attention.attention_review WHERE ticket=$1',
  [sha(JSON.stringify([installation, 'local', site, 'test', reviewsAt, resource]))])).rows[0].n as number;
/** Takes access away as shared account and people code will have to: the change and its fence in one transaction. Gives the fence's name. */
async function takeAway(what: string, change: (run: (sql: string, values: unknown[]) => Promise<any>) => Promise<unknown>, id: string = randomUUID()) {
  const client = await admin.connect();
  try {
    await client.query('BEGIN'); await change((sql, values) => client.query(sql, values));
    await client.query('SELECT installation.fence_reviews($1,$2)', [id, what]); await client.query('COMMIT');
    return id;
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
const pending = async () => (await reviews.records(boss)).pending.map(p => p.what);
const requests = async (resource: string) => (await reviews.records(boss)).requests.filter(r => r.resource === resource).map(r => [r.action, r.saved]);

test('nobody has anything until an owner gives it, and only an owner who passed the authenticator can', async () => {
  const session = await signIn(ada), asked: ReviewGrantRequest = { actor: ada, rights: all, resources: null, hours: 1 };
  await assert.rejects(reviews.grant(boss, asked), /Unavailable/, 'no stage yet');
  await assert.rejects(reviews.pair(session, stage), /Unavailable/);
  assert.deepEqual(await reviews.confirm(await takeAway('person', async () => {})), { confirmed: true }, 'nothing to wait for before reviews were ever started');
  assert.deepEqual(await reviews.pair(boss, { ...stage, epoch: '99' }), { confirmed: false }, 'not the stage that is there');
  assert.deepEqual(await reviews.pair(boss, stage), { confirmed: true });
  const resource = await uncertain();
  await refused({ session }, resource, 'no grant');
  for (const [who, more, why] of [[session, {}, 'not an owner'], [await signIn(owner, false), {}, 'no authenticator'], [{ ...boss, id: randomUUID() }, {}, 'signed out'],
    [boss, { actor: visitor }, 'no access to the site'], [boss, { rights: ['request'] }, 'cannot look'], [boss, { rights: ['status', 'send'] }, 'no such right'],
    [boss, { hours: 721 }, 'too long'], [boss, { resources: undefined }, 'every review only when it says null'], [boss, { resources: [] }, 'nothing'], [boss, { resources: [randomUUID()] }, 'no such review']] as [Session, object, string][])
    await assert.rejects(reviews.grant(who, { ...asked, ...more }), Error, why);
  await assert.rejects(reviews.records(session), /Unavailable/);
  assert.deepEqual((await reviews.records(boss)).grants, []);
  assert.equal((await give(ada)).confirmed, true);
  assert.equal((await status({ session }, resource))?.phase, 'open');
  await refused({ session: await signIn(ada, false) }, resource, 'a session without the authenticator');
});

test('each grant covers its own rights and reviews, through the real route, and every decision is on record first', async () => {
  const mine = await uncertain(), theirs = await uncertain(), session = await signIn(kit), who = { session };
  await give(kit, { rights: ['status', 'request'], resources: [mine] });
  const route = reviewRoute('https://workbench.invalid', async () => reviews.desk(who));
  const ask = async (path: string, body: object) => (await route(new Request('https://workbench.invalid/api/reviews/' + path, { method: 'POST',
    headers: { origin: 'https://workbench.invalid', 'content-type': 'application/json' }, body: JSON.stringify(body) })))!.json() as Promise<any>;
  assert.deepEqual((await ask('list', {})).reviews.map((r: any) => r.resource), [mine]);
  assert.equal((await ask('status', { resource: theirs })).status, 'unavailable');
  const command = { resource: mine, version: 1, request: randomUUID() };
  assert.equal((await ask('acknowledge', command)).status, 'unavailable', 'not given');
  assert.deepEqual(await requests(mine), [], 'and never asked of the Test database');
  assert.equal((await ask('request', command)).review.phase, 'requested');
  assert.equal((await ask('request', command)).review.version, 2, 'the same request is one decision');
  assert.deepEqual(await requests(mine), [['request', true]]);
  assert.equal(await press(who, mine, 'request', 1), null, 'stale');
  assert.deepEqual(await requests(mine), [['request', false], ['request', true]]);
  assert.equal(await versions(mine), 2);
  const kept = (await admin.query('SELECT to_jsonb(r)::text AS row FROM installation.review_requests r')).rows.map(r => r.row).join();
  assert.equal(kept.includes(session.id), false, 'the session itself is not kept');
});

test('one named person takes overdue reviews, and stops being that with their grant', async () => {
  const { id: before } = await give(kit, { rights: ['status', 'acknowledge'] });
  await assert.rejects(reviews.nameDuty(boss, kit), /Unavailable/, 'could not finish one');
  await reviews.end(boss, before);
  await assert.rejects(reviews.nameDuty(boss, kit), /Unavailable/, 'has nothing');
  const { id } = await give(kit);
  await assert.rejects(reviews.nameDuty(await signIn(kit), kit), /Unavailable/);
  assert.deepEqual(await reviews.nameDuty(boss, kit), { confirmed: true });
  assert.equal((await reviews.records(boss)).duty, kit);
  await reviews.end(boss, id); await reviews.end(boss, id);
  assert.equal((await reviews.records(boss)).duty, null);
  await give(kit);
  assert.equal((await reviews.records(boss)).duty, null, 'a new grant does not bring it back');
});

test('an agent answers to the owner who let it in, and never has more than that owner has here now', async () => {
  const resource = await uncertain(), robot = await agent(owner), theirs = await agent(other);
  await assert.rejects(give(theirs.agent), /Unavailable/, 'another owner’s agent');
  await give(robot.agent, { rights: ['status', 'request', 'handled'] });
  await refused(robot, resource, 'its owner has no grant');
  const { id } = await give(owner, { rights: ['status', 'request'] });
  assert.deepEqual((await status(robot, resource))?.next, ['request']);
  await refused({ ...robot, proof: sha('another') }, resource, 'another key');
  await refused({ session: { id: boss.id, actor: robot.agent, name: '' } }, resource, 'no session');
  assert.equal((await press(robot, resource, 'request', 1))?.phase, 'requested');
  const last = (await reviews.records(boss)).requests[0]!;
  assert.deepEqual([last.actor, last.sponsor, last.saved], [robot.agent, owner, true]);
  await assert.rejects(reviews.nameDuty(boss, robot.agent), /Unavailable/, 'never the duty owner');
  await reviews.end(boss, id);
  await refused(robot, resource, 'the owner’s own grant ended');
  await give(owner);
  assert.ok(await status(robot, resource));
  await admin.query('SELECT drafts.end_agent($1,$2,$3)', [site, owner, robot.agent]);
  await refused(robot, resource, 'the agent was ended');
});

test('losing access, or the owner who gave it, ends a grant for good', async () => {
  const resource = await uncertain(), who = { session: await signIn(kit) };
  const asOther = await signIn(other);
  await give(kit, {}, asOther);
  assert.ok(await status(who, resource));
  await admin.query('UPDATE drafts.site_owners SET credentials_epoch=DEFAULT WHERE actor=$1', [other]);
  await refused(who, resource, 'that owner’s sign-in was replaced');
  await give(kit);
  assert.ok(await status(who, resource));
  const change = (jobs: string[], was: string[]) => pool.query('SELECT installation.change_people($1,$2,$3,$4,NULL)::text AS said', [site, owner, randomUUID(), { do: 'change', person: kit, was, jobs }]);
  assert.equal(JSON.parse((await change(['reviewer'], ['editor'])).rows[0].said).status, 'saved');
  assert.equal(JSON.parse((await change(['editor'], ['reviewer'])).rows[0].said).status, 'saved');
  await refused(who, resource, 'the same access as before, given again');
  assert.equal((await reviews.records(boss)).grants.find(g => g.actor === kit)!.works, false);
});

test('a decision under way is finished before a withdrawal answers, and none comes after it', async () => {
  const session = await signIn(ada), who = { session };
  for (let turn = 0; turn < 8; turn++) {
    const { id } = await give(ada), resource = await uncertain();
    const pressing = press(who, resource, 'request', 1);
    await delay(turn * 4);
    assert.equal((await reviews.end(boss, id)).confirmed, true);
    const then = await versions(resource), saved = !!await pressing;
    assert.equal(then, saved ? 2 : 1);
    assert.equal(await press(who, resource, 'request', 1), null);
    assert.equal(await versions(resource), then);
  }
});

/** Stops a decision right before its commit and cuts its management connection, so that management no longer holds anybody back. Then makes
 * a change that takes the rights away, which has to wait for that decision before it answers. */
async function cutThen(who: Caller, resource: string, change: () => Promise<{ confirmed: boolean }>, stands: () => Promise<boolean>) {
  let arrive = () => {}, go = () => {};
  const there = new Promise<void>(ok => { arrive = ok; }), gate = new Promise<void>(ok => { go = ok; });
  beforeCommit = async () => { arrive(); await gate; };
  try {
    const pressing = press(who, resource, 'request', 1);
    await there;
    assert.ok((await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND usename='wiblet_drafts' AND state LIKE 'idle in transaction%'", [management])).rowCount);
    let answered = false;
    const changing = change().then(said => { answered = true; return said; });
    await delay(400);
    assert.equal(await stands(), true, 'saved in management');
    assert.equal(answered, false, 'but not answered yet');
    go();
    assert.deepEqual(await changing, { confirmed: true });
    assert.equal(await versions(resource), 2, 'it was saved before the change answered');
    assert.equal(await pressing, null, 'the person is told to look again');
  } finally { go(); beforeCommit = async () => {}; }
  await refused(who, resource, 'taken away');
  assert.equal(await press(who, resource, 'acknowledge', 2), null);
  assert.equal(await versions(resource), 2, 'and nothing after it');
}

test('even when the management connection is lost at the last moment, a withdrawal waits for what was under way', async () => {
  const { id } = await give(ada), resource = await uncertain(), who = { session: await signIn(ada) };
  await cutThen(who, resource, () => reviews.end(boss, id), async () => (await admin.query('SELECT ended FROM installation.review_grants WHERE id=$1', [id])).rows[0].ended !== null);
  assert.deepEqual(await requests(resource), [['request', null]], 'nobody knows yet');
  await assert.rejects(reviews.settle(await signIn(ada)), /Unavailable/);
  assert.equal(await reviews.settle(boss), 0);
  assert.deepEqual(await requests(resource), [['request', true]]);
});

test('a request looked up as not saved before its turn is never saved later', async () => {
  await give(ada);
  const resource = await uncertain(), who = { session: await signIn(ada) }, connect = pool.connect;
  const real = connect.bind(pool) as () => Promise<unknown>;
  let arrive = () => {}, go = () => {}, turns = 0;
  const there = new Promise<void>(ok => { arrive = ok; }), gate = new Promise<void>(ok => { go = ok; });
  // The first is for the record, the second for the decision. An owner gets in between.
  pool.connect = (async () => { if (++turns === 2) { arrive(); await gate; } return real(); }) as never;
  try {
    const request = randomUUID(), pressing = press(who, resource, 'request', 1, request);
    await there;
    assert.equal(await reviews.settle(boss), 0);
    assert.deepEqual(await requests(resource), [['request', false]]);
    go();
    assert.equal(await pressing, null);
    assert.equal(await versions(resource), 1, 'as its record says');
    assert.equal(await press(who, resource, 'request', 1, request), null, 'nor by asking the same again');
  } finally { go(); pool.connect = connect; }
  assert.equal((await press(who, resource, 'request', 1))?.phase, 'requested', 'a new request works');
  assert.deepEqual(await requests(resource), [['request', true], ['request', false]]);
});

test('so does removing a person, ending a session or an agent, and a new sign-in for the owner who gave it, once each confirms', async () => {
  const gone = async (sql: string, values: string[]) => (await admin.query(sql, values)).rowCount === 0;
  const then = (...change: Parameters<typeof takeAway>) => async () => reviews.confirm(await takeAway(...change));
  await give(ada);
  const session = await signIn(ada);
  await cutThen({ session }, await uncertain(), then('session', run => run('DELETE FROM identity.session WHERE id=$1', [session.id])), () => gone('SELECT FROM identity.session WHERE id=$1', [session.id]));

  await give(owner);
  const robot = await agent(owner);
  await give(robot.agent);
  await cutThen(robot, await uncertain(), then('agent', run => run('SELECT drafts.end_agent($1,$2,$3)', [site, owner, robot.agent])), () => gone('SELECT FROM drafts.delegations WHERE actor=$1 AND expires_at>now()', [robot.agent]));

  await give(kit, {}, await signIn(other));
  const { credentials_epoch: was } = (await admin.query('SELECT credentials_epoch FROM drafts.site_owners WHERE actor=$1', [other])).rows[0];
  await cutThen({ session: await signIn(kit) }, await uncertain(), then('owner', run => run('UPDATE drafts.site_owners SET credentials_epoch=DEFAULT WHERE actor=$1', [other])),
    () => gone('SELECT FROM drafts.site_owners WHERE actor=$1 AND credentials_epoch=$2', [other, was]));

  await give(kit);
  await cutThen({ session: await signIn(kit) }, await uncertain(), then('person', async run => {
    const said = (await run('SELECT installation.change_people($1,$2,$3,$4,NULL)::text AS said', [site, owner, randomUUID(), { do: 'remove', person: kit }])).rows[0].said;
    assert.equal(JSON.parse(said).status, 'saved');
  }), async () => !await gone("SELECT FROM drafts.access_events WHERE about=$1 AND what='removed'", [kit]));
  assert.deepEqual(await pending(), []);
});

test('a server that stops before a removal is confirmed finds it again, and nobody reviews until it is', async () => {
  await give(ada); await give(owner);
  const session = await signIn(ada), resource = await uncertain(), next = await uncertain();
  let arrive = () => {}, go = () => {};
  const there = new Promise<void>(ok => { arrive = ok; }), gate = new Promise<void>(ok => { go = ok; });
  beforeCommit = async () => { beforeCommit = async () => {}; arrive(); await gate; };
  try {
    const pressing = press({ session }, resource, 'request', 1);
    await there;
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND usename='wiblet_drafts' AND state LIKE 'idle in transaction%'", [management]);
    const change = await takeAway('session', run => run('DELETE FROM identity.session WHERE id=$1', [session.id]));
    // The server stops here: nothing in it remembers the change. Another one starts, and somebody else presses first.
    reviews = restart();
    assert.deepEqual(await pending(), ['session'], 'an owner sees that it isn’t confirmed');
    let answered = false;
    const theirs = press({ session: boss }, next, 'request', 1).then(said => { answered = true; return said; });
    await delay(400);
    assert.deepEqual([answered, await versions(next)], [false, 1], 'it waits for the decision from before');
    go();
    assert.equal((await theirs)?.phase, 'requested');
    assert.equal(await pressing, null);
    assert.equal(await versions(resource), 2, 'which was saved once');
    assert.deepEqual(await pending(), []);
    assert.deepEqual(await reviews.confirm(change), { confirmed: true });
    assert.equal(await versions(resource), 2, 'confirming never makes the decision again');
  } finally { go(); beforeCommit = async () => {}; }
});

test('while a removal can’t be confirmed it stays pending and everyone is refused, and only what was saved is ever confirmed', async () => {
  await give(owner);
  const resource = await uncertain(), who = { session: boss }, gone = await signIn(ada);
  await test_.db.query('REVOKE EXECUTE ON FUNCTION attention.raise_authority FROM attention_authority');
  let change: string;
  try {
    change = await takeAway('session', run => run('DELETE FROM identity.session WHERE id=$1', [gone.id]));
    for (let turn = 0; turn < 2; turn++) assert.deepEqual(await reviews.confirm(change), { confirmed: false });
    reviews = restart();
    assert.equal(await press(who, resource, 'request', 1), null);
    await refused(who, resource, 'nobody can review');
    assert.equal(await versions(resource), 1);
    assert.deepEqual(await pending(), ['session']);
  } finally { await test_.db.query('GRANT EXECUTE ON FUNCTION attention.raise_authority TO attention_authority'); }
  assert.deepEqual(await restart().confirm(), { confirmed: true }, 'as at startup');
  assert.deepEqual(await reviews.confirm(change), { confirmed: true });
  assert.deepEqual(await pending(), []);
  assert.equal((await press(who, resource, 'request', 1))?.phase, 'requested');

  const never = randomUUID(), still = await signIn(ada);
  await assert.rejects(takeAway('session', async run => { await run('DELETE FROM identity.session WHERE id=$1', [still.id]); throw Error('stopped'); }, never), /stopped/);
  assert.deepEqual(await reviews.confirm(never), { confirmed: false }, 'it never happened');
  await assert.rejects(takeAway('session', run => run('DELETE FROM identity.session WHERE id=$1', [still.id]), change), { code: '23505' }, 'an old name for a new change');
  assert.equal((await admin.query('SELECT FROM identity.session WHERE id=$1', [still.id])).rowCount, 1, 'which undid that change');
  await identity.query("SELECT installation.fence_reviews($1,'session')", [never]);
  await assert.rejects(identity.query("SELECT installation.confirm_review_fences('{}','[]')"), { code: '42501' }, 'the sign-in login can’t confirm');
  assert.deepEqual(await reviews.confirm(never), { confirmed: true });
});

test('a connection lost before the last check saves nothing', async () => {
  await give(ada);
  const resource = await uncertain(), who = { session: await signIn(ada) };
  around = async run => { around = again => again(); await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND usename='wiblet_drafts' AND state LIKE 'idle in transaction%'", [management]); return run(); };
  assert.equal(await press(who, resource, 'request', 1), null);
  assert.equal(await versions(resource), 1);
  assert.equal(await reviews.settle(boss), 0);
  assert.deepEqual(await requests(resource), [['request', false]]);
});

test('a lost answer is looked up at once, and the job is never touched', async () => {
  await give(ada);
  const resource = await uncertain(), who = { session: await signIn(ada) };
  around = async run => { around = again => again(); await run(); throw Error('The answer was lost'); };
  assert.equal(await press(who, resource, 'request', 1), null);
  assert.deepEqual(await requests(resource), [['request', true]]);
  assert.deepEqual([(await status(who, resource))?.phase, (await status(who, resource))?.delivery], ['requested', 'unverified']);
  assert.equal((await test_.db.query("SELECT count(*)::int AS n FROM job_trial.jobs WHERE state='unknown' AND tries<>1")).rows[0].n, 0);
});

test('a Test database that can’t be reached keeps a withdrawal, and says that it isn’t confirmed', async () => {
  const { id } = await give(ada), resource = await uncertain(), who = { session: await signIn(ada) };
  await test_.db.query('REVOKE EXECUTE ON FUNCTION attention.raise_authority FROM attention_authority');
  try {
    assert.deepEqual(await reviews.end(boss, id), { confirmed: false });
    assert.deepEqual(await pending(), ['ended']);
    await refused(who, resource, 'ended all the same');
  } finally { await test_.db.query('GRANT EXECUTE ON FUNCTION attention.raise_authority TO attention_authority'); }
  assert.deepEqual(await reviews.confirm(), { confirmed: true });
});

test('no login can go around it, and no record can be changed', async () => {
  for (const sql of ['SELECT * FROM installation.review_grants', 'UPDATE installation.review_queues SET epoch=1', 'DELETE FROM installation.review_ledger',
    "SELECT installation.note_review(gen_random_uuid(),'ended','x','y')", "SELECT installation.review_owner('x','y','z')"]) await assert.rejects(pool.query(sql), { code: '42501' }, sql);
  for (const table of ['ledger', 'cases', 'duty', 'requests', 'outcomes', 'fences', 'confirmations']) await assert.rejects(admin.query(`DELETE FROM installation.review_${table}`), /are kept/, table);
  await assert.rejects(admin.query("UPDATE installation.review_grants SET expires=expires+interval '1 day'"), /can only be ended/);
  await assert.rejects(test_.db.query('UPDATE attention.authority SET epoch=epoch-1'), /only goes forward/);
  const partial = { name: stage.name, bridge: stage.epoch }; // the right stage, but not what its last decision was
  assert.equal((await test_.db.query('SELECT attention.right_stage($1) AS said', [partial])).rows[0].said, false);
  assert.equal((await test_.db.query('SELECT attention.right_stage($1) AS said', [{ ...partial, last: null }])).rows[0].said, true);
  for (const sql of ['SELECT * FROM attention.authority', "SELECT attention.raise_authority('{}')", "SELECT attention.settle_request('{}','','')"]) for (const login of [test_.desk, test_.importer])
    await assert.rejects(login.pool.query(sql), { code: '42501' }, sql);
  for (const sql of ['SELECT * FROM attention.authority', 'SELECT record FROM attention.attention_review', 'SELECT 1 FROM job_trial.jobs', "SELECT attention.hold_authority('{}')"])
    await assert.rejects(test_.authority.pool.query(sql), { code: '42501' }, sql);
});

/** A real copy of one database as it is now. The function it gives puts that copy back in its place. */
async function backUp(name: string) {
  const root = adminPool({ ...settings, database: 'postgres' }), copy = name + '_copy';
  const alone = () => root.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1', [name]);
  root.on('error', () => {});
  await root.query('SET statement_timeout=0'); await alone(); await root.query(`CREATE DATABASE ${copy} TEMPLATE ${name}`);
  return async () => { await alone(); await root.query(`DROP DATABASE ${name} WITH (FORCE)`); await root.query(`ALTER DATABASE ${copy} RENAME TO ${name}`); await root.end(); };
}

test('a Test database put back to before a decision stays closed until an owner pairs it again', async () => {
  await give(ada);
  const lost = await uncertain(), who = { session: await signIn(ada) };
  assert.ok(await status(who, lost));
  const restore = await backUp('wiblet_test');
  assert.equal((await press(who, lost, 'request', 1))?.phase, 'requested');
  await restore();
  await refused(who, lost, 'the decision is gone');
  assert.equal((await give(ada)).confirmed, false);
  assert.deepEqual(await reviews.pair(boss, stage), { confirmed: true });
  await refused(who, lost, 'every grant ended');
  await give(ada);
  assert.equal((await status(who, lost))?.phase, 'open');
  assert.deepEqual(await requests(lost), [['request', true]], 'what was decided stays on record');
});

test('a management database put back to before a withdrawal can’t bring the grant back', async () => {
  const { id } = await give(ada), who = { session: await signIn(ada) }, resource = (await reviews.desk(who).list())![0]!.resource;
  const restore = await backUp(management);
  assert.equal((await reviews.end(boss, id)).confirmed, true);
  await restore();
  assert.equal((await reviews.records(boss)).grants.some(g => g.id === id), true, 'it is back in the older copy');
  await refused(who, resource, 'the Test database has seen its end');
  for (let turn = 0; turn < 3; turn++) assert.equal((await give(ada)).confirmed, false, 'nor by counting past it');
  assert.equal((await reviews.pair(boss, stage)).confirmed, false);
  await refused(who, resource, 'still closed');
});
