import assert from 'node:assert/strict';
import {test} from 'node:test';
import {localRegistration,operatorRequest} from '../src/test-owner-https.ts';
const origin='https://127.0.0.1:9743',host='127.0.0.1:9743';
test('operator restricts issuer and callback to local machines',()=>{
  const input={origin,callback:'http://localhost/callback',clientId:'client'};
  assert.equal(localRegistration(input).resource,origin+'/mcp');
  for(const edit of [{origin:'https://example.invalid'},{origin:'https://127.0.0.1'},
    {origin:'http://127.0.0.1:9743'},{callback:'https://example.invalid/cb'}]){
    assert.throws(()=>localRegistration({...input,...edit}));
  }
});
test('operator preserves bounded MCP protocol and rejects peer confusion, redirects, duplicate headers and disconnect',async()=>{
  const c=new AbortController(),base=['host',host];
  const request=(path:string,extra:string[])=>operatorRequest(origin,'POST',path,[...base,...extra],Buffer.from('{}'),c.signal);
  const headers=['content-length','2','MCP-Protocol-Version','2025-11-25'];
  const req=request('/mcp',[...headers,'Mcp-Method','tools/call','Mcp-Name','site_read']);
  assert.equal(req.headers.get('mcp-method'),'tools/call');
  assert.equal(req.headers.get('mcp-name'),'site_read');
  assert.throws(()=>request('/mcp',[...headers,'Mcp-Method','tools/list','mcp-method','tools/call']));
  assert.equal(req.headers.get('mcp-protocol-version'),'2025-11-25');
  assert.equal(await req.text(),'{}');
  for(const path of ['//example.invalid/mcp','https://example.invalid','/a/../mcp','/mcp#test'])
    assert.throws(()=>request(path,headers));
  for(const extra of [base,['x-forwarded-for','127.0.0.1'],['authorization','a','Authorization','b'],
    ['origin','https://example.invalid'],['transfer-encoding','chunked'],['content-length','0']])
    assert.throws(()=>request('/mcp',[...headers,...extra]));
  assert.throws(()=>request('/mcp',[]));
  c.abort();assert.throws(()=>request('/mcp',headers));
});

test('wrong host, unexpected body and oversized message are refused before dispatch',()=>{
  const raw=['Host',host],signal=new AbortController().signal;
  const get=operatorRequest(origin,'GET','/.well-known/oauth-protected-resource/mcp',raw,Buffer.alloc(0),signal);
  assert.equal(get.url,origin+'/.well-known/oauth-protected-resource/mcp');
  assert.throws(()=>operatorRequest(origin,'GET','/mcp',['Host','localhost:9743'],Buffer.alloc(0),signal));
  assert.throws(()=>operatorRequest(origin,'GET','/mcp',raw,Buffer.from('x'),signal));
  assert.throws(()=>operatorRequest(origin,'POST','/mcp',[...raw,'content-length','131073'],Buffer.alloc(131073),signal));
  const auth=operatorRequest(origin,'POST','/mcp',[...raw,'content-length','2','authorization','Bearer synthetic',
    'cookie','test=value','origin',origin],Buffer.from('{}'),signal);
  assert.equal(auth.headers.get('authorization'),'Bearer synthetic');
  assert.equal(auth.headers.get('cookie'),'test=value');
});
