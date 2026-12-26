import { installedCredentialTools } from '../src/mcp/installed-credentials.ts';
import { installedAgentAccess } from '../src/installed-agent-access.ts';
import { credentialBindings, credentialOperations } from '../src/mcp/credential-operations.ts';
import { composeOperations } from '../src/mcp/dispatch.ts';
import { resourceInventory } from '../../../internal/operations/registration.mts';
import { agentReply } from '../src/agent-draft-host.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import type { Host, Value } from '../../../internal/persistence/gateway.ts';
import { installedCredentials, credentialHost, RetiredProof } from '../src/agent-credentials.ts';

const issue = { operationId: 'first', client: 'Example', hours: 'never', preset: 'owner-v1' };
const rotate = { operationId: 'next', target: 'child', generation: '0' };
const session = { id: 'session', actor: 'owner' };
const scoped = { whole: true, saves: false, adds: false, private: false, collections: [], entries: [] };
const digest = (t: string) => createHash('sha256').update(t).digest('hex');

function fixture(delegated = false) {
  const s = { session: true, owner: true, parent: true, custody: true, recipient: true, revoked: false,
    site: 'site', sponsor: 'owner', expires: 'never' as string | undefined, after: '11:12', rotation: 'rotated', fresh: true,
    commits: 0, claims: 0, admitted: 0, staged: 0, events: [] as string[][], args: [] as string[], hashes: [] as string[] };
  const actor = delegated ? 'parent' : 'owner';
  const value: Value = async (sql,args) => {
    if (sql.includes('lent_agents')) return JSON.stringify({ owner: s.owner, agents: [] });
    if (sql.includes('credential_status')) {
      assert.deepEqual(args,['site','owner','parent','first']);
      return JSON.stringify({ action: 'issue', id: 'child', private: 'omit' });
    }
    if (sql.includes('transaction_timeout')) return '5s';
    if (sql.includes('installation.site')) {
      if (sql.includes('held_owner_chain')) {
        assert.deepEqual(args.slice(0,2), ['site','owner']);
        if (!s.parent) return;
        const links: {agent: string; issuer: string | null; expires: string}[] = delegated ? [{ agent: 'parent', issuer: null, expires: 'never' }] : [];
        if (args[2] === 'child') links.push({ agent: 'child', issuer: delegated ? 'parent' : null, expires: 'never' });
        return JSON.stringify({ at: 1, owner: '11', credentials: '12', links });
      }
      return s.site;
    }
    if (sql.includes('hold_agent_session')) {
      assert.deepEqual(args, ['session','owner']);
      return s.session ? 't' : 'f';
    }
    if (sql.includes('hold_credential_owner')) {
      assert.deepEqual(args,['site','owner']);
      if (!s.owner) return;
      return ++s.admitted === 1 ? '11:12' : s.after;
    }
    if (sql.includes('issuing_agent')) {
      if (args.length) assert.deepEqual(args,[delegated ? 'parent' : '']);
      return '';
    }
    if (sql.includes('let_in')) {
      s.args = args;
      s.hashes.push(args[5]!);
      return 'child';
    }
    if (sql.includes('claim_issue')) {
      assert.equal(args[1],actor);
      s.claims++;
      return s.fresh ? 't' : 'f';
    }
    if (sql.includes('SELECT sponsor FROM delegations')) {
      assert.deepEqual(args,['child','site']);
      return s.sponsor;
    }
    if (sql.includes('replace_agent_token')) {
      assert.deepEqual(args.slice(0,6),['site','owner',actor,'child','0','next']);
      s.hashes.push(args[6]!);
      return s.rotation;
    }
    if (sql.includes('end_agent')) {
      assert.deepEqual(args,['site','owner','child']);
      s.revoked = true;
      return 'ended';
    }
    if (sql.includes('record_credential_event')) {
      s.events.push(args);
      return 't';
    }
    if (sql.includes('isfinite(expires_at)')) {
      assert.deepEqual(args.slice(0,3),['child','site','owner']);
      return s.expires;
    }
    throw Error('Unexpected statement');
  };
  const host: Host = { transact: async run => { const result = await run(value); s.commits++; return result; } };
  const service = installedCredentials(host,'site',delegated ? {
    agent: 'parent', human: 'owner', custody: {
      async current(v, op) {
        assert.equal(v,value);
        assert.equal(op.caller,'parent');
        assert.ok(op.command);
        return s.custody;
      },
      async stage(v, op, token) {
        assert.equal(v,value);
        assert.equal(op.target,'child');
        assert.equal(digest(token),s.hashes.at(-1));
        s.staged++;
        return s.recipient;
      },
    },
  } : { session });
  return { s, service, host, value };
}

