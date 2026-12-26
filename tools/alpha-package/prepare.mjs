// Offline inputs only. No listener, credentials, provisioning, approval or activation.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validatePlugins} from '../../internal/plugin/validate.mts';

export const root = resolve(import.meta.dirname, '../..');
const host = 'dbccb542f67d066c09580d237b9905dfd506a729';
const release = 'e62b1b031573e6920c529674d46a073c13143e32';
// Current OFF declaration provenance; the historical host-check fixture stays unchanged.
const declarationSource = '8b82d22e6beb08ff445ca8cb95b9ad1224cc89e5';
const sha = data => createHash('sha256').update(data).digest('hex');
const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], {
  cwd: root, env: {PATH:process.env.PATH, HOME:process.env.HOME, GIT_NO_LAZY_FETCH:'1', GIT_TERMINAL_PROMPT:'0'},
  stdio:['ignore','pipe','pipe'], timeout:15000
});
export const signedHostFile = file => git('show', host + ':' + file);
export const modules = 'acquisition dispatch-owner intent-writer management off-dispatch off-transaction owner-channel owner-mount owner-session paired-off postgres-off reserved-receiver signed-sender stage-exchange stage-receipt'.split(' ').map(name=>'tools/plugin-sdk/'+name+'.mts');
const runtimeTree = 'a418ce42f335b9b5127e9a93e6e66a554e208c12';
// Pin every non-packaging Git entry, including mode and raw pathname. The
// original staged runtime tree need not exist in a later offline checkout.
const runtimeDigest = '9041d3537509bc5c7837ef2becb8ea84fcb8767cb9bc7868b6d91f23a2a45c60';
const packageFiles = new Set(['.dockerignore','Dockerfile','compose.yaml',
  ...['README.md','prepare.mjs','plan.test.mjs','check-runtime.mjs'].map(name=>'tools/alpha-package/'+name)]);
export function verifyRuntime(entries) {
  const digest=createHash('sha256');
  for(const row of entries.toString('latin1').split('\0')) {
    if(row && !packageFiles.has(row.slice(row.indexOf('\t')+1))) digest.update(row+'\0','latin1');
  }
  assert.equal(digest.digest('hex'),runtimeDigest,'Runtime differs from the frozen alpha input');
}

// These reviewed inputs stay in the image context, outside the author kit.
export const imagePlugins = Object.freeze({
  "internal/plugin/declarations.mts": "38b6d289927ba0d72a269be247ff14b757a34d9f4cae16895a1387d8501bc793",
  "internal/plugin/form-notice-worker.mts": "c5b463977aa9be7775f4ffa813fd0928bc8dc86ce30cc58d3326c4b441972aa2",
  "internal/plugin/form-notifications.mts": "16d3a3e6651f107f4607d3b26999fbd0683d3acc7d0c929aa8d81d7859ead7da",
  "internal/plugin/installation-manual.mts": "9a62800e5de1b0d4c6fe39763f44461b80e7190d7c439ec7bbd217c2bf8f6445",
  "internal/plugin/operations.mts": "b437ba01bee19d066ceebd24e0de2a0d749112ece2f159fda30c87f5156d472c",
  "internal/plugin/project-lock.mts": "461567d9b093fd18817c4f046f1981007207a7399a7fefdfd83e8f1e518a2699",
  "internal/plugin/provider-journal.mts": "45db772fff6c0ccea9ed7923e290d5798985fb1776d0a67aed2bad242efa33e8",
  "internal/plugin/provider-preview.mts": "1ac0c2df7454881e66c02bb9be7e1fcdeb143311fed59881d866d0ca4e5b38b6",
  "internal/plugin/provider-stage.mts": "be38115bea36d0b752833f24013f2c8e60e2235c455cc65d30b6dd3a52ce148b",
  "internal/plugin/providers.mts": "575df8b656483fd3672262d352062aa3ef87ed1e48dea2ada3ef09620df3cae0",
  "internal/plugin/first-intake.mts": "8d3c0d0b0e71d6641648103645b610b846a8bf20b07c1faf2fac5e81a4c0efb6",
  "internal/plugin/stage-host.mts": "1d53f06d28768a31f776bb166c66f0bf2e6be05393e56f5016cc342aa1f5f4cd",
  "internal/plugin/stage-transition.mts": "253eef9f05b2bf83a4ee1177ca437f0a85ef7fee826e03501255a364aee1c2bf",
  "internal/plugin/store.mts": "ab978506968563effa77e8cf0aac7609f03ed531f13a291cedf255e2a97282c9",
  "internal/plugin/validate.mts": "b77b919d92267df5501e20cc85ecdc52fd5915b165a2c35b8296570d64439352"
});
export function verifyImagePlugins(read) {
  for (const [file,digest] of Object.entries(imagePlugins)) assert.equal(sha(read(file)),digest,file);
}
export const scripts = {
  management: ['management','intent-management','owner-delivery'].map(name=>'tools/plugin-sdk/'+name+'.sql'),
  test: [...['postgres-off','intent-stage','paired-stage','stage-exchange','receiver-claim','dispatch-owner'].map(name=>'tools/plugin-sdk/'+name+'.sql'), 'apps/bridge/src/off-owner.sql']
};
export function checkForms(files) {
  assert.equal(files.size, 5);
  assert.equal(sha(files.get('plugin.json')), '4729ecb27d3cc2bd4c6f9fde0342ca5c60628f3b774c60ad70a0e2034babf789');
  const [pin] = validatePlugins([files]);
  assert.deepEqual(pin, {id:'forms', publisher:'wiblet-works', version:'1.1.1',
    digest:'3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01'});
  return pin;
}

