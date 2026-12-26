import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { externalKeyPlan, externalKeyWarning, personalLifecycle, type PersonalDriver } from '../../../internal/bridge/personal-lifecycle.ts';
import { personalHost, decisionBytes } from '../../../internal/bridge/personal-host.ts';
import { rehearsePersonal } from '../../../internal/bridge/personal-rehearsal.ts';
import { fingerprint, personalRegistry, reviewWire, scopeOf, type Proposal } from '../../../internal/bridge/personal-review.ts';

const example = JSON.parse(readFileSync(new URL('../../../tools/personal-bridge-example.json', import.meta.url), 'utf8'));
function fixture() {
  const owner = generateKeyPairSync('ed25519'), developer = generateKeyPairSync('ed25519'), device = generateKeyPairSync('ed25519');
  const proposal: Proposal = { format: 1, request: { ...example.request, deviceSha256: fingerprint(device.publicKey) },
    owner: 'lake', ownerSha256: fingerprint(owner.publicKey), developerSha256: fingerprint(developer.publicKey), expiresAt: 200 };
  const binding = { scope: scopeOf(proposal.request), owner: proposal.owner, ownerKey: owner.publicKey,
    developerKey: developer.publicKey, deviceKey: device.publicKey, deadline: 250 };
  const now = { value: 100 }, registry = personalRegistry(() => now.value);
  registry.register(binding);
  const ask = (p = proposal) => reviewWire('request', p, developer.privateKey, device.privateKey);
  const status = reviewWire('status', proposal, developer.privateKey, device.privateKey);
  const approve = reviewWire('approve', proposal, owner.privateKey);
  const revoke = reviewWire('revoke', proposal, owner.privateKey);
  return { ...registry, binding, proposal, ask, status, approve, revoke, now, developer, device, owner };
}

test('one receipt across human review, retries and terminal revocation', () => {
  const { human, ask, approve, revoke, status, proposal } = fixture();
  assert.equal(human(approve).ok, false);
  const pending = human(ask());
  assert.ok(pending.ok && pending.state === 'pending' && !pending.canPair);
  assert.deepEqual(human(ask()), pending);
  assert.equal(human(ask({ ...proposal, expiresAt: 201 })).ok, false);
  for (const wire of [approve, approve, status, ask()]) assert.deepEqual(human(wire), { ...pending, state: 'approved' });
  for (const wire of [revoke, status, ask()]) assert.deepEqual(human(wire), { ...pending, state: 'revoked' });
  assert.equal(human(approve).ok, false);
});

test('canonical exact records need both current signatures', () => {
  const { human, ask, proposal, developer, owner, device } = fixture();
  const wire = ask();
  for (const bad of [wire + ' ', wire.replace('"stage":', '"stage":"test","stage":'),
    wire.replace('"request":', '"unknown":1,"request":'), wire.replace('192.168.50.2', '192.168.50.3'),
    wire.replace('"action":"request"', '"action":"status"'),
    reviewWire('request', proposal, developer.privateKey), reviewWire('request', proposal, developer.privateKey, owner.privateKey),
    reviewWire('request', proposal, owner.privateKey, device.privateKey), ask({ ...proposal, expiresAt: 251 }),
    ask({ ...proposal, owner: 'different' }), ask({ ...proposal, ownerSha256: '0'.repeat(64) })]) {
    assert.equal(human(bad).ok, false);
  }
  for (const change of [{ stage: 'test' }, { stage: 'production' }, { environment: 'dev-f00d' },
    { privateBridgeOrigin: 'http://10.0.0.1' }, { site: 'different' }, { epoch: 2 }, { developer: 'other' }]) {
    assert.equal(human(ask({ ...proposal, request: Object.assign({}, proposal.request, change) })).ok, false);
  }
  assert.ok(human(wire).ok);
  assert.equal(human(reviewWire('approve', proposal, developer.privateKey)).ok, false);
});