test('a verified owner can request a finite Full Owner or permanent granular key independently', async () => {
  for (const body of [issue, { ...issue, hours: 12 }, { operationId: 'first', client: 'Example', hours: 'never', reach: scoped }]) {
    const { s, service } = fixture();
    s.expires = body.hours === 'never' ? 'never' : '2030-01-01T12:00:00Z';
    const result = await service.issue(body);
    assert.ok(result.status === 'issued' && result.token && digest(result.token) === s.hashes[0]);
    assert.equal(result.expiresAt,s.expires);
    assert.equal(s.args[4],body.hours === 'never' ? '0' : '12');
    const reach = JSON.parse(s.args[3]!);
    if ('preset' in body) assert.equal(reach.preset,'owner-v1');
    else assert.deepEqual(reach,scoped);
    assert.deepEqual(s.events,[['site','owner','owner','first','issue','child']]);
    assert.equal(s.commits,1);
  }
});

test('missing MFA, stale ownership, expiry and duplicate requests cannot return a key', async () => {
  for (const [change,status] of [[{ session: false },'denied'],[{ owner: false },'denied'],
    [{ site: 'other' },'denied'],[{ after: '11:13' },'denied'],[{ expires: undefined },'denied'],
    [{ fresh: false },'repeated']] as const) {
    const { s, service } = fixture();
    Object.assign(s,change);
    assert.deepEqual(await service.issue(issue),{ status });
    assert.equal(s.commits,0);
  }
});

test('no implicit owner, caller override, self-selected recipient or ambiguous term', async () => {
  const { s, service } = fixture();
  for (const change of [{ preset: undefined },{ preset: 'full' },{ hours: 0 },{ hours: 721 },{ issuer: 'x' },
    { recipient: 'x' },{ reach: scoped },{ operationId: '' }])
    assert.equal((await service.issue({ ...issue,...change })).status,'invalid');
  for (const change of [{ generation: 0 },{ generation: '-1' },{ actor: 'owner' },{ target: '' }])
    assert.equal((await service.rotate({ ...rotate,...change })).status,'invalid');
  assert.equal(s.admitted,0);
});

test('delegated issue and rotation use private transaction custody and retain both audit identities', async () => {
  for (const action of ['issue','rotate'] as const) {
    const { s, service } = fixture(true);
    const result = await service[action](action === 'issue' ? issue : rotate);
    assert.deepEqual(result,{ status: action === 'issue' ? 'issued' : 'rotated', id: 'child', expiresAt: 'never' });
    assert.equal(s.staged,1);
    assert.deepEqual(s.events[0]!.slice(0,3),['site','owner','parent']);
  }
});

test('denied target, stale generation, lost parent or failed recipient roll back before disclosure', async () => {
  for (const change of [{ rotation: 'denied' },{ rotation: 'repeated' },{ parent: false },{ custody: false },
    { recipient: false },{ after: '12:12' }]) {
    const { s, service } = fixture(true);
    Object.assign(s,change);
    assert.deepEqual(await service.rotate(rotate),{ status: s.rotation === 'repeated' ? 'repeated' : 'denied' });
    assert.equal(s.commits,0);
  }
});

test('incident revocation uses the cascading storage call and stages no replacement', async () => {
  const { s, service } = fixture(true);
  assert.deepEqual(await service.revoke({ target: 'child', operationId: 'stop' }),{ status: 'ended' });
  assert.ok(s.revoked);
  assert.equal(s.staged,0);
  assert.deepEqual(s.events,[['site','owner','parent','stop','revoke','child']]);
});

