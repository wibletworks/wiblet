import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePlugins } from '../validate.mts';
import { inspectNavigation, type Registry } from './sidecar.mts';
import { projectNavigation, type Decision, type Installation } from './project.mts';

const guide = readFileSync(new URL('../../../docs/architecture/02a-plugin-system.md',import.meta.url),'utf8');
const forms = JSON.parse(guide.split('```json\n')[1]!.split('```')[0]!);
const page = {right:'read',read:'read',count:['new'],tabs:['new','open','handled','spam'],actions:['export']};
const draft = {version:1,icon:'form',place:'visitors',things:{form:{one:'form',many:'Forms'}},
  pages:{all:{title:'All submissions',...page},one:{each:'form',...page}},
  menu:[{pages:['all']},{label:'Forms',pages:['one']}]};
const menu = {v:1,stage:'test',action:'menu'};
const open = {v:1,stage:'test',action:'open',page:'one',thing:'contact'};
const who = {actor:'reader',session:'first',grant:2};
const revision='b'.repeat(64);
function setup(admin:unknown=draft, manifest=forms, overrides:Partial<Registry>={}) {
  const files = new Map([['plugin.json',Buffer.from(JSON.stringify(manifest))],['guides/use.md',Buffer.from('Use')],
    ['guides/build.md',Buffer.from('Build')],['site/demo',Buffer.from('offline')]]);
  if (admin !== null) files.set('admin.json',Buffer.from(typeof admin === 'string' ? admin : JSON.stringify(admin)));
  const pin = validatePlugins([files])[0]!;
  const registry:Registry={site:'demo',stage:'test',generation:5,plugin:pin.id,pin:pin.digest,kind:'form',operations:[
    {id:'read',right:'read',version:1,public:true,aside:false},
    {id:'export',right:'export',version:1,public:false,aside:false}
  ],...overrides};
  const catalog = inspectNavigation(files,registry);
  const scope: Installation['scope'] = {site:'demo',stage:'test',plugin:pin.id,pin:pin.digest,
    revision:registry.project?.revision ?? null,generation:5};
  const source:Installation = {scope,status:'ready',kind:registry.kind,
    things:['contact','hall','hidden'].map(id=>({id,name:id.toUpperCase(),closed:id==='hall'})),
    records:['contact','contact','hall','hidden'].map((thing,i)=>({ref:'r'+i,thing,table:'enquiry',state:'new'}))};
  const grant:Decision = {scope:{...scope},identity:{...who},enabled:true,expires:900,rights:['read','export'],
    settings:false,configure:[],public:[pin.id+'.read'],operations:[
      {id:pin.id+'.read',right:'read',version:1,targets:['contact','hall'],refs:['r0','r2','r3'],
        counts:true,state:true,aside:false,available:true},
      {id:pin.id+'.export',right:'export',version:1,targets:['contact'],refs:[],
        counts:false,state:false,aside:false,available:false}
    ]};
  function ask(body:object=menu) {
    return JSON.parse(JSON.stringify(projectNavigation(catalog,source,who,grant,JSON.stringify(body),500)));
  }
  return {files,registry,pin,catalog,source,grant,ask};
}
const missing = {v:1,status:'unavailable'};
test('optional sidecar is digest covered, pinned, unique and separate from the closed plugin declaration',()=>{
  const base=setup(null), f=setup();
  assert.equal(base.catalog,null);
  assert.notEqual(base.pin.digest,f.pin.digest);
  assert.throws(()=>inspectNavigation(f.files,base.registry));
  assert.throws(()=>inspectNavigation(f.files,f.registry,[],[base.pin]));
  assert.throws(()=>setup(JSON.stringify(draft).replace('"pages":','"p\\u0061ges":{},"pages":')));
  assert.throws(()=>setup(JSON.stringify(draft).replace('"version":1','"version":1.0000000000000001')));
  assert.throws(()=>setup(draft,{...forms,admin:draft}));
  base.files.set('Admin.json',Buffer.from('{}'));
  assert.throws(()=>inspectNavigation(base.files,{...base.registry,pin:validatePlugins([base.files])[0]!.digest}));
});
test('whole declaration refused on unsupported syntax, ambiguous routes, rights, tables and operation mismatch',()=>{
  for(const patch of [{version:2},{icon:'other'},{place:'other'},{style:'x'},{url:'/x'},{script:'x'},
    {things:{form:{one:'a',many:'b'},calendar:{one:'c',many:'d'}}},
    {menu:[{pages:['all','one','one']}]},{menu:[{pages:['all','missing']}]},{menu:[{pages:['one']}]},
    {menu:[{label:'<b>Forms</b>',pages:['all','one']}]},
    {pages:{settings:draft.pages.all}},{pages:{all:{...draft.pages.all,under:'one'},one:{...draft.pages.one,under:'all'}}},
    {pages:Object.fromEntries(Array.from({length:9},(_,i)=>['p'+i,draft.pages.all]))}])
    assert.throws(()=>setup({...draft,...patch}));
  for(const patch of [{read:'unknown'},{right:'handle'},{read:'export'},{actions:['read']},{actions:['sort']},
    {actions:['export','export']},{tabs:['open']},{tabs:['new','aside']},{count:['aside']},{tabs:['new','bogus']},
    {title:'javascript:go'},{title:'<script>'},{frame:'custom'},{each:'calendar'},{under:'absent'}])
    assert.throws(()=>setup({...draft,pages:{...draft.pages,all:{...draft.pages.all,...patch}}}));
  assert.throws(()=>setup(draft,forms,{kind:'calendar'}));
  const {registry}=setup();
  registry.operations[0]!.version=2;
  assert.throws(()=>setup(draft,forms,registry));
});
test('authorized union counts each ref once, withholds counts independently and hides inaccessible instances',()=>{
  const {ask,source,grant}=setup();
  const first=ask();
  assert.equal(first.groups[0].items[0].count,2);
  assert.deepEqual(first.groups[0].items[0].actions,[]);
  assert.equal(first.groups[1].items[0].count,1);
  assert.equal(first.groups[1].items[1].word,'Closed');
  assert.equal(first.groups[1].items[1].count,undefined);
  assert.deepEqual(ask(open).item.actions,[{id:'forms.export',right:'export',version:1,available:false}]);
  source.things[2]!.name='Changed hidden';
  source.records.pop();
  source.records[1]!.state='handled';
  assert.deepEqual(ask(),first);
  assert.deepEqual(ask({...open,thing:'hidden'}),missing);
  assert.deepEqual(ask({...open,thing:'absent'}),missing);
  grant.operations[0]!.refs=[];
  assert.equal(ask(open).item.count,0);
  grant.operations[0]!.counts=false;
  assert.equal('count' in ask(open).item,false);
  grant.operations[1]!.version=2;
  assert.deepEqual(ask(open).item.actions,[]);
});
test('every request checks exact stage, current grant, pin, actor and session including direct lookup',()=>{
  const {source,grant,ask}=setup();
  for (const q of [{...menu,stage:undefined},{...open,stage:'production'},{...open,thing:'settings'},
    {...open,page:'all'},{...open,thing:null},{...open,operation:'read'},{...menu,limit:26}]) assert.deepEqual(ask(q),missing);
  for(const changed of [{site:'other'},{pin:'x'},{stage:'dev'},{generation:4},{revision}]) {
    grant.scope={...source.scope,...changed} as Installation['scope'];
    assert.deepEqual(ask(),missing);
  }
  grant.scope={...source.scope};
  for(const change of [{actor:'other'},{session:'new'},{grant:3}]) {
    grant.identity={...who,...change};
    assert.deepEqual(ask(open),missing);
  }
  grant.identity={...who};
  for(const status of ['off','quarantine'] as const) {
    source.status=status;
    assert.deepEqual(ask(),missing);
  }
  source.status='ready';
  grant.enabled=false;
  assert.deepEqual(ask(open),missing);
  grant.enabled=true;
  grant.rights=[];
  assert.deepEqual(ask(menu),missing);
  assert.deepEqual(ask(open),missing);
});
test('complete snapshot supports local search and stable routes through 128 instances, collisions and overflow fail',()=>{
  const {ask,source,grant}=setup();
  source.things=Array.from({length:128},(_,i)=>({id:'item-'+i,name:'Entry '+i,closed:false}));
  grant.operations[0]!.targets=source.things.map(x=>x.id);
  source.records=[];
  const snapshot=ask();
  assert.equal('next' in snapshot || 'cursor' in snapshot,false);
  const items: {thing:string;label:string}[]=snapshot.groups[1].items;
  assert.equal(items.length,128);
  assert.deepEqual(items.map(x=>x.thing),source.things.map(x=>x.id).sort());
  assert.equal(items.find(x=>x.label.toLowerCase().includes('entry 127'))?.thing,'item-127');
  for (const extra of [{offset:0},{limit:25},{query:'ENTRY 127'},{cursor:null}])
    assert.deepEqual(ask({...menu,...extra}),missing);
  const q={...open,thing:'item-127'};
  source.things[127]!.name='Renamed';
  assert.equal(ask(q).item.label,'Renamed');
  assert.equal(ask().groups[1].items.find((x:{thing:string})=>x.thing===q.thing).label,'Renamed');
  assert.equal(items.find(x=>x.thing===q.thing)?.label,'Entry 127');
  source.things[127]!.id='settings';
  assert.deepEqual(ask(),missing);
  source.things[127]!.id='item-0';
  assert.deepEqual(ask(),missing);
  source.things[127]!.id='item-127';
  source.things.push({id:'overflow',name:'More',closed:false});
  assert.deepEqual(ask(),missing);
});
test('aside is a host filter only, parent must be visible, settings require declared settings and host access',()=>{
  const {registry}=setup();
  registry.operations[0]!.aside=true;
  const admin={...draft,pages:{...draft.pages,child:{...draft.pages.one,tabs:['new','aside'],under:'one'}}};
  const notice=readFileSync(new URL('../../../docs/plugins/declarations.md',import.meta.url),'utf8');
  const consumer=JSON.parse(notice.split('```json\n')[1]!.split('```')[0]!);
  const f=setup(admin,{...forms,...consumer},{operations:registry.operations});
  const q={...open,page:'child'};
  assert.deepEqual(f.ask(q).item.tabs,['new']);
  f.grant.operations[0]!.aside=true;
  f.grant.configure=['contact'];
  f.grant.settings=true;
  assert.deepEqual(f.ask(q).item.tabs,['new','aside']);
  assert.deepEqual(f.ask(q).item.under,{page:'one',thing:'contact'});
  assert.equal(f.ask(q).item.settings,true);
  assert.equal(f.ask().settings,true);
  f.grant.operations[0]!.targets=[];
  assert.deepEqual(f.ask(q),missing);
});
test('project namespace needs approved revision, public operation and its own explicit ceiling',()=>{
  const project={revision,name:'Example',pages:{questions:{title:'Questions',right:'read',read:'read',count:['new']}}};
  const {ask,grant}=setup(draft,forms,{project});
  const page='site.forms.questions';
  const q={...open,page,thing:null};
  assert.deepEqual(ask(q),missing);
  grant.project={[page]:{targets:['contact'],refs:['r0','r1'],counts:true,actions:[]}};
  assert.equal(ask(q).item.count,1);
  grant.public=[];
  assert.deepEqual(ask(q),missing);
  assert.equal(ask().groups.length,2);
  assert.throws(()=>setup(draft,forms,{project:{...project,pages:{questions:{...draft.pages.all}}}}));
});
test('unrelated guestbook with no form column or instances uses the same operation registry',()=>{
  const manifest={...forms,id:'guestbook',tables:{entry:{columns:{text:'long?',state:['new','shown']},
    personal:['text'],list:['text'],keep:[{in:['new','shown'],days:10}]}},
    rights:{read:'Read'},operations:{read:{do:'list',by:'read',of:'entry'}}};
  const small={version:1,icon:'entries',place:'visitors',pages:{all:{title:'Guestbook',right:'read',read:'read'}}};
  const f=setup(small,manifest,{kind:null,operations:[{id:'read',right:'read',version:1,public:true,aside:false}]});
  f.source.things=[];
  f.source.records=[];
  f.grant.operations[0]!.targets=[null];
  assert.equal(f.ask().groups[0].items[0].read.id,'guestbook.read');
  assert.equal(f.ask().groups.length,1);
});
test('registry cannot move with a matching installation and grant to another stage or generation',()=>{
  const {source,grant,ask}=setup();
  grant.scope.stage=source.scope.stage='dev';
  assert.deepEqual(ask({...menu,stage:'dev'}),missing);
  grant.scope.stage=source.scope.stage='test';
  grant.scope.generation=source.scope.generation=7;
  assert.deepEqual(ask(),missing);
});
test('operation availability and expiry remove privileged information even on a direct route',()=>{
  const {grant,ask}=setup();
  grant.operations[0]!.available=false;
  assert.deepEqual(ask(open),missing);
  grant.operations[0]!.available=true;
  grant.operations[0]!.state=false;
  assert.deepEqual(ask(open).item.tabs,[]);
  assert.equal('count' in ask(open).item,false);
  grant.operations[1]!.available=true;
  assert.equal(ask(open).item.actions[0].available,true);
  grant.operations[1]!.right='read';
  assert.deepEqual(ask(open).item.actions,[]);
  grant.expires=500;
  assert.deepEqual(ask(open),missing);
});