test('disable, epoch change and expiry invalidate old messages', () => {
  const { human, ask, status, binding, disable, register, proposal, approve } = fixture();
  assert.ok(human(ask()).ok);
  disable(binding.scope);
  for (const wire of [ask(), status, approve]) assert.equal(human(wire).ok, false);
  assert.throws(() => register(binding));
  const scope = { ...binding.scope, epoch: 2 };
  assert.throws(() => register({ ...binding, scope, ownerKey: binding.developerKey }));
  register({ ...binding, scope });
  assert.equal(human(ask()).ok, false);
  assert.ok(human(ask({ ...proposal, request: { ...proposal.request, epoch: 2 } })).ok);
  assert.equal(human(approve).ok, false);
  const timed = fixture();
  assert.ok(timed.human(timed.ask()).ok);
  timed.now.value = 200;
  assert.equal(timed.human(timed.approve).ok, false);
  timed.now.value = 199;
  assert.equal(timed.human(timed.status).ok, false);
});

test('agents need an explicit operation and exact personal environment', () => {
  const { agent, binding, ask, approve, revoke, status, register, proposal, human } = fixture();
  const grant = { scope: binding.scope, operation: 'personal.request' } as const;
  assert.equal(agent(ask()).ok, false);
  assert.ok(agent(ask(), grant).ok);
  for (const wire of [status, approve, revoke]) assert.equal(agent(wire, grant).ok, false);
  assert.deepEqual(agent(status, { ...grant, operation: 'personal.status' }), human(status));
  const scope = { ...binding.scope, environment: 'dev-aaaa' };
  register({ ...binding, scope });
  const other = ask({ ...proposal, request: { ...proposal.request, ...scope } });
  assert.equal(agent(other, grant).ok, false);
  assert.ok(agent(other, { ...grant, scope }).ok);
  assert.ok(human(approve).ok);
  assert.notDeepEqual(human(other), human(status));
});

test('terminal proof requires an explicit decision and never pairs', () => {
  const cli = fileURLToPath(new URL('../../../tools/personal-review.mts', import.meta.url));
  for (const [input, state] of [['approve', 'approved'], ['revoke', 'revoked'], ['yes', '']] as const) {
    const child = spawnSync(process.execPath, [cli], { input: input + '\n', encoding: 'utf8' });
    assert.equal(child.status, state ? 0 : 2);
    const rows = child.stdout.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(rows[0].pending.state, 'pending');
    if (!state) assert.equal(rows.length, 1);
    else assert.deepEqual(rows[1].status, { ...rows[0].pending, state, canPair: false });
  }
});

test('disposable exercise checks scope, independent names and withdrawal at release', async () => {
  const f = fixture(), clock = () => f.now.value;
  const pending = f.human(f.ask());
  assert.ok(pending.ok);
  let reads = 0;
  const current = async (receipt: string) => { reads++; return receipt === pending.receipt; };
  const run = (p = f.proposal, wire = f.status) => rehearsePersonal(p, wire, f, current, clock);
  assert.equal((await run()).ok, false);
  assert.equal((await run(f.proposal, f.approve)).ok, false);
  assert.deepEqual(f.human(f.status), pending);
  assert.ok(f.human(f.approve).ok);
  for (const change of [{ stage: 'test' }, { stage: 'prod' }, { environment: 'dev-ffff' }, { epoch: 2 },
    { environment: 'dev' }, { stages: ['dev','test'] }, { buildSha256: '0'.repeat(64) }]) {
    assert.equal((await run({ ...f.proposal, request: Object.assign({}, f.proposal.request, change) })).ok, false);
  }
  assert.equal(reads, 0);
  const a = await run();
  assert.ok(a.ok && a.state === 'removed' && !a.canPair);
  assert.equal(reads, 2);
  const other = { ...f.proposal, request: { ...f.proposal.request, environment: 'dev-ffff' } };
  f.register({ ...f.binding, scope: scopeOf(other.request) });
  const next = f.human(f.ask(other));
  assert.ok(next.ok && f.human(reviewWire('approve', other, f.owner.privateKey)).ok);
  const b = await rehearsePersonal(other, reviewWire('status', other, f.developer.privateKey, f.device.privateKey),
    f, async digest => digest === next.receipt, clock);
  assert.ok(b.ok && a.volume !== b.volume && a.credentials !== b.credentials && a.runtime !== b.runtime);
  let checked = 0;
  const changed = await rehearsePersonal(f.proposal, f.status, f, async () => {
    if (++checked === 2) f.human(f.revoke);
    return true;
  }, clock);
  assert.equal(checked, 2);
  assert.equal(changed.ok, false);
  assert.equal((await run()).ok, false);
});