test('a different root never receives a replacement through human or agent custody', async () => {
  for (const delegated of [true,false]) {
    const { s, service } = fixture(delegated);
    s.sponsor = 'someone-else';
    assert.deepEqual(await service.rotate(rotate),{ status: 'denied' });
    assert.deepEqual(s.hashes,[]);
    assert.equal(s.staged,0);
    assert.equal(s.commits,0);
  }
});

test('the queued proof check passes only the verifier to SQL and rejects a retired credential', async () => {
  const { service } = fixture();
  const rotated = await service.rotate(rotate);
  assert.ok(rotated.status === 'rotated' && rotated.token);
  let live = true;
  const check: Value = async (sql,args) => {
    assert.equal(sql,'SELECT hold_agent_proof($1,$2)');
    assert.ok(args[0] === 'child' && args[1] === digest(rotated.token!));
    return live ? 't' : 'f';
  };
  const guarded = credentialHost({ transact: run => run(check) }, 'child', rotated.token);
  assert.equal(await guarded.transact(async () => 'read'), 'read');
  live = false;
  await assert.rejects(guarded.transact(async () => assert.fail('retired proof must stop before work')), RetiredProof);
});

test('installed admission controls the granular Never choice and protects human rotation', async () => {
  const { s, host } = fixture();
  const person = { ...session, name: 'Example owner' };
  const access = installedAgentAccess(host,person,'site',host);
  const uninstalled = installedAgentAccess(host,person,'site');
  const body = { operationId: 'first', client: 'Example', hours: 'never', reach: scoped };
  assert.deepEqual(await access.list(),{ owner: true, agents: [], capabilities: { neverExpires: true } });
  assert.equal(await access.issue(issue),'invalid');
  assert.equal(await uninstalled.issue(body),'invalid');
  assert.equal(await uninstalled.rotate('child',{ generation: '0', operationId: 'next' }),'denied');
  const made = await access.issue(body);
  assert.ok(typeof made === 'object' && made.expiresAt === 'never' && digest(made.token) === s.hashes[0]);
  const replacement = await access.rotate('child',{ generation: '0', operationId: 'next' });
  assert.ok(typeof replacement === 'object' && replacement.token && digest(replacement.token) === s.hashes[1]);
  assert.equal(await access.rotate('child',rotate),'invalid');
  s.session = false;
  assert.deepEqual(await access.list(),{ owner: true, agents: [] });
  assert.equal(await access.issue(body),'denied');
  assert.equal(await access.rotate('child',{ generation: '0', operationId: 'next' }),'denied');
});

test('registered credential operations share the issuer, suppress secrets and require live owner discovery', async () => {
  const { s, value } = fixture(true);
  const principal = { site: 'site', sponsor: 'owner', agent: 'parent', client: 'client', grant: 'grant',
    installation: 'install', workspace: 'work', stage: 'test' as const };
  const inventory = resourceInventory(credentialBindings());
  let handoffs = 0, commits = 0;
  const modules = credentialOperations({
    async hold(p,d,_target,run) {
      const scope = { ...p, destination: 'installation', resource: 'credentials', restrictions: 'a'.repeat(64),
        source: { kind: 'core' as const, revision: d.revision } };
      const result = await run({ grant: p.grant, client: p.client, scope, transaction: {
        value, custody: {
          current: async () => s.custody, async stage(_v,_op,token) {
            handoffs++;
            assert.ok(digest(token) === s.hashes.at(-1));
            return s.recipient;
          },
        },
      }, saved: inventory.review(scope,'granular',[d],null), now: () => 1, allowed: async () => true });
      commits++;
      return result;
    },
  });
  const api = composeOperations(modules,[])(principal);
  assert.equal((await api.list()).length,4);
  assert.deepEqual(await api.call('core_agents_issue_v1',issue),{ status: 'invalid' });
  const result = await api.call('core_agents_issue_v1',{ client: 'Example', operationId: 'first', hours: 'never', reach: scoped });
  assert.deepEqual(result,{ status: 'ok', output: { status: 'issued', id: 'child', expiresAt: 'never' } });
  assert.equal(handoffs,1);
  assert.deepEqual(await api.call('core_agents_status_v1',{ operationId: 'first' }),
    { status: 'ok', output: { status: 'issue', id: 'child' } });
  s.recipient = false;
  const previous = commits;
  assert.deepEqual(await api.call('core_agents_rotate_v1',rotate),{ status: 'unknown' });
  assert.equal(commits,previous+1,'only discovery committed');
  s.parent = false;
  assert.deepEqual(await api.list(),[]);
  assert.deepEqual(await api.call('core_agents_revoke_v1',{}),{ status: 'denied' });
});