test('oversized expanded menus fail as a whole without a prefix or cursor',()=>{
  const pages=Object.fromEntries(Array.from({length:8},(_,i)=>['page-'+i,draft.pages.one]));
  const {ask,source,grant}=setup({...draft,pages,menu:[{pages:Object.keys(pages)}]});
  source.records=[];
  source.things=Array.from({length:128},(_,i)=>({id:'item-'+i,name:'Item '+i,closed:false}));
  grant.operations[0]!.targets=source.things.map(x=>x.id);
  assert.deepEqual(ask(),missing);
});
test('a fresh snapshot omits revoked names and counts, unknown stage and full revocation clear all data',()=>{
  const {ask,grant}=setup();
  assert.equal(ask().groups[0].items[0].count,2);
  grant.operations[0]!.targets=['hall'];
  const reduced=ask();
  assert.equal(reduced.groups[0].items[0].count,1);
  assert.deepEqual(reduced.groups[1].items.map((x:{thing:string})=>x.thing),['hall']);
  assert.doesNotMatch(JSON.stringify(reduced),/contact/i);
  assert.deepEqual(ask(open),missing);
  assert.deepEqual(ask({...menu,stage:'unknown'}),missing);
  grant.enabled=false;
  assert.deepEqual(ask(),missing);
});
