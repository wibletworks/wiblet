import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, panel, type Source, type Host, type Request, type Result } from './reference.mts';

const id = (n: number) => n.toString(16).padStart(32, '0');
const scope = { installation: id(1), site: id(2), stage: 'test', instance: id(3) } as const;
const target = { page: id(4), release: id(5), contentRevision: id(6), templateVersion: id(7) };
const view: Source = { ...scope, ...target, origin: 'navigation', kind: 'page.served',
  event: id(8), major: 1, generation: 2, surface: 'public', grantedAtSource: true, stillGranted: true };
const accepted: Source = { ...view, origin: 'committed', kind: 'forms.submission.accepted', event: id(9) };
const inspect = { operation: 'inspect' } as const;
const enable = { operation: 'configure', change: { expected: 1, mode: 'capture' } } as const;
const data = (r: Result) => {
  assert.equal(r.status, 'ok');
  return r.data;
};
function setup() {
  const facts = new Map<string, Source>([['nav', view], ['submit', accepted]]);
  let locked = false;
  const host: Host = {
    withAuthorityLock(_s, _p, run) {
      if (locked) throw Error('busy');
      locked = true;
      try { return run(() => 1); } finally { locked = false; }
    },
    resolve: ref => facts.get(ref) ?? null,
    allowed: (s, p) => s.stage === 'test' && p.page === target.page,
    health: () => 'ready', now: () => 1000,
  };
  return { host, facts, ...fixture(scope, target, host) };
}

test('one navigation and one committed conversion, independent of retry handles and extra fields', () => {
  const f = setup();
  assert.equal(f.observe('nav'), 'off');
  assert.equal(panel(f.admin(inspect))?.metrics, null);
  assert.equal(data(f.api(enable)).mode, 'capture');
  for (const [ref, fact] of f.facts) {
    f.facts.set(ref, Object.assign({}, fact, { query: '?name=Test', body: { email: 'test@example.invalid' } }));
    assert.equal(f.observe(ref), 'captured');
    f.host.resolve = () => fact;
    assert.equal(f.observe('retry'), 'duplicate');
    f.host.resolve = key => f.facts.get(key) ?? null;
  }
  assert.deepEqual(data(f.mcp(inspect)).captures, [
    { ...scope, ...target, event: view.event, major: 1, name: 'pageview' },
    { ...scope, ...target, event: accepted.event, major: 1, name: 'conversion' },
  ]);
  f.facts.set('back', { ...view, event: id(10) });
  assert.equal(f.observe('back'), 'captured');
  assert.deepEqual(panel(f.admin(inspect))?.metrics, { asOf: 1000, pageviews: 2, conversions: 1 });
});

test('no collection outside valid host facts, originally granted and still current', () => {
  const f = setup();
  f.api(enable);
  for (const fact of [view, accepted]) {
    for (const changes of [{ grantedAtSource: false }, { stillGranted: false }, { stage: 'dev' },
      { installation: id(99) }, { site: id(99) }, { instance: id(99) }, { page: id(99) },
      { release: id(99) }, { templateVersion: id(99) }, { contentRevision: id(99) },
      { surface: 'admin' }, { surface: 'preview' }, { surface: 'sensitive' }, { major: 2 },
      { event: 'test@example.invalid' }, { generation: 1 }, { kind: 'visitor.submit' },
      { origin: fact.origin === 'navigation' ? 'committed' : 'navigation' }]) {
      f.facts.set('bad', { ...fact, ...changes } as Source);
      assert.equal(f.observe('bad'), 'off');
    }
  }
  assert.equal(f.observe('missing'), 'off');
  assert.deepEqual(data(f.api(inspect)).captures, []);
  assert.throws(() => fixture({ ...scope, stage: 'production' as never }, target, f.host));
  assert.throws(() => fixture(scope, { ...target, page: '/?q=private' }, f.host));
  const dev = fixture({ ...scope, stage: 'dev' }, target, { ...f.host, allowed: () => true });
  assert.equal(data(dev.api(inspect)).mode, 'off');
  dev.api(enable);
  assert.equal(dev.observe('nav'), 'off');
});

test('withdrawal and disable suppress even delayed events, no implicit backfill after enabling', () => {
  const f = setup();
  f.api(enable);
  assert.equal(f.observe('nav'), 'captured');
  f.facts.set('submit', { ...accepted, stillGranted: false });
  assert.equal(f.observe('submit'), 'off');
  const stop = { expected: 2, mode: 'off' } as const;
  f.cli({ operation: 'configure', change: stop });
  assert.equal(f.observe('nav'), 'off');
  f.mcp({ operation: 'configure', change: { expected: 3, mode: 'capture' } });
  f.facts.set('submit', accepted);
  assert.equal(f.observe('submit'), 'off');
  assert.equal(data(f.admin(inspect)).captures.length, 1);
});

