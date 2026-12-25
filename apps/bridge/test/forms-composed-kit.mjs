// Synthetic host composition only. Snapshot the host modules, never execute package sources.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stageFormPolicy } from '../../../internal/plugin/form-policy-stage.mts';

const signed = '913d8342aa57827120664360630758b7cfe1d888';
const compiler = '4c23e35c72ecfbe92b0bff6035c9472d58bbb3ac';
const notice = 'ba6142509affc3967ea912fe6beb6a408bb40759';
const registry = '90549fb470e817084535cea76ab50e7d608199d9';
const root = new URL('../../../',import.meta.url);
const git = (...args) => execFileSync('git',['--no-replace-objects',...args],
  { cwd:root,env:{ ...process.env,GIT_NO_LAZY_FETCH:'1' } });
const blob = (rev,path) => git('cat-file','blob',rev+':'+path);
const hash = value => createHash('sha256').update(value).digest('hex');
const { parse } = createRequire(new URL('tools/docs-site/package.json',root))('parse5');

function snapshot(t) {
  const dir = mkdtempSync(fileURLToPath(new URL('./.forms-composed-',import.meta.url)));
  t.after(() => rmSync(dir,{ recursive:true,force:true }));
  function capture(rev,base,names) {
    for (const name of names) {
      const path = base+'/'+name;
      mkdirSync(dirname(join(dir,path)),{ recursive:true });
      writeFileSync(join(dir,path),blob(rev,path),{ flag:'wx' });
    }
  }
  capture(signed,'internal/plugin',['declarations.mts','validate.mts','operations.mts','release-check.mts']);
  capture(signed,'internal/bridge',['visit.ts','link.ts','post.ts','private.ts']);
  capture(signed,'internal/publishing',['delivery.ts','build.ts']);
  capture(compiler,'internal/publishing',['form.ts','attempt.ts','attempt-page.ts']);
  capture(signed,'apps/bridge/src',['visits.ts','pending-form.ts','folder.ts','plugin-operation-scope.ts',
    'plugin-operations.ts','plugin-operations.sql','live.sql']);
  capture(signed,'apps/bridge/test',['plugin-operations-stage.ts','plugin-operations-docker.ts','plugin-operations-kit.ts']);
  capture(registry,'internal/plugin',['providers.mts']);
  capture(notice,'apps/bridge/src',['notices.ts','job-store.ts','jobs.ts','clock.ts']);
  return path => import(pathToFileURL(join(dir,path)).href);
}