test('explicit terminal exercise reports cleanup without issuing a pairing credential', () => {
  const cli = fileURLToPath(new URL('../../../tools/personal-review.mts', import.meta.url));
  for (const input of ['approve', 'revoke']) {
    const child = spawnSync(process.execPath, [cli, '--exercise'], { input: input + '\n', encoding: 'utf8' });
    assert.equal(child.status, 0);
    const [first, last] = child.stdout.trim().split('\n').map(line => JSON.parse(line));
    if (input === 'approve') {
      assert.equal(last.exercise.state, 'removed');
      assert.equal(last.exercise.receipt, first.pending.receipt);
      assert.equal(last.exercise.canPair, false);
    } else assert.equal(last.exercise, undefined);
  }
});

test('final clock withdrawal cannot publish a successful cleanup receipt', async () => {
  const f = fixture();
  assert.ok(f.human(f.ask()).ok && f.human(f.approve).ok);
  let samples = 0;
  const result = await rehearsePersonal(f.proposal, f.status, f, async () => true, () => {
    if (++samples === 5) f.human(f.revoke);
    return 100;
  });
  assert.equal(samples, 5);
  const status = f.human(f.status);
  assert.ok(status.ok && status.state === 'revoked');
  assert.deepEqual(result, { format: 1, ok: false, canPair: false, error: 'denied' });
});

test('a registration disabled or replaced during the registry clock cannot release stale status', () => {
  for (const change of ['disable', 'replace', 'expire']) {
    const f = fixture();
    let interrupt = false;
    const registry = personalRegistry(() => {
      if (interrupt) {
        interrupt = false;
        if (change === 'disable') registry.disable(f.binding.scope);
        if (change === 'replace') registry.register({ ...f.binding, scope: { ...f.binding.scope, epoch: 2 } });
        if (change === 'expire') {
          f.now.value = 201;
          registry.human(f.status);
          f.now.value = 100;
        }
      }
      return f.now.value;
    });
    registry.register(f.binding);
    assert.ok(registry.human(f.ask()).ok && registry.human(f.approve).ok);
    interrupt = true;
    assert.equal(registry.human(f.status).ok, false);
    assert.equal(registry.human(f.status).ok, false);
  }
});

function prepared() {
  const f = fixture();
  const pins = { management: 'c'.repeat(64), bridge: 'd'.repeat(64) };
  const binding = 'e'.repeat(64);
  const host = personalHost(f.binding, binding, pins, () => f.now.value);
  const pending = host.request(f.ask());
  assert.ok(pending.ok);
  const m = pending.manifest;
  const proof = (role: 'owner' | 'developer' | 'device', manifest = m) =>
    sign(null, decisionBytes(role, manifest), f[role].privateKey).toString('base64url');
  const approval = canonical({ step: 'owner', signature: proof('owner') });
  const confirmation = canonical({ step: 'developer', signature: proof('developer'), deviceSignature: proof('device') });
  return { ...f, host, pins, m, proof, approval, confirmation };
}

test('host binds both pins and requires the owner, developer and distinct device before inactive staging', () => {
  const { host, pins, binding, m, proof, approval, confirmation, approve, status, revoke, ask, proposal } = prepared();
  for (const stage of ['test', 'production', 'shared']) {
    assert.equal(host.request(ask({ ...proposal, request: Object.assign({}, proposal.request, { stage }) })).ok, false);
  }
  assert.throws(() => personalHost(binding, m.binding, { ...pins, bridge: pins.management }));
  assert.throws(() => personalHost(binding, m.binding, { ...pins, bridge: m.scope.deviceSha256 }));
  assert.equal(host.confirm(status, confirmation).ok, false);
  const changed = { ...m, tls: { ...m.tls, spkiSha256: { ...pins, bridge: 'f'.repeat(64) } } };
  assert.equal(host.approve(approve, canonical({ step: 'owner', signature: proof('owner', changed) })).ok, false);
  assert.equal(host.approve(revoke, approval).ok, false);
  assert.ok(host.approve(approve, approval).ok);
  for (const bad of [approval, confirmation.replace('{', '{"step":"developer",'),
    canonical({ step: 'developer', signature: proof('developer'), deviceSignature: proof('developer') }),
    canonical({ step: 'developer', signature: proof('developer'), deviceSignature: proof('device', changed) })]) {
    assert.equal(host.confirm(status, bad).ok, false);
  }
  assert.equal(host.confirm(ask(), confirmation).ok, false);
  const staged = host.confirm(status, confirmation);
  assert.ok(staged.ok && staged.plan.stage === 'dev' && !staged.active && !staged.canPair);
  assert.equal(staged.decision, sha256(canonical(m)));
  assert.equal(host.withdraw(approve).ok, false);
  assert.ok(host.withdraw(revoke).ok);
  assert.equal(host.confirm(status, confirmation).ok, false);
  assert.equal(host.approve(approve, approval).ok, false);
});

