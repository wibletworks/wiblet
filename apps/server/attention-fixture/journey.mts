import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Host } from '../../../internal/persistence/gateway.ts';
import { attentionOperations } from '../src/attention/operations.ts';
import { importNotice, type NoticePin } from '../src/attention-host/bridge.ts';
import { mountReview, type Grant } from '../src/attention-host/mount.ts';
import type { Access } from '../src/attention/queue.ts';

// Synthetic issuer and local Requests. This has no listener and no token source.
export async function exercise(host: Host, pin: NoticePin, clock = Date.now) {
  const { target, expires } = pin;
  const revision = 'a'.repeat(64), origin = 'https://management.example';
  const agent = randomUUID(), sponsor = randomUUID();
  const principal = { installation:target.installation,workspace:target.workspace,site:target.site,
    stage:target.stage,agent,sponsor,grant:randomUUID(),client:'fixture' };
  const scope = { ...target,agent,sponsor,source:{ kind:'core' as const,revision },restrictions:'c'.repeat(64) };
  const family = attentionOperations(revision,{ async hold() { throw Error('Catalogue only'); } });
  const chosen = family.modules.map(m => m.descriptor).filter(d => ['core.attention.request','core.attention.status'].includes(d.id));
  const saved = family.inventory.review(scope,'granular',chosen,expires);
  assert.ok(saved);
  const human: Access = { target,actor:sponsor,sponsor,epoch:'1',expires,rights:['status','acknowledge','handled'] };
  const active: Grant = { principal,scope,saved,access:{ ...human,actor:agent,rights:['status','request'] } };
  let open = true;
  const service = mountReview(host,async () => open ? human : null,
    async () => open ? active : null,revision,origin,async token => {
      if (token !== 'synthetic') throw Error('Denied');
      return { active:true,iss:origin+'/api/auth',aud:origin+'/mcp',sub:sponsor,grant:principal.grant,
        client_id:principal.client,scope:'mcp',token_type:'Bearer',exp:Math.floor(Date.now()/1000)+120 };
    },clock);
  const rpc = async (name?:string,args:object={}) => {
    const method = name ? 'tools/call' : 'tools/list';
    const response = await service.mcp(new Request(origin+'/mcp',{ method:'POST',headers:{
      authorization:'Bearer synthetic','content-type':'application/json',accept:'application/json, text/event-stream',
      'mcp-method':method,'mcp-protocol-version':'2025-11-25',...(name ? { 'mcp-name':name } : {}) },
      body:JSON.stringify({ jsonrpc:'2.0',id:1,method,params:name ? { name,arguments:args } : {} }) }));
    if (!response) throw Error('Missing handler');
    if (response.status === 401) return 'revoked';
    assert.equal(response.status,200);
    const text = await response.text();
    assert.ok(![pin.receipt,pin.ref,pin.providerDigest,agent,sponsor,'private-canary'].some(v => text.includes(v)));
    return text;
  };
  const incoming = () => importNotice(host,async () => pin,clock);
  assert.ok(await incoming());
  assert.ok(await incoming());
  const start = await service.native('status',{});
  assert.ok(start?.phase === 'open' && start.version === 1 && start.evidence === 'unknown');
  assert.deepEqual(start.next,['acknowledge']);
  const tools = await rpc();
  assert.ok(tools.includes('core_attention_request_v1') && tools.includes('core_attention_status_v1'));
  assert.ok(!tools.includes('core_attention_handled_v1') && !tools.includes('core_attention_acknowledge_v1'));
  const command = (version:number) => ({ version,resource:target.resource,request:randomUUID() });
  const request = command(1);
  assert.ok((await rpc('core_attention_handled_v1',request)).includes('Denied'));
  for (let i=0;i<2;i++) assert.ok((await rpc('core_attention_request_v1',request)).includes('requested'));
  assert.equal((await service.native('status',{}))?.version,2);
  assert.equal((await service.native('acknowledge',command(2)))?.phase,'acknowledged');
  const closed = await service.native('handled',command(3));
  assert.ok(closed?.phase === 'handled' && closed.evidence === 'unknown' && closed.delivery === 'unverified');
  const status = await rpc('core_attention_status_v1');
  assert.ok(status.includes('handled') && status.includes('unverified'));
  open = false;
  assert.equal(await service.native('status',{}),null);
  assert.equal(await rpc(),'revoked');
}
