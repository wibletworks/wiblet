import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { validatePlugins } from './internal/plugin/validate.mts';
import { request, notice } from './internal/plugin/providers.mts';

import { record } from './admission.mjs';

function snapshot(root) {
  const files = new Map();
  for (const name of readdirSync(root, { recursive: true })) {
    const path = root + '/' + name;
    const stat = lstatSync(path);
    if (stat.isDirectory()) continue;
    assert.ok(stat.isFile());
    files.set(name, readFileSync(path));
  }
  return files;
}

const forms = snapshot('plugins/forms'), provider = snapshot('plugins/resend');
const original = validatePlugins([forms, provider]);
assert.equal(original[0].digest, 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd');
const { input } = JSON.parse(forms.get('checks/notice.json'));
assert.deepEqual(input, notice);
const cases = JSON.parse(forms.get('checks/availability.json'));
const offered = JSON.parse(provider.get('plugin.json'));
const consumer = JSON.parse(forms.get('plugin.json'));
assert.equal(consumer.uses, undefined);

// A proposed consumer with its own new version and pin. Never grant undeclared rights to the original.
const { uses: service, major, ...purpose } = input;
const capability = { service, major };
const proposal = { ...consumer, version: '1.1.0', settings: { office: { type: 'email', required: true } },
  uses: [{ ...capability, ...purpose }] };
const candidate = new Map(forms).set('plugin.json', Buffer.from(JSON.stringify(proposal)));
const [buyer, seller] = validatePlugins([candidate, provider], original);
assert.notEqual(buyer.digest, original[0].digest);
assert.equal(seller.digest, 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8');
// Only import the reviewed, pinned rehearsal after the package comparison succeeds.
const { prepare } = await import('./plugins/resend/adapter.ts');
const consumerPin = { ...buyer, contract: proposal.contract };
const providerPin = { ...seller, contract: offered.contract };
const [{ sender, secret }] = offered.provides;

function submission(id, stage = 'test', ready = true, generation = 1) {
  const scope = { site: 'example', stage };
  const event = { ...scope, event: id, job: ({ dev: '10000000', test: '20000000', production: '30000000' })[stage] + '-0000-4000-8000-' +
    id.charCodeAt(0).toString(16).padStart(12, '0'), consumer: consumerPin };
  const active = { ...scope, installed: true, enabled: true };
  const binding = { ...scope, ...capability, generation, provider: providerPin };
  const registry = { ...scope, generation,
    registrations: [
      { ...active, pin: consumerPin, uses: proposal.uses },
      { ...active, pin: providerPin, enabled: ready, provides: offered.provides },
    ],
    bindings: [binding],
    ownerGrants: [{ ...binding, ...purpose, sender, secret, consumer: consumerPin, right: 'notify' }],
  };
  return { registry, event, authenticated: true, fresh: true, enabled: true, input,
    render: selected => render(selected, 'desk@example.invalid') };
}

// Only this trusted test driver knows the vendor. No plugin loader, HTTP client or credentials.
function render(selected, office) {
  assert.deepEqual(selected.provider, providerPin);
  return JSON.stringify(prepare(selected.stage, selected.job, {
    stage: selected.stage, approvedStage: selected.stage, consumer: selected.consumer.id,
    generation: selected.generation, sender: 'sender@example.invalid', office,
  }, selected.notice));
}

function dbFor(file, stage = 'test') {
  const db = new DatabaseSync(file);
  db.exec(readFileSync('trial.sql', 'utf8'));
  db.prepare('INSERT INTO trial_scope VALUES (1, ?, ?)').run('example', stage);
  db.close();
  return async (submission, inspect = () => {}) => {
    const db = new DatabaseSync(file);
    try {
      db.exec('BEGIN IMMEDIATE');
      const tx = { one(sql, ...args) {
        const statement = db.prepare(sql);
        const params = Object.fromEntries(args.map((v, i) => ['$' + (i + 1), v]));
        return statement.get(params);
      } };
      const outcome = await record(tx, submission);
      inspect(db);
      db.exec('COMMIT');
      return outcome;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    } finally {
      db.close();
    }
  };
}

test('all Forms availability cases survive database close and reopen between events', async () => {
  const accept = dbFor('cases.db');
  for (const row of cases) {
    const attempt = submission(row.event, row.stage, row.ready);
    attempt.enabled = row.approvedFor === row.stage;
    const result = await accept(attempt);
    assert.equal({ off: 'Alerts off', unavailable: 'Alerts unavailable', queued: 'Alert requested' }[result.status], row.status);
    assert.equal(result.intent, row.intent);
  }
  const db = new DatabaseSync('cases.db', { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT count(*) n FROM trial_entries').get().n, 4);
    const rows = db.prepare('SELECT * FROM trial_notices ORDER BY event').all();
    assert.deepEqual(rows.map(r => r.status), ['off', 'off', 'unavailable', 'queued']);
    assert.ok(rows.slice(0, 3).every(r => r.payload === null && !r.decision.includes('provider')));
    const queued = JSON.parse(rows[3].decision);
    const current = submission('D');
    assert.equal(rows[3].payload, current.render(request(current.registry, current.event, true, queued)));
    assert.equal(request(submission('D', 'test', true, 2).registry, current.event, true, queued), undefined);
    assert.equal(request(current.registry, current.event, false, queued), undefined);
  } finally { db.close(); }
});

test('missing route, revoked grant and wrong selection cannot produce a backlog', async () => {
  const accept = dbFor('route.db');
  for (const id of ['A', 'B', 'C', 'D']) {
    const first = submission(id);
    if (id === 'A') first.render = selected => render(selected, 'invalid');
    if (id === 'B') first.registry.ownerGrants = [];
    if (id === 'C') first.registry.bindings = [];
    if (id === 'D') first.registry.bindings.push(first.registry.bindings[0]);
    assert.deepEqual(await accept(first), { status: 'unavailable', intent: false });
    const replay = submission(id, 'test', true, 2);
    replay.render = () => assert.fail('never render an earlier event');
    assert.deepEqual(await accept(replay), { status: 'unavailable', intent: false });
  }
});

test('reject impersonation, cross-stage writes, altered notice and missing history without reserving IDs', async () => {
  const accept = dbFor('identity.db');
  const valid = submission('E');
  for (const bad of [{ ...valid, authenticated: false }, submission('E', 'production'),
    { ...valid, input: { ...input, to: 'visitor@example.invalid' } }, { ...valid, fresh: false }])
    await assert.rejects(accept(bad), /Inconsistent/);
  assert.equal((await accept(valid)).intent, true);
  await assert.rejects(accept({ ...valid, event: { ...valid.event, job: submission('F').event.job } }), /Inconsistent/);
  assert.equal((await accept({ ...valid, fresh: false })).intent, false);
});

test('transaction failure loses both writes and a lost reply cannot duplicate the committed request', async () => {
  const accept = dbFor('atomic.db');
  const valid = submission('G');
  await assert.rejects(accept(valid, () => { throw new Error('before commit'); }), /before commit/);
  await assert.rejects(accept({ ...valid, fresh: false }), /Inconsistent/);
  assert.equal((await accept(valid)).intent, true);
  assert.equal((await accept(valid)).intent, false);
  const db = new DatabaseSync('atomic.db', { readOnly: true });
  try { assert.equal(db.prepare('SELECT count(payload) n FROM trial_notices').get().n, 1); }
  finally { db.close(); }
});

test('unchanged Forms has no consumer role and approval cannot cross a stage or package update', async () => {
  const accept = dbFor('original.db');
  const originalEvent = submission('H');
  originalEvent.event.consumer = { ...original[0], contract: consumer.contract };
  originalEvent.registry.registrations.shift();
  originalEvent.render = () => assert.fail('original Forms has no notice role');
  assert.deepEqual(await accept(originalEvent), { status: 'unavailable', intent: false });
  await assert.rejects(accept(submission('H')), /Conflicting event/);
  assert.equal((await accept(submission('I'))).intent, true);

  for (const stage of ['production', 'dev']) {
    const other = dbFor(stage + '.db', stage);
    const entry = submission('I', stage);
    entry.registry.ownerGrants = submission('I').registry.ownerGrants;
    assert.deepEqual(await other(entry), { status: 'unavailable', intent: false });
    assert.deepEqual(await other(submission('I', stage)), { status: 'unavailable', intent: false });
  }
});

test('missing office remains unavailable after repair and restart', async () => {
  const accept = dbFor('missing.db');
  const first = submission('M');
  first.render = selected => render(selected, undefined);
  assert.deepEqual(await accept(first), { status: 'unavailable', intent: false });
  const repaired = submission('M', 'test', true, 2);
  repaired.render = () => assert.fail('a repaired mailbox must never backfill');
  assert.deepEqual(await accept(repaired, db => {
    assert.equal(db.prepare('SELECT count(payload) n FROM trial_notices').get().n, 0);
  }), { status: 'unavailable', intent: false });
  assert.equal((await accept(submission('N', 'test', true, 2))).intent, true);
});