test('loss of host admission and expiry survive retries with genuine signatures', () => {
  for (const disabled of [true, false]) {
    const f = prepared();
    assert.ok(f.host.approve(f.approve, f.approval).ok);
    if (disabled) f.host.disable();
    else f.now.value = f.proposal.expiresAt;
    assert.equal(f.host.confirm(f.status, f.confirmation).ok, false);
    f.now.value = 100;
    assert.equal(f.host.confirm(f.status, f.confirmation).ok, false);
  }
});

test('public review command requires a separate decision-bound confirmation and refuses overrides', async () => {
  const cli = fileURLToPath(new URL('../../../tools/personal-review.mts', import.meta.url));
  for (const choice of ['confirm', 'revoke', 'wrong']) {
    const child = spawn(process.execPath, [cli, '--confirm'], { timeout: 5000 });
    const closed = once(child, 'close');
    const rows = [];
    for await (const line of createInterface({ input: child.stdout })) {
      const value = JSON.parse(line);
      rows.push(value);
      if (value.pending) child.stdin.write('approve\n');
      if (value.state === 'owner_recorded') {
        assert.equal(value.decision, sha256(canonical(rows[0].pending.manifest)));
        child.stdin.end((choice === 'confirm' ? 'confirm ' + value.decision.slice(0, 12) : choice) + '\n');
      }
    }
    assert.deepEqual(await closed, [choice === 'wrong' ? 2 : 0, null]);
    assert.equal(rows.at(-1).state, choice === 'confirm' ? 'staged' : choice === 'revoke' ? 'revoked' : 'owner_recorded');
    assert.equal(rows.at(-1).canPair, false);
    assert.equal(rows.at(-1).active, false);
  }
  assert.equal(spawnSync(process.execPath, [cli, '--confirm', '--stage=production'], { input: '', timeout: 5000 }).status, 2);
});

function local() {
  const f = prepared();
  const approved = f.host.approve(f.approve, f.approval);
  assert.ok(approved.ok);
  const { decision } = approved;
  const controls = { port: 5001, paired: 0, opened: 0, closed: 0, lost: false, drift: false, unavailable: false,
    revoke: false, badClose: false, pause: async () => {} };
  const identity = '7'.repeat(64);
  const driver: PersonalDriver = {
    admitted(target) {
      const result = f.host.confirm(f.status, f.confirmation);
      return !controls.lost && result.ok && target.decision === result.decision;
    },
    async pair(target) {
      assert.ok(Object.isFrozen(target) && target.stage === 'dev' && target.effects === 'capture');
      assert.equal(target.listen, '127.0.0.1');
      controls.paired++;
      await controls.pause();
      return identity;
    },
    async open(target, database, current) {
      assert.equal(database, identity);
      assert.equal(target.decision, decision);
      assert.ok(current());
      controls.opened++;
      if (controls.unavailable) throw Error('private failure');
      return { get port() { return controls.port; }, database: controls.drift ? '8'.repeat(64) : identity,
        async healthy() {
          if (controls.revoke) f.host.withdraw(f.revoke);
          return true;
        },
        async close() {
          controls.closed++;
          if (controls.badClose) throw Error('private failure');
        } };
    },
  };
  const controller = personalLifecycle(f.proposal, f.m, decision, driver, () => f.now.value);
  const selected = ['--stage', 'dev', '--environment', f.m.scope.environment];
  const start = () => controller.cli(['start', '--bridge', ...selected]);
  const command = (op: string) => controller.cli([op, ...selected]);
  return { f, controller, controls, start, command, selected, driver, decision };
}

