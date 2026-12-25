// Offline cross-branch rehearsal. Load only pinned host modules. Package files remain data.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test, after } from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'forms-upgrade-'));
after(() => rmSync(temp, { recursive: true, force: true }));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function write(path, bytes) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, bytes, { flag: 'wx' });
}
function host(rev, paths) {
  for (const path of paths) {
    const bytes = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', rev + ':' + path],
      { cwd: root, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } });
    write(join(temp, rev, path), bytes);
  }
  return path => import(pathToFileURL(join(temp, rev, path)).href);
}
const validation = ['internal/plugin/validate.mts', 'internal/plugin/declarations.mts'];
const contract = host('2ce2a1a3950ad54acc79900facf74ea5589bd86b', [...validation, 'internal/plugin/store.mts']);
const inspector = host('17e080248869ca3fb8dd26fa26cf4e1928528454', [...validation, 'apps/server/src/plugin-package.ts']);
const build = host('4c23e35c72ecfbe92b0bff6035c9472d58bbb3ac', ['internal/bridge/visit.ts',
  ...['delivery', 'build', 'form', 'attempt'].map(name => 'internal/publishing/' + name + '.ts')]);
const operations = host('01fea19e3e226224fd5a8b555f6f61082828058d', [...validation,
  'internal/bridge/visit.ts', 'internal/plugin/operations.mts']);
const registry = host('90549fb470e817084535cea76ab50e7d608199d9', ['internal/plugin/providers.mts']);
const { validatePlugins } = await contract(validation[0]);
const { lookPlugin, installOff, installedOff } = await contract('internal/plugin/store.mts');
const { inspectPlugin, inspectPlugins } = await inspector('apps/server/src/plugin-package.ts');
const { inspectSnapshot } = await inspector(validation[0]);
const compiler = await build('internal/publishing/form.ts');
const { syntheticOperations, operationEngine } = await operations('internal/plugin/operations.mts');
const { decide, request, notice } = await registry('internal/plugin/providers.mts');

