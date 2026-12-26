import { agentReply } from '../../src/agent-draft-host.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool } from 'pg';
import { agentDrafts, NotAnAgent } from '../../src/agents.ts';
import { draftAction, draftDescriptors } from '../../src/mcp/draft-routes.ts';
import { draftTools, mcpHandler } from '../../src/mcp/handler.ts';
import { SITE_TOOLS } from '../../src/mcp/site-tools.ts';

test('the HTTP selectors and exact stdio schemas describe the same seven draft operations', async () => {
  const result = await mcpHandler(undefined,undefined,async()=>({status:200,said:{status:'ok',tools:draftTools()}}))(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
  const tools = JSON.parse(result!).result.tools;
  assert.equal(tools.length, 7);
  assert.deepEqual(draftDescriptors.map(d => d.name).sort(), tools.map((t: {name: string}) => t.name).sort());
  for (const d of draftDescriptors) {
    assert.match(d.inputSchemaDigest!, /^[a-f0-9]{64}$/);
    assert.deepEqual(d.effects, [d.retry === 'read' ? 'read' : 'draft-write']);
  }
  assert.deepEqual(SITE_TOOLS.map(t => draftAction(t.path)), ['readSite','find','readEntry','saveFields','create']);
  assert.equal(draftAction('/api/agent/schema'), 'readSchema');
  assert.equal(draftAction('/api/agent/draft/set-field'), 'setField');
  for (const path of ['constructor','__proto__','/api/agent/site/','/api/agent/publish']) assert.equal(draftAction(path), undefined);
});

// Use the real gateway and transaction boundary. The scripted pool opens no socket.
function fixture(owner: boolean, issuer: string | null) {
  const state = { checks: 0, reads: 0, writes: 0, commits: 0, rolledBack: false, childChecks: 0,
    withdraw: 0, expireChild: 0, changeEpoch: false };
  const client = {
    on() {}, off() {}, release(error: unknown) { state.rolledBack = !!error; },
    async query(q: string | { text: string; values: string[] }) {
      if (typeof q === 'string') {
        if (q === 'COMMIT') state.commits++;
        else assert.equal(q, 'BEGIN ISOLATION LEVEL READ COMMITTED');
        return { command: q };
      }
      const { text, values } = q;
      const row = (value: unknown) => ({ rows: [[value]] });
      if (text.includes('json_build_array')) {
        assert.deepEqual(values, ['agent','site']);
        return row(JSON.stringify(['human', issuer, owner]));
      }
      if (text.includes('held_owner_chain')) {
        assert.deepEqual(values, ['site','human',owner ? 'agent' : 'parent']);
        if (++state.checks === state.withdraw) return row(null);
        const links = issuer ? [{ agent: issuer, issuer: null, expires: 'never' }] : [];
        return row(JSON.stringify({ at: 1, owner: '1', credentials: state.changeEpoch && state.checks > 1 ? '3' : '2',
          links: owner ? [...links, { agent: 'agent', issuer, expires: 500 }] : links }));
      }
      if (text.includes('hold_delegation')) { assert.deepEqual(values, ['agent']); return row(null); }
      if (text.includes('expires_at>clock_timestamp')) {
        assert.deepEqual(values, ['agent','site','human','parent','1','2']);
        return row(++state.childChecks === state.expireChild ? 'f' : 't');
      }
      if (text.includes('set_config')) return row('5s');
      if (text.includes('save_field(')) {
        assert.deepEqual(values, ['site','draft','agent','change','1','title','"Updated"']);
        state.writes++;
        return row('2');
      }
      assert.equal(text, 'SELECT agent_site($1, $2)');
      assert.deepEqual(values, ['site','agent']);
      state.reads++;
      return row('{"collections":[]}');
    },
  };
  const pool = { connect: async () => client } as unknown as Pool;
  const drafts = agentDrafts(pool, 'agent', 'site');
  return { state, read: () => drafts.readSite({}), save: () => drafts.setField({
    draftId: 'draft', operationId: 'change', baseRevision: 1, field: 'title', value: 'Updated',
  }) };
}

test('an independent legacy grant retains its own gateway checks and actor', async () => {
  const { state, read } = fixture(false, null);
  assert.deepEqual(await read(), { status: 'ok', collections: [] });
  assert.equal(state.checks, 0);
  assert.equal(state.commits, 1);
});

test('owner and dependent scopes hold the correct ancestry through the final read', async () => {
  for (const [owner, issuer] of [[true,null],[true,'parent'],[false,'parent']] as const) {
    const live = fixture(owner, issuer);
    assert.equal((await live.read()).status, 'ok');
    assert.equal(live.state.checks, 2);
    assert.equal(live.state.commits, 1);
    for (const change of [{ withdraw: 1 }, { withdraw: 2 }, { changeEpoch: true }]) {
      const { state, read } = fixture(owner, issuer);
      Object.assign(state, change);
      await assert.rejects(read, NotAnAgent);
      assert.equal(state.reads, change.withdraw === 1 ? 0 : 1);
      assert.equal(state.commits, 0);
      assert.ok(state.rolledBack);
    }
  }
});

test('a scoped child cannot outlive its own term even when its parent never expires', async () => {
  for (const when of [1,2]) {
    const { state, read } = fixture(false, 'parent');
    state.expireChild = when;
    await assert.rejects(read, NotAnAgent);
    assert.equal(state.reads, when - 1);
    assert.equal(state.commits, 0);
  }
});

test('a draft write remains attributed to the child and cannot commit after authority loss', async () => {
  const live = fixture(false, 'parent');
  assert.deepEqual(await live.save(), { status: 'saved', revision: 2 });
  assert.equal(live.state.commits, 1);
  const ended = fixture(true, 'parent');
  ended.state.withdraw = 2;
  await assert.rejects(ended.save, NotAnAgent);
  assert.equal(ended.state.writes, 1);
  assert.equal(ended.state.commits, 0);
  assert.ok(ended.state.rolledBack);
});

test('only a known authority refusal becomes invalid-proof at the agent boundary', async () => {
  const denied = { status: 401, body: { error: 'invalid-proof' } };
  for (const change of [{ withdraw: 1 }, { withdraw: 2 }, { expireChild: 2 }, { changeEpoch: true }]) {
    const { state, save } = fixture(false, 'parent');
    Object.assign(state, change);
    assert.deepEqual(await agentReply(true, save), denied);
    assert.equal(state.commits, 0);
  }
  assert.deepEqual(await agentReply(false, async () => ({ status: 'denied' })), denied);
  assert.deepEqual(await agentReply(true, fixture(true, null).read),
    { status: 200, body: { status: 'ok', collections: [] } });
  for (const error of [new NotAnAgent(), new Error('commit outcome unknown'), new Error('Withdrawn')])
    await assert.rejects(agentReply(true, async () => { throw error; }), cause => cause === error);
});
