import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash,randomBytes } from 'node:crypto';
import { instanceModelV1 } from './instance-model.mjs';

const hash = s => createHash('sha256').update(s).digest('hex');
const body = hash('synthetic host comparison');
const catalogue = {
  scope:{ site:'practice', stage:'test', installation:'primary', publisher:'wiblet-works', contract:1, plugin:'forms', version:'1.1.0',
    pin:'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341',
    release:'spring', generation:2, candidate:hash('three placements') },
  instances:[
    { instance:'question',schema:'c96e3ad26931808ee6a50c962f1c2210327c938430865b0f24610e2ea13a2b4e',operation:hash('send') },
    { instance:'enquiry',schema:'e135bf8f277757e6f2f9561b2b79c155c6ccc9416641b6f9893a04d8f31087c8',operation:hash('send') },
  ],
  placements:[
    { placement:'intro',page:'home',path:'/',file:hash('home'),instance:'question' },
    { placement:'footer',page:'contact',path:'/contact',file:hash('contact'),instance:'question' },
    { placement:'main',page:'contact',path:'/contact',file:hash('contact'),instance:'enquiry' },
  ],
};
function lab() {
  const data = structuredClone(catalogue);
  const secret = randomBytes(32);
  let time = 100;
  const start = () => instanceModelV1(data,secret,() => time);
  const model = start();
  function grant(instance, revision, defaults, value) {
    return { binding:model.binding,owner:true,expires:200,instance,revision,defaults,
      schema:data.instances.find(i => i.instance === instance)?.schema ?? null,
      value:value === null ? 'inherit' : hash(JSON.stringify([value.rush,value.alerts])) };
  }
  return { model,grant,start,data,advance:n => time+=n };
}
const on = { rush:1,alerts:true };
const off = { rush:2,alerts:false };

test('two placements share one rolling count, other instance stays independent', () => {
  const { model:m,grant,advance,data } = lab();
  m.edit(grant('question',0,0,on),on);
  const key = m.issue('intro');
  data.placements[0].path = '/invented';
  const a = m.accept('intro',key,body);
  assert.deepEqual(a.receipt.source,{ ...catalogue.scope,...catalogue.instances[0],...catalogue.placements[0] });
  assert.equal(a.receipt.decision,'check-grant');
  assert.throws(() => { a.receipt.source.page = 'contact'; });
  assert.throws(() => { a.receipt.policy.alerts = false; });
  assert.throws(() => { a.receipt.count = 10; });
  assert.deepEqual(m.accept('intro',key,body),{ receipt:a.receipt,fresh:false });
  assert.throws(() => m.accept('intro',key,hash('changed')));
  const b = m.accept('footer',m.issue('footer'),body).receipt;
  assert.notEqual(a.receipt.id,b.id);
  assert.equal(b.source.path,'/contact');
  assert.equal(b.count,2);
  assert.equal(b.decision,'held');
  const c = m.accept('main',m.issue('main'),body).receipt;
  assert.equal(c.count,1);
  assert.equal(c.decision,'off');
  advance(60);
  assert.equal(m.accept('footer',m.issue('footer'),body).receipt.count,1);
});

test('placement is signed even when instance and comparison match', () => {
  const { model:m,advance } = lab();
  const token = m.issue('intro');
  for (const slot of ['footer','main','/','unknown']) assert.throws(() => m.accept(slot,token,body));
  const fake = token.slice(0,30)+(token[30] === 'A' ? 'B' : 'A')+token.slice(31);
  assert.throws(() => m.accept('intro',fake,body));
  assert.equal(m.accept('intro',token,body).receipt.count,1);
  assert.throws(() => m.accept('footer',token,body));
  advance(86400);
  assert.throws(() => m.accept('intro',token,body));
});

test('re-check every signed source component with the same synthetic key', () => {
  for (const [part,changes] of [
    ['scope',{ site:'other',stage:'dev',installation:'second',publisher:'other',contract:2,plugin:'poll',version:'2.0.0',
      pin:hash('other'),release:'winter',generation:3,candidate:hash('later') }],
    ['instances',{ schema:hash('v2'),operation:hash('other') }],
    ['placements',{ page:'news',path:'/news',file:hash('changed'),instance:'enquiry' }],
  ]) for (const [k,v] of Object.entries(changes)) {
    const { model:m,data,start } = lab();
    (part === 'scope' ? data.scope : data[part][0])[k] = v;
    assert.throws(() => start().accept('intro',m.issue('intro'),body),k);
  }
});

test('explicit defaults snapshot, overrides, no fanout or retrospective intent', () => {
  const { model:m,grant } = lab();
  m.edit(grant(null,0,0,on),on);
  const key = m.issue('footer');
  const first = m.accept('footer',key,body).receipt;
  assert.equal(first.decision,'off');
  const inherit = grant('question',0,1,null);
  const snapshot = m.edit(inherit,null);
  assert.throws(() => m.edit(inherit,null));
  assert.equal(snapshot.alerts,true);
  m.edit(grant(null,1,1,off),off);
  assert.throws(() => m.edit(grant('question',1,1,off),off));
  assert.deepEqual(m.accept('footer',key,body),{ fresh:false,receipt:first });
  assert.equal(m.accept('main',m.issue('main'),body).receipt.policy.revision,0);
  assert.equal(m.accept('intro',m.issue('intro'),body).receipt.policy,snapshot);
  m.edit(grant('question',1,2,{ ...off,rush:6 }),{ ...off,rush:6 });
  assert.equal(m.accept('intro',m.issue('intro'),body).receipt.decision,'off');
});

test('reject stale authority, unrelated schemas and unreviewed settings', () => {
  const { model:m,grant,data,start,advance } = lab();
  const g = grant('question',0,0,on);
  for (const patch of [{ owner:false },{ schema:hash('other') },{ revision:2 },{ instance:'enquiry' }])
    assert.throws(() => m.edit({ ...g,...patch },on));
  data.scope.stage = 'production';
  const prod = start();
  assert.throws(() => prod.edit(g,on));
  for (const value of [off,{...on,route:'arbitrary'},{...on,rush:61},{...on,alerts:1}])
    assert.throws(() => m.edit(g,value));
  advance(100);
  assert.throws(() => m.edit(g,on));
});

test('second plugin with equal schemas and distinct instance identities', () => {
  const { data,start } = lab();
  Object.assign(data.scope,{ plugin:'survey',pin:hash('survey') });
  data.instances.forEach(i => { i.schema = hash('choice'); i.operation = hash('vote'); });
  const m = start();
  for (const slot of ['intro','main']) {
    const { receipt } = m.accept(slot,m.issue(slot),body);
    assert.equal(receipt.source.plugin,'survey');
    assert.equal(receipt.count,1);
  }
  data.placements.push(data.placements[0]);
  assert.throws(start);
  data.placements.pop();
  data.placements[2].file = hash('wrong');
  assert.throws(start);
  data.placements.pop();
  data.instances.push(data.instances[0]);
  assert.throws(start);
});