export async function composed(t) {
  const load = snapshot(t);
  const { validatePlugins } = await load('internal/plugin/validate.mts');
  const { operationEngine } = await load('internal/plugin/operations.mts');
  const { postgresOperations } = await load('apps/bridge/src/plugin-operations.ts');
  const { visits } = await load('apps/bridge/src/visits.ts');
  const { pendingForms } = await load('apps/bridge/src/pending-form.ts');
  const { withStage } = await load('apps/bridge/test/plugin-operations-stage.ts');
  const { withNotice } = await load('apps/bridge/src/notices.ts');
  const { canonical,digestOf } = await load('internal/publishing/delivery.ts');
  const { candidate } = await load('internal/publishing/build.ts');
  const builder = await load('internal/publishing/form.ts');
  const attempts = await load('internal/publishing/attempt.ts');
  const { sealAttemptPage } = await load('internal/publishing/attempt-page.ts');
  const tree = '2df1f8b989aa06e9c5345e7927cb2e8021421771:plugins/forms-1.1.0';
  const files = new Map(git('ls-tree','-rz','--name-only',tree).toString().split('\0').filter(Boolean)
    .map(path => [path,git('cat-file','blob',tree+'/'+path)]));
  const [pin] = validatePlugins([files]);
  assert.equal(pin.digest,'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341');
  const manifest = JSON.parse(files.get('plugin.json'));
  const schema = hash(JSON.stringify(manifest.tables));
  const review = { ...pin,format:1,requirements:hash(files.get('plugin.json')),schema };
  const examples = ['enquiry','question'].map(id => {
    const text = files.get('site/'+id+'.ts.example').toString();
    const privacy = text.match(/^const privacy = '([^']+)'$/m)[1];
    const fields = Object.fromEntries([...text.matchAll(/^    (\w+): (line|long|email|date)\('([^']+)'\),$/gm)]
      .map(([,key,kind,label]) => [key,builder[kind](label)]));
    return builder.form(id,{ to:'forms.send',privacy,fields });
  });
  const compile = items => builder.compileForms({ files,pin,compiler:'1.0.0',draw:hash('draw') },items,'release');
  const output = compile(examples), { snapshot:build } = output;
  assert.equal(build.digest,'7d100b5b2bd05e5650cd68619cf712a1b41f2dbd7a40d3997f171d621d2d2842');
  const text = JSON.stringify(build.build);
  const forms = examples.map(({ id,to,fields },i) => ({ id,to,digest:build.forms[i].digest,initial:'new',answers:'more',
    fields:Object.entries(fields).map(([id,field]) => ({ id,...field })) }));
  const placements = examples.map((item,i) => {
    // Each page has one placement. Check the bytes and target against the complete two-form build.
    const single = compile([item]);
    assert.equal(single.html[0],output.html[i]);
    assert.deepEqual(single.snapshot.forms[0],build.forms[i]);
    const page = Buffer.from('<!doctype html><title>Practice</title><main>'+single.html[0]+'</main>');
    return { path:'/'+item.id, file:hash(page), respond:sealAttemptPage(page,single,parse) };
  });
  const pages = { format:1,design:build.build.draw,content:hash('practice'),media:[],missing:hash('missing'),
    pages:placements.map(({ path,file },i) => ({ path,file,label:forms[i].id,sends:true })) };
  const reviewed = candidate(text,pages,null);
  const scope = { site:'example',stage:'test',database:randomUUID(),generation:1,layout:hash('layout'),schema,pin,
    candidate:'sha256:'+reviewed.digest };
  const adapter = postgresOperations(scope,randomBytes(32),[files],forms);
  const engine = operationEngine(scope,[files],forms);
  const release = { site:scope.site,stage:scope.stage,database:scope.database,generation:1,epoch:1,
    plugin:pin.id,pin:pin.digest,candidate:scope.candidate,binding:adapter.binding };
  const definitions = forms.map(({ id,digest,fields }) => ({ form:id,digest,fields:fields.map(q => q.id) }));
  const secret = randomBytes(32);
  const checks = forms.map(({ id,digest,to },i) => ({
    action:'admit-form',grantee:'test-visitor',right:'visitor',site:scope.site,stage:scope.stage,database:scope.database,
    release:'practice',generation:1,bundle:digestOf(pages),content:pages.content,candidate:scope.candidate,
    privateDigest:reviewed.digest,review,operation:to,operationDigest:build.operations[0].digest,
    path:placements[i].path,file:placements[i].file,form:id,digest,
  }));
  const slots = checks.map(check => {
    const pending = pendingForms('test',secret,attempts);
    return body => pending.take(pending.hold(check,body),check,text);
  });
  function issue(path) {
    const i = placements.findIndex(p => p.path===path);
    assert.ok(i>=0);
    const response = placements[i].respond('GET',target => attempts.issueAttempt(
      { site:scope.site,stage:'test',...target },secret,Math.floor(Date.now()/1000),randomBytes(16)));
    assert.equal(response.headers['cache-control'],'private, no-store');
    return response.body.toString().match(/name="wiblet-key" value="([^"]+)"/)[1];
  }
  function posted(path,key,fields) {
    const i = placements.findIndex(p => p.path===path);
    assert.ok(i>=0);
    const parsed = slots[i](new URLSearchParams([['wiblet-key',key],...Object.entries(fields)]).toString());
    assert.equal(parsed.kind,'attempt');
    const { attempt } = parsed;
    const decision = { ...scope,operation:forms[i].to,kind:'visitor',enabled:true,key:attempt.key,trapped:false,
      digest:attempt.digest,issued:Date.now()-1000 };
    const input = { form:attempt.form,digest:attempt.digest,fields:attempt.fields };
    const plan = engine.plan(decision,JSON.stringify({ operation:decision.operation,input }));
    assert.equal(plan.kind,'add');
    return { attempt,decision,plan };
  }
  return { scope,adapter,release,definitions,manifest,issue,posted,withStage,visits,withNotice,
    jobs:blob(notice,'apps/bridge/recovery/jobs.sql').toString(),
    notices:blob(notice,'apps/bridge/recovery/notices.sql').toString(),
    schema:readFileSync(new URL('internal/plugin/form-policy-stage.sql',root),'utf8') };
}