test('the agent boundary refuses a credential replaced while waiting', async () => {
  const { service } = fixture();
  const made = await service.issue(issue);
  assert.ok(made.status === 'issued' && made.token);
  const host = credentialHost({ transact: run => run(async () => 'f') },made.id,made.token);
  assert.deepEqual(await agentReply(true, () => host.transact(async () => assert.fail())),
    { status: 401, body: { error: 'invalid-proof' } });
});

test('installed credential dispatcher holds the exact issuer reference through private handoff', async () => {
  const { host, s, value } = fixture(true);
  const location = { installation: 'install', workspace: 'work', site: 'site', stage: 'test' as const };
  const binding = { creatorId: 'owner', grantId: 'grant', clientId: 'client' };
  let withdraw = false, mismatch = false;
  const tools = installedCredentialTools(host,location,{
    async hold(v,ref) {
      assert.equal(v,value);
      if (ref.clientId !== binding.clientId || ref.grantId !== binding.grantId) return null;
      return {
        reference: mismatch ? { ...ref, stage: 'production' } : { ...location, ...binding },
        restrictions: 'a'.repeat(64), agent: 'parent',
        async allows(d) { return d.name !== 'core_agents_rotate_v1'; },
        custody: {
          current: async () => true,
          async stage(v,selection,token) {
            assert.equal(v,value);
            assert.equal(selection.caller,'parent');
            assert.equal(digest(token),s.hashes.at(-1));
            if (withdraw) s.parent = false;
            return true;
          },
        },
      };
    },
  });
  for (const key of Object.keys(binding)) assert.equal(await tools.resolve({ ...binding,[key]: 'other' }),null);
  const api = await tools.resolve(binding);
  assert.ok(api);
  assert.equal((await api.list()).length,3);
  assert.deepEqual(await api.call('core_agents_rotate_v1',{}),{ status: 'denied' });
  const input = { client: 'Example', operationId: 'first', hours: 'never', reach: scoped };
  assert.deepEqual(await api.call('core_agents_issue_v1',{ ...input, agent: 'other' }),{ status: 'invalid' });
  assert.deepEqual(await api.call('core_agents_issue_v1',input),
    { status: 'ok', output: { status: 'issued', id: 'child', expiresAt: 'never' } });
  withdraw = true;
  const commits = s.commits;
  const result = await api.call('core_agents_issue_v1',{ ...input,operationId: 'second' });
  assert.notEqual(result.status,'ok');
  assert.equal(s.commits,commits+2,'only reference check and discovery commit');
  assert.deepEqual(await api.list(),[]);
  s.parent = true;
  assert.deepEqual(await api.list(),[]);
  mismatch = true;
  assert.equal(await tools.resolve(binding),null);
});

test('private consent requires current installed owner MFA at the configured site', async () => {
  const { credentialAdmission } = await import('../src/mcp/installed-remote.ts');
  const { host, s } = fixture();
  const admit = credentialAdmission({ current: async () => ({ ...session,name: 'Owner' }) },host,'site');
  const headers = new Headers();
  assert.deepEqual(await admit(headers),session);
  s.session = false;
  assert.equal(await admit(headers),null);
  s.session = true;
  s.owner = false;
  assert.equal(await admit(headers),null);
  s.owner = true;
  s.site = 'other';
  assert.equal(await admit(headers),null);
});