export function prepare(out) {
  assert.equal(process.versions.node.split('.')[0], '24');
  assert.ok(out === resolve(out) && dirname(out) === realpathSync(dirname(out)) && out !== root && !out.startsWith(root+sep));
  const head = git('rev-parse','HEAD').toString().trim();
  const tree = git('write-tree').toString().trim();
  const check = () => {
    git('diff','--quiet',tree,'--');
    assert.equal(git('ls-files','--others','--exclude-standard').length,0,'Unexpected untracked files');
    assert.equal(git('write-tree').toString().trim(),tree);
  };
  check();
  verifyRuntime(git('ls-tree','-rz',tree));
  for (const ref of [host,release,declarationSource]) git('verify-commit',ref);
  const forms = new Map(git('ls-tree','--name-only','-r',release+':plugins/forms-1.1.1').toString().trim().split('\n')
    .map(name=>[name, git('show',release+':plugins/forms-1.1.1/'+name)]));
  const pin = checkForms(forms);
  verifyImagePlugins(path=>readFileSync(join(root,path)));
  for (const [name,bytes] of forms) assert.deepEqual(readFileSync(join(root,'plugins/forms-1.1.1',name)),bytes,name);
  for (const file of [...modules,'internal/plugin/validate.mts','LICENSE','NOTICE.md']) {
    assert.deepEqual(readFileSync(join(root,file)), signedHostFile(file), file);
  }
  const declaration = 'internal/plugin/declarations.mts';
  assert.deepEqual(readFileSync(join(root,declaration)), git('show',declarationSource+':'+declaration), declaration);
  mkdirSync(out,{mode:0o700});
  function put(path, bytes) {
    const file = join(out,path);
    mkdirSync(dirname(file),{recursive:true,mode:0o700});
    writeFileSync(file,bytes,{flag:'wx',mode:0o600});
  }
  for (const [name,bytes] of forms) put('project/plugins/forms/'+name,bytes);
  for (const [side,paths] of Object.entries(scripts)) {
    for (const file of paths) {
      const bytes = git('show',release+':'+file);
      assert.deepEqual(readFileSync(join(root,file)),bytes,file);
      assert.deepEqual(signedHostFile(file),bytes,file);
      put(side+'/'+file,bytes);
    }
  }
  // This is a separate link-check fixture. Never replace the current runtime's
  // shared store or copy an old management application into the working tree.
  for (const path of [...modules,'internal/plugin/store.mts','internal/plugin/validate.mts',
    'internal/plugin/declarations.mts','internal/bridge/link.ts','internal/bridge/post.ts',
    'internal/bridge/private.ts','internal/publishing/delivery.ts','apps/bridge/src/folder.ts',
    'apps/server/src/management.ts','LICENSE','NOTICE.md']) {
    put('host-check/'+path,signedHostFile(path));
  }
  const kit = 'author/node_modules/@wiblet/plugin-kit/';
  for (const path of ['index.mjs','plan.mjs','index.d.mts','inputs.mjs','README.md','example.mjs',
    'template/admin.json','template/plugin.json','template/guides/build.md','template/guides/use.md']) {
    put(kit+path,signedHostFile('tools/plugin-sdk/'+path));
  }
  for (const file of ['LICENSE','NOTICE.md']) put(kit+file, signedHostFile(file));
  put(kit+'package.json', JSON.stringify({name:'@wiblet/plugin-kit',version:'0.2.0',private:true,
    type:'module',license:'AGPL-3.0-only',engines:{node:'24.x'},exports:'./index.mjs'},null,2)+'\n');
  const compiler = join(root,'apps/server/node_modules/.bin/tsc');
  const version = JSON.parse(readFileSync(join(root,'apps/server/node_modules/typescript/package.json'))).version;
  assert.equal(version, JSON.parse(readFileSync(join(root,'apps/server/package.json'))).devDependencies.typescript);
  execFileSync(compiler,['--noCheck','--rewriteRelativeImportExtensions','--target','es2022','--module','nodenext',
    '--outDir',join(out,kit),join(root,'internal/plugin/validate.mts')],{cwd:root,stdio:'inherit'});
  // Keep the current supervisor SDK separate from the historical author fixture.
  const supervisorKit = 'supervisor-kit';
  const kitFiles = ['index.mjs','registration.mjs','project/review.mjs','project/views.json',
    'plan.mjs','stage.mjs','index.d.mts','inputs.mjs','README.md','example.mjs',
    'template/admin.json','template/plugin.json','template/guides/build.md','template/guides/use.md'];
  for (const dir of ['project','template']) {
    const base=join(root,'tools/plugin-sdk',dir);
    assert.ok(lstatSync(base).isDirectory());
    const paths=readdirSync(base,{recursive:true}).map(name=>dir+'/'+name);
    assert.deepEqual(paths.sort(),kitFiles.filter(name=>name.startsWith(dir+'/'))
      .concat(dir==='template'?['template/guides']:[]).sort());
    for (const name of paths) {
      const st=lstatSync(join(root,'tools/plugin-sdk',name));
      assert.ok(name==='template/guides'?st.isDirectory():st.isFile(),name);
    }
  }
  execFileSync(process.execPath,['tools/plugin-sdk/build.mjs',join(out,supervisorKit)],
    {cwd:root,stdio:'inherit',env:{PATH:dirname(compiler)+':'+process.env.PATH}});
  put(supervisorKit+'/NOTICE.md',signedHostFile('NOTICE.md'));
  const hashes = {};
  for (const path of readdirSync(out,{recursive:true}).sort()) {
    const file = join(out,path), st = lstatSync(file);
    if (st.isDirectory()) continue;
    assert.ok(st.isFile() && st.nlink === 1);
    hashes[path]=sha(readFileSync(file));
  }
  check();
  const generated=['LICENSE','NOTICE.md','package.json','declarations.mjs','validate.mjs','plugin-pages.js'];
  assert.deepEqual(Object.keys(hashes).filter(path=>path.startsWith(supervisorKit+'/')).sort(),
    [...kitFiles,...generated].map(path=>supervisorKit+'/'+path).sort());
  for(const file of kitFiles) assert.equal(hashes[supervisorKit+'/'+file],sha(git('show',tree+':tools/plugin-sdk/'+file)),file);
  assert.equal(hashes[supervisorKit+'/LICENSE'],sha(signedHostFile('LICENSE')));
  const sdkVersion=JSON.parse(readFileSync(join(out,supervisorKit,'package.json'))).version;
  assert.equal(sdkVersion,'0.4.0');
  const imageOwnerSigner = {};
  for (const file of ['apps/server/src/test-owner-resume.sql','apps/server/src/test-owner-resume.ts','apps/server/src/test-owner-signer.ts','apps/server/src/test-owner-signer.sql']) {
    const bytes=git('show',tree+':'+file);
    assert.deepEqual(readFileSync(join(root,file)),bytes,file);
    imageOwnerSigner[file]=sha(bytes);
  }
  const record = {imageOwnerSigner,supervisorKit,sdkVersion,head, tree, runtimeTree, runtimeDigest, host, release, declarationSource, pin, imagePlugins, imageSDK:Object.fromEntries([...modules,...scripts.management,...scripts.test].map(file=>[file,sha(signedHostFile(file))])), scripts, compiler:version, hashes, state:'inputs-only'};
  put('manifest.json',JSON.stringify(record,null,2)+'\n');
  return record;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length,3,'Supply one fresh absolute path outside the checkout.');
  process.umask(0o077);
  console.log(prepare(process.argv[2]).pin);
}