// Test-only host. The office binding is an opaque reference. No address or transport exists.
export function bindLab(lab,inTurn) {
  const { scope,release,definitions,adapter,manifest,visits,withNotice } = lab;
  const { site,stage,database:name } = scope;
  const consumer = { ...scope.pin,contract:1 };
  const provider = { publisher:'example',id:'capture',contract:1,version:'1.0.0',digest:hash('capture') };
  const [use] = manifest.uses;
  const binding = { site,stage,provider,generation:1,service:use.service,major:use.major };
  const registration = { site,stage,installed:true,enabled:true };
  const offer = { service:use.service,major:use.major,sender:'sender',secret:'key' };
  const registry = { site,stage,generation:1,bindings:[binding],
    registrations:[{ ...registration,pin:consumer,uses:[use] },{ ...registration,pin:provider,provides:[offer] }],
    ownerGrants:[{ ...binding,...use,consumer,right:'notify',sender:offer.sender,secret:offer.secret }] };
  const actor = randomUUID();
  const routes = new Map(definitions.map(({ form,digest }) => [form,{ release,form,digest,generation:1,
    approval:hash(JSON.stringify([release,form,digest,randomUUID()])) }]));
  const proofs = new Map();
  const policy = stageFormPolicy(release,{
    reviewed:async (_,current) => { assert.deepEqual(current,release); return definitions; },
    owner:async (_,current,edit) => {
      assert.deepEqual(current,release);
      const proof = proofs.get(edit.form);
      assert.deepEqual(proof?.edit,edit);
      return proof;
    },
    route:async (_,current,form,digest) => {
      assert.deepEqual(current,release);
      const mapping = routes.get(form);
      return mapping?.digest===digest ? mapping : undefined;
    },
  });
  async function configure(form,revision,alerts) {
    const definition = definitions.find(d => d.form===form);
    assert.ok(definition);
    const edit = { ...definition,fields:['message'],revision,alerts };
    const route = routes.get(form);
    proofs.set(form,{ release,actor,edit,route,expires:Date.now()+60000 });
    try { return await inTurn(db => policy.saveIn(db,edit)); }
    finally { proofs.delete(form); }
  }

  function admission(form,gate) {
    return (store,source) => {
      assert.deepEqual(source,{ site,stage,name,consumer });
      if (gate.status!=='eligible') return {
        check:store.check,
        async run(db,attempt,taken) {
          assert.ok(['off','unavailable'].includes(gate.status));
          await store.run(db,attempt,taken);
          await db.query('INSERT INTO notice_trial.decisions(receipt,status,job,decision) VALUES ($1,$2,$3,$4)',
            [taken.receipt,gate.status,null,{ event:taken.receipt,status:gate.status }]);
        },
      };
      const mapping = routes.get(form);
      assert.deepEqual(gate.route,{ generation:mapping.generation,approval:mapping.approval });
      return withNotice(store,{ site,stage,name,epoch:1,consumer,registry,
        render:selected => {
          assert.deepEqual(selected.consumer,consumer);
          assert.equal(selected.notice.recipient,'office');
          return JSON.stringify({ template:use.template,route:mapping.approval });
        },
      });
    };
  }

  const secret = randomBytes(32).toString('hex');
  async function submit(path,key,fields) {
    // Only the verified placement can select the form and its host policy.
    const { attempt,decision } = lab.posted(path,key,fields);
    const review = async () => structuredClone(decision);
    const checked = adapter.visitorAct(decision,review);
    const act = {
      check:checked.check,
      async run(db,actual,taken) {
        assert.deepEqual({ ...actual.fields },{ ...attempt.fields });
        assert.equal(actual.form,attempt.form);
        assert.equal(actual.digest,attempt.digest);
        const event = { form:actual.form,digest:actual.digest,receipt:taken.receipt,eligible:!decision.trapped };
        await policy.admitIn(db,event,async (client,gate) => {
          assert.equal(db,client);
          const write = adapter.visitorAct(decision,review,admission(actual.form,gate));
          await write.run(client,actual,taken);
        });
      },
    };
    return visits({ secret,inTurn,acts:{ [decision.operation]:act },
      policyIn:async () => ({ open:{ [attempt.form]:{ to:decision.operation } },age:()=>0,seconds:30 }),
    }).take(attempt);
  }
  return { policy,configure,submit,route:form => routes.get(form)?.approval,
    revoke:form => routes.delete(form) };
}