test('all surfaces share validation, grants, plan, conflict, and complete detached results', () => {
  for (const surface of ['api', 'cli', 'mcp', 'admin'] as const) {
    const f = setup();
    const call = f[surface];
    f.host.allowed = () => false;
    assert.deepEqual(call(inspect), { status: 'denied' });
    assert.equal(panel(call(inspect)), null);
    f.host.allowed = (_s, _p, op) => op === 'inspect';
    assert.equal(call(enable).status, 'denied');
    assert.equal(call({ operation: 'plan', change: enable.change }).status, 'denied');
    f.host.allowed = () => true;
    for (const input of [{ ...enable, grant: true }, { ...enable, change: { ...enable.change, key: 'old' } },
      { operation: 'export' }, { ...enable, change: { expected: 1, mode: 'external' } }]) {
      assert.equal(call(input as Request).status, 'invalid');
    }
    const plan = call({ operation: 'plan', change: enable.change });
    assert.equal(plan.status, 'ok');
    assert.deepEqual(plan.proposed, enable.change);
    assert.equal(plan.data.generation, 1);
    const current = data(call(enable));
    assert.equal(call(enable).status, 'conflict');
    assert.deepEqual(current.changes, [enable.change]);
    current.changes.length = 0;
    assert.deepEqual(data(f.cli(inspect)).changes, [enable.change]);
    assert.deepEqual(f.mcp(inspect), f.api(inspect));
  }
});

test('rights rechecked at commit and delivery, no grant carried forward', () => {
  const f = setup();
  let calls = 0;
  f.host.allowed = () => ++calls <= 2;
  assert.equal(f.api(enable).status, 'denied');
  calls = 1;
  assert.equal(f.mcp(inspect).status, 'denied');
  f.host.allowed = () => true;
  assert.equal(data(f.api(inspect)).generation, 1);
});

test('distinguish missing, measured zero, stale and revoked, contain failures', () => {
  const f = setup();
  f.host.health = () => 'offline';
  assert.deepEqual(data(f.api(enable)).report, { state: 'unavailable', reason: 'offline' });
  assert.equal(f.observe('nav'), 'captured');
  f.host.health = () => 'ready';
  const counts = { asOf: 1000, pageviews: 1, conversions: 0 };
  assert.deepEqual(panel(f.admin(inspect))?.metrics, counts);
  f.host.health = () => 'rate-limited';
  assert.deepEqual(data(f.cli(inspect)).report, { ...counts, state: 'stale', reason: 'rate-limited' });
  f.host.health = () => 'revoked';
  assert.equal(panel(f.admin(inspect))?.metrics, null);
  f.host.resolve = f.host.health = () => { throw Error('private'); };
  assert.equal(f.observe('submit'), 'unavailable');
  assert.deepEqual(data(f.api(inspect)).report, { state: 'unavailable', reason: 'offline' });
});

test('discovery is scoped and exposes no registered tools or inaccessible panel actions', () => {
  const f = setup();
  assert.deepEqual(panel(f.admin(inspect), f.discover())?.controls, ['plan', 'configure']);
  f.host.allowed = (_s, _p, op) => op === 'inspect';
  assert.deepEqual(f.discover().map(d => [d.id, d.registered]), [['plugin.posthog.inspect', false]]);
  assert.deepEqual(panel(f.admin(inspect), f.discover())?.controls, []);
  f.host.allowed = () => false;
  assert.deepEqual(f.discover(), []);
});

test('candidate operation names and effects stay distinct, including plan versus apply', async () => {
  const { bindings } = await import('./reference.mts');
  const items = bindings('a'.repeat(64));
  assert.deepEqual(items.map(b => [b.id, b.kind, b.retry]), [
    ['plugin.posthog.inspect', 'read', 'read'],
    ['plugin.posthog.plan', 'plan', 'read'],
    ['plugin.posthog.configure', 'settings', 'reconcile'],
  ]);
  assert.equal(items[2]?.preview, items[1]?.id);
  assert.equal(items[2]?.verify, items[0]?.id);
});

test('discovery discards every candidate if read access expires or fails before disclosure', () => {
  for (const failure of ['revoked', 'error']) {
    const f = setup();
    let read = true;
    f.host.allowed = (_scope, _target, op) => {
      if (op === 'inspect') {
        if (!read && failure === 'error') throw Error('authority unavailable');
        return read;
      }
      if (op === 'configure') read = false;
      return true;
    };
    assert.deepEqual(f.discover(), []);
    assert.equal(read, false);
  }
});

test('a selected plan revoked or failing during configure invalidates discovery', () => {
  for (const failure of ['revoked', 'error', 'replacement']) {
    const f = setup();
    let selected = false;
    f.host.allowed = (_s, _p, op) => {
      if (op === 'configure') {
        selected = true;
        if (failure === 'replacement') f.host.allowed = () => true;
      }
      if (op === 'plan' && selected) {
        if (failure === 'error') throw Error('unavailable');
        return failure === 'replacement';
      }
      return true;
    };
    assert.deepEqual(f.discover(), []);
    assert.equal(selected, true);
  }
});

test('one lock covers both passes and rejects equivalent grant replacement during final validation', () => {
  const f = setup();
  let locked = false;
  let revision = 1;
  const checks: string[] = [];
  f.host.withAuthorityLock = (s, p, run) => {
    assert.deepEqual(s, scope);
    assert.deepEqual(p, target);
    locked = true;
    try { return run(() => revision); } finally { locked = false; }
  };
  f.host.allowed = (_s, _p, op) => {
    assert.equal(locked, true);
    checks.push(op);
    if (checks.length === 6) revision++;
    return true;
  };
  assert.deepEqual(f.discover(), []);
  assert.deepEqual(checks, ['inspect', 'plan', 'configure', 'configure', 'plan', 'inspect']);
  assert.equal(locked, false);
  assert.equal(f.discover().length, 3);
  f.host.withAuthorityLock = () => { throw Error('lock unavailable'); };
  assert.deepEqual(f.discover(), []);
});
