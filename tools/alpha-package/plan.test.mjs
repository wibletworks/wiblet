import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, realpathSync, existsSync, mkdtempSync, rmSync, cpSync} from 'node:fs';
import {join, posix, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createRequire, stripTypeScriptTypes} from 'node:module';
import {createHash} from 'node:crypto';
import {root, verifyRuntime, imagePlugins, verifyImagePlugins, signedHostFile, modules, scripts, prepare, checkForms} from './prepare.mjs';
import {gaps} from './check-runtime.mjs';

const read = file => readFileSync(join(root,file),'utf8');
const docker = read('Dockerfile').replaceAll(/\\\n/g, ' ');
const allowed = read('.dockerignore').split('\n').filter(line=>line.startsWith('!')).map(line=>line.slice(1));

test('the frozen runtime includes the corrected Keeper and excludes only packaging paths',()=>{
  const tree=execFileSync('git',['write-tree'],{cwd:root}).toString().trim();
  const rows=execFileSync('git',['--no-replace-objects','ls-tree','-rz',tree],{cwd:root});
  verifyRuntime(rows);
  const changed=Buffer.from(rows);
  const keeper=changed.indexOf('\tapps/bridge/src/keeper-off.ts\0');
  assert.ok(keeper>0);
  changed[keeper-1]^=1;
  assert.throws(()=>verifyRuntime(changed),/Runtime differs/);
});