async function capture(folder) {
  const source = join(root, 'plugins', folder);
  const inspected = await inspectPlugin(source);
  const copy = join(temp, folder);
  const files = new Map();
  function walk(prefix) {
    for (const entry of readdirSync(join(source, prefix), { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) walk(name + '/');
      else {
        assert.ok(entry.isFile());
        const bytes = readFileSync(join(source, name));
        files.set(name, bytes);
        write(join(copy, name), bytes);
      }
    }
  }
  walk('');
  const [pin] = validatePlugins([files]);
  assert.equal(inspected.digest, pin.digest);
  assert.deepEqual(await lookPlugin(copy), pin);
  return { pin, files, copy, manifest: JSON.parse(files.get('plugin.json')) };
}
const old = await capture('forms');
const next = await capture('forms-1.1.0');
const { files, pin, manifest } = next;
const consumer = { ...pin, contract: manifest.contract };
const [use] = manifest.uses;
const synthetic = { ...old.manifest, version: '1.1.0', settings: { office: { type: 'email', required: true } },
  uses: [{ service: 'email.transactional', major: 1, purpose: 'submission.notice',
    recipient: 'office', template: 'submission.notice.v1' }] };
const replace = (source, data) => new Map(source).set('plugin.json', Buffer.from(JSON.stringify(data)));

test('consumer category, immutable history, inspector and off-only snapshots', async () => {
  assert.equal(old.pin.digest, 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd');
  assert.equal(pin.digest, 'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341');
  assert.equal(hash(files.get('plugin.json')), '29b08e3157f23c18b835f8c9bf6a82fdfd17e7a7239dfc407417fe7cad385e36');
  assert.deepEqual(manifest, synthetic);
  assert.equal(inspectSnapshot(files).provider, false);
  assert.equal((await inspectPlugins([next.copy]))[0].digest, pin.digest);
  assert.deepEqual(validatePlugins([files], [old.pin]), [pin]);
  const [invented] = validatePlugins([replace(old.files, synthetic)]);
  assert.equal(invented.digest, '8590d879eb0e561728cec05f8695de3dbdde967fd7b073f31c3d4f024aae2755');
  assert.throws(() => validatePlugins([files], [invented]));
  for (const patch of [{ recipient: 'visitor' }, { template: 'other' }, { major: 2 }, { provider: 'chosen' }])
    assert.throws(() => validatePlugins([replace(files, { ...manifest, uses: [{ ...use, ...patch }] })]));
  const store = join(temp, 'store');
  mkdirSync(store, { mode: 0o700 });
  for (const item of [old, next])
    assert.deepEqual(await installOff(store, item.copy, item.pin.digest), { ...item.pin, state: 'off' });
  assert.equal((await installedOff(store)).length, 2);
  console.log('package', pin.digest, 'manifest', hash(files.get('plugin.json')));
});

// Read the two example layouts as text. Do not evaluate site code.
function example(id) {
  const source = files.get('site/' + id + '.ts.example').toString();
  const privacy = source.match(/^const privacy = '([^']+)'$/m)[1];
  assert.ok(source.includes("form('" + id + "', {\n  to: 'forms.send',\n  privacy,"));
  const fields = {};
  for (const [, key, kind, label] of source.matchAll(/^    (\w+): (line|long|email|date)\('([^']+)'\),$/gm))
    fields[key] = compiler[kind](label);
  return compiler.form(id, { to: 'forms.send', fields, privacy });
}
const examples = ['enquiry', 'question'].map(example);
const compile = pkg => compiler.compileForms({ compiler: '1.0.0', draw: hash('draw'),
  pin: pkg.pin, files: pkg.files }, examples);
const { snapshot, html } = compile(next);
test('two disabled previews share one action and the upgrade changes reviewed digests', () => {
  const previous = compile(old).snapshot;
  assert.equal(snapshot.operations.length, 1);
  assert.deepEqual(snapshot.build.forms.map(f => f.fields.length), [4, 2]);
  assert.notEqual(previous.digest, snapshot.digest);
  assert.equal(snapshot.digest, "7d100b5b2bd05e5650cd68619cf712a1b41f2dbd7a40d3997f171d621d2d2842");
  for (const [i, fragment] of html.entries()) {
    assert.ok(fragment.includes(examples[i].privacy));
    assert.doesNotMatch(fragment, /<form| action=|submit/);
    assert.notEqual(snapshot.forms[i].digest, previous.forms[i].digest);
  }
  console.log('build', snapshot.digest, 'action', snapshot.operations[0].digest, 'question', snapshot.forms[1].digest);
});

test('real consumer declaration keeps data shape, retries and handler rights', () => {
  const scope = { site: 'example', stage: 'test', pin };
  const { digest } = snapshot.forms[1];
  const checked = { id: 'question', digest, to: 'forms.send', initial: 'new', answers: 'more',
    fields: Object.entries(examples[1].fields).map(([id, field]) => ({ id, ...field })) };
  const engine = operationEngine(scope, [files], [checked]);
  const prior = operationEngine({ ...scope, pin: old.pin }, [old.files], []);
  assert.equal(engine.schema, prior.schema);
  assert.equal(prior.consumesNotice, false);
  assert.equal(engine.consumesNotice, true);
  const run = syntheticOperations(scope, [files], [checked]);
  const call = (access, operation, input) => run({ ...scope, enabled: true, ...access, operation },
    JSON.stringify({ operation, input }));
  const visitor = { kind: 'visitor', key: 'attempt-000000001', trapped: false, digest };
  const input = { form: checked.id, digest, fields: { from: 'example@example.invalid', message: 'When?' } };
  assert.equal(call(visitor, 'forms.send', input).result, 'added');
  assert.equal(call(visitor, 'forms.send', input).result, 'replay');
  const reader = { kind: 'person', actor: 'reader', rights: ['read'], table: 'enquiry',
    rows: 'all', columns: ['form', 'state', 'note'], view: 'standard' };
  const page = { columns: ['form', 'state'], offset: 0, limit: 10 };
  assert.throws(() => call({ ...reader, rights: [] }, 'forms.read', page));
  const rows = call(reader, 'forms.read', page).rows;
  assert.equal(rows.length, 1);
  const { ref, version } = rows[0];
  const move = { ref, version, state: 'handled', key: 'handler-000000001' };
  assert.throws(() => call(reader, 'forms.sort', move));
  const handler = { ...reader, rights: ['read', 'handle'] };
  assert.equal(call(handler, 'forms.sort', move).result, 'changed');
  const note = { ref, version: version + 1, column: 'note', value: 'Answered', key: 'handler-000000002' };
  assert.throws(() => call(reader, 'forms.note', note));
  assert.equal(call(handler, 'forms.note', note).result, 'changed');
  console.log('schema', engine.schema);
});

test('stage approval, no implicit routing, no retry backlog or redirection', () => {
  const { service, major, ...purpose } = use;
  const input = { uses: service, major, ...purpose };
  assert.deepEqual(input, notice);
  const scope = { site: 'example', stage: 'test' };
  const event = { ...scope, consumer, event: 'A', job: '12345678-1111-4444-8888-123456789abc' };
  const provider = { publisher: 'example', id: 'capture', version: '1.0.0', contract: 1, digest: hash('fake') };
  const offer = { service, major, secret: 'key', sender: 'from' };
  const installed = { ...scope, installed: true, enabled: true };
  const binding = { ...scope, service, major, generation: 1, provider };
  const grant = { ...binding, ...purpose, consumer, right: 'notify', sender: offer.sender, secret: offer.secret };
  const ready = { ...scope, generation: 1, bindings: [binding], ownerGrants: [grant],
    registrations: [{ ...installed, pin: consumer, uses: manifest.uses }, { ...installed, pin: provider, provides: [offer] }] };
  const first = (state, enabled = true) => decide(state, event, enabled, input, 'new');
  const off = first(ready, false);
  assert.equal(off.decision.status, 'off');
  assert.equal(off.enqueue, false);
  assert.equal(decide(ready, event, true, input, off.decision).enqueue, false);
  const queued = first(ready);
  assert.equal(queued.enqueue, true);
  assert.deepEqual(request(ready, event, true, queued.decision).provider, provider);
  for (const change of [{ bindings: [] }, { ownerGrants: [] }, { bindings: [binding, binding] },
    { registrations: ready.registrations.slice(0, 1) }, { ownerGrants: [{ ...grant, stage: 'dev' }] },
    { ownerGrants: [{ ...grant, template: 'changed' }] }, { generation: 2 }]) {
    const unavailable = { ...ready, ...change };
    const result = first(unavailable);
    assert.equal(result.decision.status, 'unavailable');
    assert.equal(result.enqueue, false);
    assert.equal(decide(ready, event, true, input, result.decision).enqueue, false);
    assert.equal(request(unavailable, event, true, queued.decision), undefined);
  }
});