test('explicit local CLI target pairs once, stops, reconnects to retained data and closes on withdrawal', async () => {
  const { start, command, controls, f } = local();
  assert.deepEqual(await command('reconnect'), { ok: false, error: 'invalid_transition' });
  const running = await start();
  assert.ok(running.ok && running.preview === 'http://127.0.0.1:5001' && running.fixtures === 'synthetic');
  assert.equal((await start()).ok, false);
  assert.deepEqual(await command('status'), running);
  const stopped = await command('stop');
  assert.ok(stopped.ok && stopped.state === 'stopped' && !stopped.preview);
  assert.deepEqual(await command('reconnect'), running);
  assert.ok(f.host.withdraw(f.revoke).ok);
  assert.equal((await command('status')).ok, false);
  assert.equal((await command('reconnect')).ok, false);
  assert.deepEqual([controls.paired, controls.opened, controls.closed], [1, 2, 2]);
});

test('explicit selection rejects shared stages, duplicate flags, different builds, personal IDs and key overrides', async () => {
  const { selected, controller, controls, f, driver, decision } = local();
  const [, , , id] = selected;
  for (const flags of [[], ['--environment', id!], [...selected, '--stage', 'dev'], [...selected, '--use-production-key'],
    ['--stage', 'dev', '--environment', 'dev-ffaa'], ...['test','production','shared','prod'].map(s => ['--stage',s,'--environment',id!])]) {
    assert.equal((await controller.cli(['start','--bridge',...flags])).ok, false);
  }
  const changed = { ...f.proposal, request: { ...f.proposal.request, buildSha256: 'a'.repeat(64) } };
  assert.throws(() => personalLifecycle(changed, f.m, decision, driver, () => 100));
  assert.equal(controls.paired, 0);
});

test('stop racing pairing cancels launch and a retained database is never replaced implicitly', async () => {
  const { controller, controls, start, command } = local();
  let release!: () => void;
  controls.pause = () => new Promise<void>(resolve => { release = resolve; });
  const pending = start();
  assert.deepEqual(await start(), { ok: false, error: 'busy' });
  await controller.disconnect();
  release();
  assert.equal((await pending).ok, false);
  assert.equal(controls.opened, 0);
  controls.unavailable = true;
  assert.deepEqual(await command('reconnect'), { ok: false, error: 'denied' });
  controls.unavailable = false;
  controls.drift = true;
  assert.equal((await command('reconnect')).ok, false);
  assert.equal(controls.closed, 1);
  assert.equal(controls.paired, 1);
});

test('final revocation, cleanup failure and expiry rollback never disclose a preview', async () => {
  const { f, controls, start, command } = local();
  controls.revoke = controls.badClose = true;
  assert.deepEqual(await start(), { ok: false, error: 'cleanup_required' });
  assert.deepEqual(await command('status'), { ok: false, error: 'cleanup_required' });
  controls.badClose = false;
  assert.ok((await command('stop')).ok);
  assert.equal(controls.closed, 2);
  const second = local();
  assert.ok((await second.start()).ok);
  second.f.now.value = f.proposal.expiresAt;
  assert.equal((await second.command('status')).ok, false);
  second.f.now.value = 100;
  assert.equal((await second.command('reconnect')).ok, false);
});

test('shared external service reuse requires owner confirmation for exactly one stage and connection', () => {
  const warning = externalKeyWarning('test', 'mailer', true);
  assert.ok(warning);
  const confirmed = { ...warning, acceptProductionEffects: true };
  assert.equal(externalKeyPlan('test','mailer', true)?.mode, 'separate');
  assert.equal(externalKeyPlan('test','mailer', true, confirmed)?.mode, 'resupply');
  assert.equal(externalKeyPlan('test','mailer', false, confirmed), null);
  assert.equal(externalKeyPlan('dev','mailer', true, confirmed), null);
  assert.equal(externalKeyPlan('test','other', true, confirmed), null);
  assert.equal(externalKeyPlan('test','mailer', true, { ...confirmed, key: 'never' }), null);
});

test('a running session cannot redirect preview to another loopback service', async () => {
  const { start, controls, command } = local();
  assert.ok((await start()).ok);
  controls.port++;
  assert.deepEqual(await command('status'), { ok: false, error: 'denied' });
  assert.equal(controls.closed, 1);
});
