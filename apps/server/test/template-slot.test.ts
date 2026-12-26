import test from 'node:test';
import assert from 'node:assert/strict';
import {templateSlot,readTemplate} from '../src/template-slot.ts';
import {templatePage} from '../../admin/src/template-page.ts';

const pin='a'.repeat(64);
const subject={site:'garden',installation:'home',session:{id:'active',actor:'operator'}};
const key={stage:'test',id:'guestbook',pin};
const docs=JSON.stringify({...key,action:'guides'});
const wire=(ticket:string|null)=>JSON.stringify({...key,action:'browse',ticket});
function setup(){
  const slot=templateSlot(),abort=new AbortController();
  let active=true,reads=0;
  const scope={site:subject.site,stage:'test',person:'operator',plugin:key.id,pin};
  const props=templatePage(scope,{...scope,name:'Guestbook',operation:'guestbook.browse',
    lines:[{id:'1',state:'new',values:{form:'welcome'}}]})!;
  const host=slot.mount({...subject,pin,plugin:key.id,expires:Date.now()+60000,signal:abort.signal,
    async current(){
      if(!active)throw Error();
      return {name:'Guestbook',guides:[{path:'guides/use.md',text:'Visitor guide'},{path:'guides/build.md',text:'Build guide'}]};
    }});
  return {reader:slot.reader,host,abort,withdraw:()=>{active=false;},async run(){reads++;return props;},count:()=>reads};
}

test('installed menu and exact Test page admit the original management session only',async()=>{
  const f=setup();
  assert.equal((await f.reader.menu(subject))?.ticket,null);
  await assert.rejects(f.reader.read(subject,wire(null)));
  f.host.arm(f.run);
  const menu=(await f.reader.menu(subject))!;
  assert.ok(menu.ticket);
  const request=wire(menu.ticket);
  for(const change of [{installation:'other'},{site:'elsewhere'},{session:{...subject.session,id:'other'}},
    {session:{...subject.session,actor:'member'}}]){
    assert.equal(await f.reader.menu({...subject,...change}),undefined);
    await assert.rejects(f.reader.read({...subject,...change},request));
  }
  for(const input of [request.replace('test','production'),request.replace('guestbook','forms'),
    request.replace(pin,'b'.repeat(64)),request.replace('browse','mark'),request+' ',request.replace('{','{"stage":"test",')])
    await assert.rejects(f.reader.read(subject,input));
  assert.ok('guides' in await f.reader.read(subject,docs));
  assert.equal(f.count(),0);
  const results=await Promise.allSettled([f.reader.read(subject,request),f.reader.read(subject,request)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(f.count(),1);
  await assert.rejects(f.reader.read(subject,request));
  assert.equal((await f.reader.menu(subject))?.ticket,null);
});
test('withdrawal during a read discards the result and the approval',async()=>{
  for(const lost of ['authority','signal','mount']){
    const f=setup();
    f.host.arm(async()=>{
      if(lost==='authority')f.withdraw();
      if(lost==='signal')f.abort.abort();
      if(lost==='mount')f.host.close();
      return f.run();
    });
    const menu=(await f.reader.menu(subject))!;
    await assert.rejects(f.reader.read(subject,wire(menu.ticket)));
    assert.equal(await f.reader.menu(subject),undefined);
    await assert.rejects(f.reader.read(subject,docs));
  }
});

test('a session change after a committed operation withholds the result without a retry',async()=>{
  const f=setup();
  f.host.arm(f.run);
  const request=wire((await f.reader.menu(subject))!.ticket);
  let calls=0;
  const current=async()=>++calls===1?subject.session:{...subject.session,id:'replaced'};
  await assert.rejects(readTemplate(f.reader,subject.installation,subject.site,current,request));
  assert.equal(f.count(),1);
  await assert.rejects(readTemplate(f.reader,subject.installation,subject.site,async()=>subject.session,request));
  assert.equal(f.count(),1);
});
