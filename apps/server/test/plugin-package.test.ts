import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installOff, installedOff, lookPlugin } from '../../../internal/plugin/store.mts';
import { inspectPlugin, inspectPlugins } from '../src/plugin-package.ts';

const guide = readFileSync(new URL('../../../docs/architecture/02a-plugin-system.md', import.meta.url), 'utf8');
const forms = JSON.parse(guide.split('```json\n')[1]!.split('```')[0]!);
const root = mkdtempSync(join(tmpdir(), 'wiblet-package-'));
after(() => rmSync(root, { recursive: true }));
function fixture(change = {}, reverse = false) {
  const folder = mkdtempSync(join(root, 'fixture-'));
  const entries = [
    ['plugin.json', JSON.stringify({ ...forms, ...change })],
    ['guides/use.md', '# Use'], ['guides/build.md', '# Build'],
    ['site/example.mjs', 'throw Error("must never run")'],
  ] as const;
  for (const [path, bytes] of reverse ? [...entries].reverse() : entries) {
    mkdirSync(join(folder, path, '..'), { recursive: true });
    writeFileSync(join(folder, path), bytes);
  }
  return folder;
}

test('inspect the documented Forms example without importing source. Every file and name counts', async () => {
  const folder = fixture(), forms = await inspectPlugin(folder);
  assert.equal(forms.id, 'forms');
  assert.equal(forms.publisher, 'wiblet-works');
  assert.equal(forms.version, '1.0.0');
  assert.deepEqual(forms.needs, []);
  assert.match(forms.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(await inspectPlugin(fixture({}, true)), forms);
  const source = join(folder, 'site/example.mjs');
  writeFileSync(source, Buffer.from([0xff]));
  const second = await inspectPlugin(folder);
  assert.notEqual(second.digest, forms.digest);
  renameSync(source, join(folder, 'site/other.mjs'));
  const third = await inspectPlugin(folder);
  assert.notEqual(third.digest, second.digest);
  writeFileSync(join(folder, 'guides/use.md'), '# Changed');
  assert.notEqual((await inspectPlugin(folder)).digest, third.digest);
});

test('refuse malformed or ambiguous manifests and incomplete guides', async () => {
  const folder = fixture();
  for (const [body, reason] of [
    ['{', /valid JSON/], [Buffer.from([0xff]), /UTF-8/],
    [JSON.stringify(forms).replace('{', '{"\\u0069d":"other",'), /repeats a key/],
    ['['.repeat(25) + ']'.repeat(25), /deeply/],
  ] as const) {
    writeFileSync(join(folder, 'plugin.json'), body);
    await assert.rejects(inspectPlugin(folder), reason);
  }
  for (const [change, reason] of [
    [{ contract: 2 }, /contract 1/], [{ code: 'run.js' }, /Unsupported/],
    [{ id: '../forms' }, /lowercase ID/], [{ publisher: '' }, /publisher/],
    [{ name: 'A\nB' }, /plain text/], [{ version: '01.0.0' }, /exact version/],
    [{ site: '../' }, /nonempty folder/], [{ guides: ['use.md', 'use.md'] }, /different guides/],
    [{ guides: ['../use.md', 'build.md'] }, /missing/], [{ operations: [] }, /operations/],
    [{ tables: { enquiry: null } }, /tables.enquiry/], [{ rights: { read: false } }, /rights.read/],
    [{ needs: [forms] }, /takes only/], [{ needs: [{ ...forms, version: '*' }] }, /exact version/],
  ] as const) await assert.rejects(inspectPlugin(fixture(change)), reason);
  const blank = fixture();
  writeFileSync(join(blank, 'guides/use.md'), ' ');
  await assert.rejects(inspectPlugin(blank), /nonempty Markdown/);
  await assert.rejects(inspectPlugin(mkdtempSync(join(root, 'empty-'))), /missing plugin.json/);
});

test('never follow links or exceed the file, total, entry and depth limits', async () => {
  const outside = fixture(), folder = fixture();
  symlinkSync(outside, join(folder, 'other'));
  await assert.rejects(inspectPlugin(folder), /without links/);
  await assert.rejects(inspectPlugin(join(folder, 'other')), /without a link/);
  const linked = fixture();
  linkSync(join(outside, 'plugin.json'), join(linked, 'copy'));
  await assert.rejects(inspectPlugin(linked), /without links/);
  const deep = fixture(), large = fixture(), many = fixture();
  mkdirSync(join(deep, 'a/'.repeat(9)), { recursive: true });
  await assert.rejects(inspectPlugin(deep), /eight levels/);
  writeFileSync(join(large, 'extra'), Buffer.alloc(1024 ** 2 + 1));
  await assert.rejects(inspectPlugin(large), /too large/);
  const huge = fixture();
  writeFileSync(join(huge, 'plugin.json'), Buffer.alloc(65537));
  await assert.rejects(inspectPlugin(huge), /too large/);
  for (const file of ['extra', 'b', 'c', 'd']) writeFileSync(join(large, file), Buffer.alloc(1024 ** 2));
  await assert.rejects(inspectPlugin(large), /4 MiB/);
  for (let i = 0; i < 256; i++) writeFileSync(join(many, String(i)), '');
  await assert.rejects(inspectPlugin(many), /256/);
});

const need = (id: string, version = '1.0.0', publisher = 'wiblet-works') => ({ publisher, id, version });

test('a shared dependency comes first, once, regardless of folder order', async () => {
  const folders = [fixture({ needs: [need('messages'), need('answers')] }),
    fixture({ id: 'messages', needs: [need('answers')] }), fixture({ id: 'answers' })];
  const sorted = await inspectPlugins(folders);
  assert.deepEqual(sorted.map(item => item.id), ['answers', 'messages', 'forms']);
  assert.deepEqual(await inspectPlugins(folders.reverse()), sorted);
  await assert.rejects(inspectPlugins(Array(33).fill('absent')), /at most 32/);
});

test('identify the missing link, wrong publisher or version, or cycle', async () => {
  const first = fixture({ needs: [need('messages')] });
  const second = fixture({ id: 'messages', needs: [need('text')] });
  await assert.rejects(inspectPlugins([first, second]), /forms -> messages needs wiblet-works\/text@1.0.0, which is missing/);
  await assert.rejects(inspectPlugins([first, second, fixture(need('text', '2.0.0'))]), /needs wiblet-works\/text@1.0.0, but found wiblet-works\/text@2.0.0/);
  await assert.rejects(inspectPlugins([first, second, fixture(need('text', '1.0.0', 'other'))]), /but found other\/text@1.0.0/);
  await assert.rejects(inspectPlugins([first, second, fixture({ id: 'text', needs: [need('forms')] })]), /cycle: forms -> messages -> text -> forms/);
  await assert.rejects(inspectPlugins([fixture({ needs: [need('forms')] })]), /cycle: forms -> forms/);
  await assert.rejects(inspectPlugins([fixture({ needs: [need('a'), need('a')] })]), /forms lists a twice/);
});

test('one ID must pick out one publisher, version and digest in the proposed set', async () => {
  const a = fixture();
  await assert.rejects(inspectPlugins([a, fixture({ publisher: 'other' })]), /forms has two publishers/);
  await assert.rejects(inspectPlugins([a, fixture({ version: '2.0.0' })]), /forms has two versions/);
  await assert.rejects(inspectPlugins([a, fixture({ name: 'Changed' })]), /forms 1.0.0 has different bytes/);
  await assert.rejects(inspectPlugins([a, a]), /supplied twice/);
});

test('the actual Resend package has one digest from inspection through reopening off', async () => {
  const folder = join(root, 'resend'), store = mkdtempSync(join(root, 'store-'));
  cpSync(new URL('../../../plugins/resend', import.meta.url), folder, { recursive: true });
  chmodSync(folder, 0o700);
  const expected = { publisher: 'wiblet-works', id: 'resend', version: '0.2.1',
    digest: 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8' };
  const { publisher, id, version, digest } = await inspectPlugin(folder);
  assert.deepEqual({ publisher, id, version, digest }, expected);
  assert.deepEqual(await lookPlugin(folder), expected);
  const off = { ...expected, state: 'off' };
  assert.deepEqual(await installOff(store, folder, expected.digest), off);
  assert.deepEqual(await installedOff(store), [off]);
  assert.equal((await inspectPlugin(join(store, 'off-' + digest))).digest, digest);

  const consumer = fixture({
    settings: { office: { type: 'email', required: true } },
    uses: [{ service: 'email.transactional', major: 1, purpose: 'submission.notice',
      recipient: 'office', template: 'submission.notice.v1' }],
  });
  assert.deepEqual((await inspectPlugins([folder, consumer])).map(p => p.id), ['forms', 'resend']);
  await assert.rejects(inspectPlugins([folder, fixture({ needs: [need(id, version)] })]), /provider/);

  const file = join(folder, 'plugin.json'), manifest = JSON.parse(readFileSync(file, 'utf8'));
  for (const change of [{ addresses: { send: { method: 'POST', url: 'http://example.invalid/send' } } },
    { settings: {} }, { secrets: {} }, { provides: [{ ...manifest.provides[0], enabled: true }] }]) {
    writeFileSync(file, JSON.stringify({ ...manifest, ...change }));
    await assert.rejects(inspectPlugin(folder), /Invalid plugin declaration/);
    await assert.rejects(lookPlugin(folder), /Invalid plugin declaration/);
  }
  assert.deepEqual(await installedOff(store), [off]);
});
