import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { registerPages, extendPages, resolvePage } from '../../apps/admin/src/plugin-pages.ts';
import { sha256 } from '../publishing/delivery.ts';
import { compileForms, form, line, email, long, date } from '../publishing/form.ts';
import { notice } from './providers.mts';
import { installedOff, installOff, lookPlugin } from './store.mts';

const forms = { id: 'forms', publisher: 'wiblet-works', version: '1.0.4',
  digest: 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd' };
const resend = { id: 'resend', publisher: 'wiblet-works', version: '0.2.1',
  digest: 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8' };

test('retain the reviewed packages off and check their projections without executing package files', async t => {
  const root = await fs.mkdtemp(join(tmpdir(), 'wiblet-packages-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = join(root, 'store');
  await fs.mkdir(store, { mode: 0o700 });
  for (const pin of [forms, resend]) {
    const source = join(root, pin.id);
    await fs.cp(join(import.meta.dirname, '../../plugins', pin.id), source, { recursive: true });
    await fs.chmod(source, 0o700);
    assert.deepEqual(await lookPlugin(source), pin);
    assert.deepEqual(await installOff(store, source, pin.digest), { ...pin, state: 'off' });
  }
  const expected = [forms, resend].sort((a, b) => a.digest.localeCompare(b.digest)).map(pin => ({ ...pin, state: 'off' }));
  assert.deepEqual(await installedOff(store), expected);

  const folder = join(root, forms.id);
  const files = new Map<string, Buffer>();
  for (const name of await fs.readdir(folder, { recursive: true })) {
    const path = join(folder, name);
    if ((await fs.lstat(path)).isFile()) files.set(name, await fs.readFile(path));
  }
  const data = (name: string) => files.get(name)!.toString('utf8');
  const manifest = JSON.parse(data('plugin.json'));
  const provider = JSON.parse(await fs.readFile(join(root, resend.id, 'plugin.json'), 'utf8'));
  assert.deepEqual(manifest.needs, []);
  assert.equal(manifest.uses, undefined);
  assert.deepEqual(JSON.parse(data('checks/notice.json')).input, notice);
  assert.deepEqual(provider.provides, [{ service: notice.uses, major: notice.major, sender: 'sender', secret: 'mail-key' }]);

  // Read only the notice string from each pinned example. No evaluation of site code.
  const privacy = (id: string) => /^const privacy = '([^'\n]+)'$/m.exec(data('site/' + id + '.ts.example'))![1]!;
  const to = 'forms.send';
  const declarations = [
    form('enquiry', { to, privacy: privacy('enquiry'), fields: {
      name: line('Your name'), from: email('Email'), message: long('Message'), day: date('Which day?') } }),
    form('question', { to, privacy: privacy('question'), fields: {
      from: email('Where can we reply?'), message: long('What would you like to know?') } }),
  ];
  const host = { compiler: '1.0.0', draw: sha256('draw'), pin: forms, files };
  const preview = compileForms(host, declarations);
  const release = compileForms(host, declarations, 'release');
  assert.deepEqual(preview.snapshot, release.snapshot);
  assert.equal(preview.snapshot.digest, 'f8bed6229c91323c2e5f08de43ac6892298a7df48d634ded7e56c2e3feaa8763');
  assert.deepEqual(preview.snapshot.build.plugins, [forms]);
  assert.doesNotMatch(preview.html.join(''), /<form| action=|type="submit"/);

  const scope = { site: 'example', stage: 'test', plugin: forms.id, pin: forms.digest };
  const { read, sort } = manifest.operations;
  const { list, columns } = manifest.tables.enquiry;
  const page = { version: 1, id: 'forms.enquiries', title: 'Enquiries', right: 'read', read: 'read',
    blocks: [{ kind: 'list', size: 5, columns: [{ field: 'name', label: 'Name' }] }] };
  const move = { operation: 'sort', right: 'handle' };
  const native = registerPages({ ...scope, table: 'enquiry', list, states: columns.state, publicOperations: ['read'],
    operations: { read, sort } }, [{ ...page, move }]);
  const project = { ...page, id: 'site.forms.questions' };
  const source = { ...scope, revision: 'example' };
  const file = { version: 1, plugin: forms.id, pages: [project] };
  assert.throws(() => extendPages(native, source, { ...file, pages: [{ ...project, move }] }));
  const catalogue = extendPages(native, source, file);
  const access = { ...scope, enabled: false, allowed: ['read'], approvedRevision: source.revision,
    person: 'reader', grant: { ...scope, person: 'reader', rights: ['read'] } };
  for (const key of [page.id, project.id]) assert.equal(resolvePage(catalogue, access, key), undefined);
});
