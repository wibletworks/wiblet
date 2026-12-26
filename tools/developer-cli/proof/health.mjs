// Real owner picker, issuer, MCP registry, stage discovery and diagnostics.
// The database rows, browser driver and MFA admission are synthetic.
import assert from 'node:assert/strict';
import { PEOPLE_TURN } from '../src/database.ts';
import { ownerBrowser } from '../src/mcp/owner-browser.ts';
import { ownerEnrolment } from '../src/mcp/owner-enrolment.ts';
import { diagnosticOperations } from '../src/mcp/diagnostic-operations.ts';
import { mountDiagnosticTools } from '../src/mcp/diagnostic-mount.ts';
import { remoteManagement } from '../src/mcp/oauth.ts';
import { privateCli } from 'wiblet-dev-rehearsal/oauth.mjs';

export async function healthProof({ identity, base, admission, cookie, origin, callback, clientId, sdk }) {
  const session = await identity.api.getSession({ headers: { cookie } });
  const human = session.user.id;
  const target = { installation: 'local', workspace: 'work', site: 'gallery', stage: 'test' };
  const revision = 'a'.repeat(64), expires = Date.now() + 120_000;
  const agent = crypto.randomUUID(), grant = crypto.randomUUID(), other = crypto.randomUUID();
  const state = { owner: true, creator: human, selected: true, calls: 0, epoch: 1n, onList() {}, onApprove() {} };
  const approved = async (_, _target, actor, client) => actor === human && client === clientId && state.owner;
  const enrolment = ownerEnrolment(target, approved);
  let decision;
  async function value(sql, args) {
    if (sql === PEOPLE_TURN || sql.includes('hold_delegation')) return;
    if (sql.includes('hold_session')) return args[0] === session.session.id && args[1] === human ? 't' : 'f';
    if (sql.startsWith('SELECT releases.owns') || sql.startsWith('SELECT releases.may')) return state.owner ? 't' : 'f';
    if (sql.includes('json_agg')) return JSON.stringify([{ id: grant, label: 'Health reader' }, { id: other, label: 'Foreign' }]);
    if (sql.includes('WHERE e.grant_id')) {
      assert.deepEqual(args.slice(1), ['local', 'work', 'test', 'gallery']);
      if (args[0] === grant || args[0] === other) return JSON.stringify({
        actor: agent, human: args[0] === other ? 'other' : state.creator, client: clientId,
      });
      return;
    }
    if (sql.includes('held_owner_chain')) return state.owner ? JSON.stringify({ owner: '1', credentials: '1',
      at: Date.now(), links: [{ agent, issuer: null, expires }] }) : undefined;
    if (sql.includes('jsonb_object_agg')) return JSON.stringify({ [agent]: grant });
    if (sql.includes('FROM releases.destinations')) return 'test';
    if (sql.includes('FROM site_owners') || sql.includes('FROM releases.grants')) return state.owner ? human : undefined;
    if (sql.includes('FROM diagnostic_epoch.decisions')) {
      assert.deepEqual(args.slice(0, 6), ['local', 'gallery', 'test', agent, human, grant]);
      if (sql.includes('jsonb_build_object')) return JSON.stringify({
        epoch: String(state.epoch), journey: null, now: Date.now(), expires, sponsorExpires: expires,
        permissions: state.selected ? ['health.read'] : [], sponsorPermissions: ['health.read'],
        selections: [{ id: 'core.diagnostics.health', major: 1, fingerprint: decision.fingerprint, expires, events: [] }],
      });
      return args[6] === String(state.epoch) && Date.now() < Number(args[8]) ? args[6] : undefined;
    }
    assert.fail('Unexpected storage request');
  }
  const pool = { async connect() { return {
    on() {}, off() {}, release() {},
    async query(q) {
      if (typeof q === 'string') return { command: q.split(' ')[0] };
      return { rows: [[await value(q.text, q.values)]] };
    },
  }; } };
  const picker = ownerBrowser(origin, pool, target, approved);
  assert.deepEqual((await picker.choices({ id: session.session.id, actor: human }, clientId))?.map(x => x.id), [grant]);
  const tx = { value, receipt: null, read: assert.fail };
  const current = () => enrolment.readIssued(value, grant);
  const family = diagnosticOperations(revision, {
    heldOwnerSponsor: async () => (await current())?.sponsor ?? null,
    async hold(p, descriptor, _, use) {
      state.calls++;
      assert.equal(descriptor.fingerprint, decision.fingerprint);
      return use({ ...decision, transaction: tx, grant, client: clientId, now: Date.now,
        currentChain: async () => (await current())?.authority ?? null,
        allowed: async () => state.owner && state.selected && p.sponsor === state.creator ? 'allowed' : 'denied' });
    },
  });
  const descriptor = family.modules.find(m => m.descriptor.name === 'core_diagnostics_health_v1').descriptor;
  const scope = { ...target, agent, sponsor: human, destination: 'test', resource: 'test',
    restrictions: 'b'.repeat(64), source: { kind: 'core', revision } };
  decision = { scope, saved: family.inventory.review(scope, 'granular', [descriptor], expires),
    effects: descriptor.effects, fingerprint: descriptor.fingerprint };
  const mount = mountDiagnosticTools(family, {
    binding: async () => null,
    async resolve(binding) {
      const principal = await current();
      return principal && binding.creatorId === principal.sponsor && binding.grantId === grant &&
        binding.clientId === clientId ? { principal, at: Date.now() } : null;
    },
    async holdStage(p, _, use) {
      return use({ now: Date.now, async read() {
        return { transaction: tx, snapshot: { principal: p, decisions: [decision], destination: 'test',
          creatorEpoch: 1n, grantEpoch: 1n, policyEpoch: state.epoch, expires } };
      } });
    },
  }, [], []);
  const api = await mount.tools.resolve({ creatorId: human, grantId: grant, clientId });
  assert.ok(api);
  assert.deepEqual((await api.list()).map(t => t.name), [descriptor.name]);
  const handler = remoteManagement(base, origin, [callback], mount.tools, undefined, undefined, admission, picker);
  const host = { kind: 'agent', origin, callback, clientId, sdk,
    async exchange(req) {
      const list = req.url === origin + '/mcp' && req.method === 'POST' &&
        (await req.clone().json()).method === 'tools/list';
      const reply = await handler(req);
      if (list) state.onList();
      return reply;
    },
    async browser(url) {
      const response = await handler(new Request(url, { headers: { cookie } }));
      const consent = new URL(response.headers.get('location'), origin);
      assert.equal(consent.pathname, '/mcp/consent');
      const screen = await handler(new Request(consent, { headers: { cookie } }));
      const html = await screen.text();
      const choices = [...html.matchAll(/name="grant" required value="([^"]+)"/g)].map(m => m[1]);
      assert.deepEqual(choices, [grant]);
      assert.ok(!html.includes(other) && !html.includes(' checked') && html.includes('id="approve" disabled'));
      state.onApprove();
      const response2 = await handler(new Request(origin + '/api/auth/oauth2/consent', { method: 'POST',
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: JSON.stringify({ oauth_query: consent.search.slice(1), grantId: choices[0], accept: true }) }));
      if (response2.status !== 200) return null;
      return (await response2.json()).url;
    },
  };
  const doctor = async () => {
    const report = await privateCli(['doctor', '--target', 'test', '--json'], host);
    assert.ok(![human, agent, grant, cookie].some(s => report.stdout.includes(s)));
    return JSON.parse(report.stdout);
  };
  const start = Date.now();
  const positive = await doctor();
  assert.equal(positive.ok, true);
  const checked = positive.result.checked;
  assert.ok(checked >= start && checked <= Date.now());
  assert.deepEqual(positive.result, { stage: 'test', status: 'healthy', reason: 'probe_ok', checked, expires: checked + 5000 });
  assert.equal(state.calls, 1);
  state.selected = false;
  state.epoch++;
  assert.equal((await doctor()).error.code, 'denied');
  state.selected = true;
  state.epoch++;
  state.onList = () => { state.selected = false; state.epoch++; };
  assert.equal((await doctor()).error.code, 'unavailable');
  assert.equal(state.selected, false);
  state.selected = true;
  state.onList = () => { state.owner = false; };
  assert.equal((await doctor()).ok, false);
  assert.equal(state.owner, false);
  state.owner = true;
  state.onList = () => {};
  state.onApprove = () => { state.creator = 'another'; };
  assert.equal((await doctor()).ok, false);
  assert.equal(state.creator, 'another');
  assert.equal(state.calls, 1);
  console.log('Passed selected Test health, narrow grant, withdrawal, owner and creator changes');
}