test('management is local to prepare and the loopback workbench, stage roles stay separate',()=>{
  const compose = read('compose.yaml');
  const sections = compose.split(/^  (?=[\w-]+:\n)/m);
  const env = sections.filter(s=>s.includes('WIBLET_MANAGEMENT'));
  assert.deepEqual(env.map(s=>s.split(':')[0]), ['prepare','wiblet']);
  for (const s of env) assert.ok(s.includes('WIBLET_MANAGEMENT: "${WIBLET_MANAGEMENT-local-demo}"'));
  for(const section of env) {
    const script=section.match(/command: .*?'([^']+)'/)[1].replaceAll('$$','$');
    for(const mode of ['', 'production', 'local-demo']) {
      const run=()=>execFileSync('/bin/sh',['-ec',script.replace('exec wiblet ','exec /bin/echo ')],{env:{WIBLET_MANAGEMENT:mode}});
      if(mode==='local-demo') assert.equal(run().toString().trim(),section===env[0]?'prepare':'start');
      else assert.throws(run,{status:64});
    }
  }
  assert.match(env[0], /network_mode: none/);
  assert.match(env[1], /ports: \["127\.0\.0\.1:/);
  assert.equal(docker.match(/COPY LICENSE NOTICE\.md \/usr\/share\/wiblet\//g).length,2);
  assert.doesNotMatch(docker,/COPY (?:plugins\/|tools\/alpha-package|tools\/plugin-sdk\/\s)/);
  assert.ok(!allowed.some(p=>p.startsWith('plugins/') || p.startsWith('tools/alpha-package')));
});

test('joined dispatcher and repository import closure equals the image list, including owner session',()=>{
  const seen = new Set();
  function walk(file) {
    if(seen.has(file)) return;
    seen.add(file);
    const code = stripTypeScriptTypes(read(file));
    for (const [,spec] of code.matchAll(/(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      if(!spec.startsWith('.')) continue;
      const path = posix.join(posix.dirname(file),spec);
      if(path.startsWith('tools/plugin-sdk/') || path==='apps/bridge/src/off-owner.ts') walk(path);
    }
  }
  walk('apps/bridge/src/live.ts');
  walk('apps/bridge/src/test-off-repository.ts');
  const sdk = path=>path.startsWith('tools/plugin-sdk/');
  assert.deepEqual([...seen].filter(sdk).sort(),modules);
  const expected=[...modules,...scripts.management,...scripts.test.filter(sdk)].sort();
  assert.deepEqual(allowed.filter(sdk).sort(),expected);
  assert.deepEqual(docker.split('\n').filter(line=>line.startsWith('COPY ') && line.includes('tools/plugin-sdk'))
    .flatMap(line=>line.trim().split(/\s+/).slice(1,-1)).sort(),expected);
  for(const path of modules) assert.deepEqual(readFileSync(join(root,path)),signedHostFile(path));
  assert.deepEqual(gaps(read),[]);
  for(const file of new Set(gaps(()=>''))) assert.ok(gaps(path=>path===file?'':read(path)).includes(file));
  const keeper=read('apps/bridge/src/keeper-off.ts');
  const order=keeper.match(/const migrations=\[([^\]]+)\]/)[1].replaceAll("'",'').split(',');
  assert.deepEqual(order,scripts.test.map(file=>posix.basename(file,'.sql')));
  assert.match(keeper,/CREATE TABLE job_trial.binding/);
  assert.ok(gaps(()=> '').includes('internal/plugin/store.mts'));
});

test('joined launcher, Live, Keeper and supervised Test imports fit the Docker context',async()=>{
  const {build}=createRequire(join(root,'apps/server/package.json'))('esbuild');
  const entryPoints=['apps/server/src/wiblet.ts','apps/bridge/src/main.ts','apps/bridge/src/keep.ts',
    'apps/bridge/src/test-off-repository.ts','apps/bridge/src/installed-stage.ts'];
  const privateEntries=['apps/server/src/test-off-supervisor.ts','apps/server/src/test-off-approval.ts','apps/server/src/test-owner-signer.ts'];
  const ordinary=await build({absWorkingDir:root,entryPoints:entryPoints.slice(0,3),packages:'external',
    bundle:true,write:false,outdir:'unused',platform:'node',format:'esm',metafile:true,logLevel:'silent'});
  for(const file of privateEntries) assert.ok(!ordinary.metafile.inputs[file],file);
  assert.match(docker,/^COPY apps\/server\/src apps\/server\/src$/m);
  const graph=await build({absWorkingDir:root,entryPoints:[...entryPoints,...privateEntries],packages:'external',bundle:true,write:false,
    outdir:'unused',platform:'node',format:'esm',metafile:true,logLevel:'silent'});
  const files=Object.keys(graph.metafile.inputs);
  for(const file of [...privateEntries,'apps/server/src/off-owner.ts','internal/plugin/project-lock.mts'])
    assert.ok(files.includes(file),file);
  assert.deepEqual(files.filter(f=>f.startsWith('tools/plugin-sdk/')).sort(),modules);
  const excluded=read('.dockerignore').split('\n').filter(line=>line && !/[!*#]/.test(line));
  assert.ok(read('apps/server/src/test-owner-signer.ts').includes("new URL('./test-owner-signer.sql',import.meta.url)"));
  for(const file of [...files,'apps/server/src/test-owner-signer.sql']) {
    assert.ok(allowed.some(path=>path===file || file.startsWith(path+'/')),file);
    assert.ok(!excluded.includes(file) && !file.endsWith('.test.ts'),file);
  }
});

test('the image pins the manual, visitor and supervisor modules',async ()=>{
  const guides=['docs/README.md','docs/user-guide.md','docs/agents.md','docs/import.md','docs/authenticator.md',
    'docs/plugins/author-tool.md','docs/reference/build-plugin.md','docs/reference/limits.md',
    'docs/reference/installed-manual.md','docs/reference/test-tools.md'].sort();
  const copies=docker.split('\n').filter(line=>line.startsWith('COPY docs/')).flatMap(line=>{
    const words=line.trim().split(/\s+/), to=words.pop();
    for(const file of words.slice(1)) assert.equal(to,posix.dirname(file)+'/');
    return words.slice(1);
  });
  assert.deepEqual(copies.sort(),guides);
  assert.deepEqual(allowed.filter(path=>path.startsWith('docs/')).sort(),guides);
  for(const file of guides) assert.ok(read(file).trim(),file);
  const expected=Object.keys(imagePlugins).sort();
  const copied=docker.split('\n').filter(line=>line.startsWith('COPY internal/plugin'))
    .flatMap(line=>line.trim().split(/\s+/).slice(1,-1));
  assert.deepEqual(copied.sort(),expected);
  assert.deepEqual(allowed.filter(path=>path.startsWith('internal/plugin')).sort(),expected);
  assert.equal(expected.length,15);
  assert.ok(expected.includes("internal/plugin/first-intake.mts"));
  verifyImagePlugins(file=>readFileSync(join(root,file)));
  assert.throws(()=>verifyImagePlugins(file=>file.endsWith('/project-lock.mts') ? 'changed' : read(file)));
  const {build}=createRequire(join(root,'apps/server/package.json'))('esbuild');
  const visitor=['operations','provider-stage','form-notice-worker','form-notifications','provider-journal'].map(n=>'internal/plugin/'+n+'.mts');
  const result=await build({absWorkingDir:root,entryPoints:visitor,bundle:true,write:false,outdir:'unused',
    platform:'node',format:'esm',metafile:true,logLevel:'silent'});
  for(const file of Object.keys(result.metafile.inputs)){
    assert.ok(allowed.some(path=>path===file || file.startsWith(path+'/')),file);
    if(file.startsWith('internal/plugin/')) assert.ok(expected.includes(file),file);
  }
  for(const file of visitor) assert.ok(result.metafile.inputs[file],file);
});

test('private kit checks five signed Forms files, separates SQL and runs the offline author example',async t=>{
  const folder=mkdtempSync(join(realpathSync(tmpdir()),'wiblet-alpha-inputs-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const out=resolve(folder,'new');
  const record=prepare(out);
  assert.equal(record.state,'inputs-only');
  assert.equal(record.declarationSource,'8b82d22e6beb08ff445ca8cb95b9ad1224cc89e5');
  assert.deepEqual(readFileSync(join(root,'internal/plugin/declarations.mts')),execFileSync('git',['show',record.declarationSource+':internal/plugin/declarations.mts'],{cwd:root}));
  assert.deepEqual(readFileSync(join(out,'host-check/internal/plugin/declarations.mts')),signedHostFile('internal/plugin/declarations.mts'));
  assert.deepEqual(Object.keys(record.imageOwnerSigner).sort(),['apps/server/src/test-owner-resume.sql','apps/server/src/test-owner-resume.ts','apps/server/src/test-owner-signer.sql','apps/server/src/test-owner-signer.ts']);
  for(const [file,digest] of Object.entries(record.imageOwnerSigner))
    assert.equal(createHash('sha256').update(readFileSync(join(root,file))).digest('hex'),digest);
  assert.ok(!Object.keys(record.hashes).some(file=>file.includes('test-owner-signer')));
  assert.equal(Object.keys(record.imageSDK).length,25);
  for(const [file,digest] of Object.entries(record.imageSDK))
    assert.equal(createHash('sha256').update(readFileSync(join(root,file))).digest('hex'),digest);
  const forms=new Map();
  for(const [name,hash] of Object.entries(record.hashes)){
    const bytes=readFileSync(join(out,name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);
    if(name.startsWith('project/plugins/forms/')) forms.set(name.slice('project/plugins/forms/'.length),bytes);
  }
  assert.deepEqual(checkForms(forms),record.pin);
  forms.set('guides/use.md',Buffer.from('changed'));
  assert.throws(()=>checkForms(forms));
  assert.equal(record.scripts.management.length,3);
  assert.equal(record.scripts.test.length,7);
  for(const [side,paths] of Object.entries(record.scripts)) for(const p of paths) {
    assert.ok(record.hashes[side+'/'+p]);
    assert.ok(!record.hashes[(side==='management'?'test':'management')+'/'+p]);
  }
  const fixture = path=>import(pathToFileURL(join(out,'host-check',path)).href);
  for(const path of modules) await fixture(path);
  const {requireLocalManagement, managementListener}=await fixture('apps/server/src/management.ts');
  requireLocalManagement(true,{NODE_ENV:'production',WIBLET_MANAGEMENT:'local-demo'});
  for(const mode of [undefined,'','production']) {
    assert.throws(()=>requireLocalManagement(true,{NODE_ENV:'production',WIBLET_MANAGEMENT:mode}));
  }
  assert.throws(()=>requireLocalManagement(false,{NODE_ENV:'production',WIBLET_MANAGEMENT:'local-demo'}));
  assert.throws(()=>managementListener({listen:'0.0.0.0'}));
  assert.equal(record.sdkVersion,'0.4.0');
  const current=join(out,record.supervisorKit);
  const sdk=await import(pathToFileURL(join(current,'index.mjs')).href);
  for(const fn of ['planProject','previewRegistration','reviewStage']) assert.equal(typeof sdk[fn],'function');
  const preview=JSON.parse(execFileSync(process.execPath,['project/review.mjs'],{cwd:current}));
  assert.ok(preview.registration);
  assert.equal(readFileSync(join(current,'NOTICE.md'),'utf8'),read('NOTICE.md'));
  const author=join(out,'author'), kit=join(author,'node_modules/@wiblet/plugin-kit');
  assert.ok(!existsSync(join(kit,'owner-session.mts')));
  cpSync(join(kit,'template'),join(author,'guestbook'),{recursive:true});
  cpSync(join(kit,'example.mjs'),join(author,'example.mjs'));
  execFileSync(process.execPath,['example.mjs'],{cwd:author});
  assert.equal(JSON.parse(readFileSync(join(author,'report.json'))).pin.id,'guestbook');
  assert.throws(()=>prepare(out),{code:'EEXIST'});
});
