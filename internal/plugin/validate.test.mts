import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inspectPlugin } from '../../apps/server/src/plugin-package.ts';
import { validatePlugins } from './validate.mts';

function examples(path: string) {
  const guide = readFileSync(new URL('../../docs/' + path, import.meta.url), 'utf8');
  return guide.split('```json\n').slice(1).map(block => JSON.parse(block.split('```')[0]!));
}
const [forms] = examples('architecture/02a-plugin-system.md');
const [notice, provider, proposal] = examples('plugins/declarations.md');
function files(data: unknown = forms) {
  const result = new Map([
    ['plugin.json', Buffer.from(typeof data === 'string' ? data : JSON.stringify(data))],
    ['guides/use.md', Buffer.from('# Use')], ['guides/build.md', Buffer.from('# Build')],
  ]);
  if (data !== provider) result.set('site/example.js', Buffer.from('throw Error("never run")'));
  return result;
}

test('documented Forms produces the same pin as the folder inspector', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'plugin-declarations-'));
  t.after(() => rmSync(folder, { force: true, recursive: true }));
  const source = files();
  for (const [path, bytes] of source) {
    mkdirSync(join(folder, path, '..'), { recursive: true });
    writeFileSync(join(folder, path), bytes);
  }
  const { id, publisher, version, digest } = await inspectPlugin(folder);
  assert.deepEqual(validatePlugins([source]), [{ id, publisher, version, digest }]);
});

test('consumer request projects to the five public notice fields without visitor data', () => {
  const [{ service, ...fields }] = notice.uses;
  assert.deepEqual({ uses: service, ...fields }, proposal);
  const renamed = { settings: { visitor: notice.settings.office }, uses: [{ ...notice.uses[0], recipient: 'visitor' }] };
  assert.throws(() => validatePlugins([files({ ...forms, ...renamed })]), /uses.recipient/);
  denied({ ...forms, ...notice }, { 'uses.0.template': 'other', 'uses.0.text': 'extra', 'uses.0.templateId': 1 });
});

test('package pins and operation segments stay within build format 1', () => {
  const name = 'x'.repeat(61), long = name + 'x';
  const source = { ...forms, id: name, publisher: name, version: '999999.0.0' };
  const [pin] = validatePlugins([files(source)]);
  assert.deepEqual(Object.keys(pin!).sort(), ['digest', 'id', 'publisher', 'version']);
  denied(forms, { id: 'site', publisher: long, version: '1.0.1000000', ['operations.' + long]: forms.operations.send });
  denied(forms, { id: long });
});

test('service use is optional and independent of provider selection', () => {
  const consumer = files({ ...forms, ...notice });
  assert.equal(validatePlugins([consumer]).length, 1);
  assert.deepEqual(validatePlugins([files(provider), consumer]).map(item => item.id), ['forms', 'resend']);
  assert.throws(() => validatePlugins([files(provider), files({ ...forms, needs: [
    { id: provider.id, publisher: provider.publisher, version: provider.version },
  ] })]), /needs/);
});

function denied(base: unknown, changes: Record<string, unknown>) {
  for (const [path, value] of Object.entries(changes)) {
    const data = structuredClone(base), keys = path.split('.'), key = keys.pop()!;
    const target = keys.reduce((parent, part) => parent[part], data as typeof forms);
    Object.defineProperty(target, key, { value, enumerable: true });
    assert.throws(() => validatePlugins([files(data)]), /Invalid plugin declaration/, path);
  }
}

test('competing offers never select a provider or let a manifest grant authority', () => {
  const another = { ...provider, id: 'second-provider' };
  const consumer = { ...forms, ...notice };
  const pins = validatePlugins([files(provider), files(another), files(consumer)]);
  assert.deepEqual(pins.map(pin => pin.id), ['forms', 'resend', 'second-provider']);
  for (const pin of pins) assert.deepEqual(Object.keys(pin).sort(), ['digest', 'id', 'publisher', 'version']);
  denied(consumer, {
    'uses.0.provider': 'resend', 'uses.0.by': 'member', 'uses.0.approved': true,
    'uses.0.stage': 'test', 'uses.0.secret': 'key', 'uses.0.url': provider.addresses.send.url,
  });
  denied(provider, {
    'provides.0.major': 2, 'provides.0.default': true, 'provides.0.grant': 'send',
    'provides.0.purpose': 'marketing', 'provides.0.stage': 'test', 'provides.0.consumer': 'forms',
    'secrets.key.shared': true, 'settings.from.value': 'sender@example.invalid',
  });
});

test('closed table schema, privacy, retention and local references', () => {
  denied(forms, {
    contract: 2, id: 'constructor', publisher: 'prototype', version: '1.00.0', code: 'run.js',
    'tables.__proto__': {}, 'tables.enquiry.query': 'sql', 'tables.enquiry.columns.file': 'file',
    'tables.enquiry.columns.like': 'other?', 'tables.enquiry.columns.state': ['new', 'new'],
    'tables.enquiry.personal': ['name'], 'tables.enquiry.list': ['missing'],
    'tables.enquiry.keep.0.days': 3651, 'tables.enquiry.keep.0.in': 'new',
    'tables.enquiry.keep.2.in': ['new'], 'tables.enquiry.keep.1.extra': false,
    'tables.enquiry.columns': Object.fromEntries(Array.from({ length: 33 }, (_, i) => ['c' + i, 'answers'])),
    'rights.visitor': 'Access', 'rights.read': '\u0000', 'rights.export': undefined,
  });
});

test('visitor, human and operation boundaries', () => {
  denied(forms, {
    'operations.send.by': 'read', 'operations.send.from': 'request', 'operations.send.to': 'other',
    'operations.send.spam.trap': false, 'operations.send.spam.then.state': 'unknown',
    'operations.send.same.days': 0, 'operations.send.same.as': 'name',
    'operations.read.by': 'visitor', 'operations.read.of': 'constructor', 'operations.read.do': 'code',
    'operations.sort.to': ['bad'], 'operations.note.columns': ['state'], 'operations.note.in': 'other',
    'operations.export.by': 'read', 'operations.delete.by': 'handle', 'operations.delete.of': 'enquiry',
    'operations.read.sql': 'query', 'operations.prototype': forms.operations.read,
  });
});

test('deny unknown services, values, settings, credentials and ambiguous destinations', () => {
  denied({ ...forms, ...notice }, {
    'operations.send': undefined, 'uses.0.purpose': 'marketing', 'uses.0.recipient': 'visitor', 'uses.0.major': 2,
    secrets: provider.secrets, addresses: provider.addresses, 'settings.office.default': 'someone',
  });
  denied(provider, {
    'provides.0.secret': 'other', 'provides.0.sender': 'key', 'provides.0.service': 'email.bulk',
    'settings.from.required': false, 'settings.from.type': 'secret', 'secrets.key.value': 'fake',
    'secrets.key.address': 'missing', 'secrets.key.use': 'header', 'addresses.send.method': 'GET',
    'addresses.send.redirect': true, 'addresses.other': provider.addresses.send, operations: forms.operations,
  });
  for (const url of ['http://mail.example/send', 'https://*.example/send', 'https://user@mail.example/send',
    'https://127.0.0.1/send', 'https://mail.example:443/send', 'https://mail.example/send?key=x',
    'https://mail.example/../send', 'https://mail.example/%2f', 'https://mail.example/send#here']) {
    denied(provider, { 'addresses.send.url': url });
  }
});

test('refuse ambiguous JSON, invalid file sets and excessive sizes', () => {
  const raw = JSON.stringify(forms);
  for (const source of [raw.replace('"note":', '"\\u006eote":1,"note":'),
    raw.replace('"contract":1', '"contract":1.00000000000000001'), '['.repeat(25) + ']'.repeat(25)]) {
    assert.throws(() => validatePlugins([files(source)]));
  }
  for (const [path, bytes] of [['plugin.json', Buffer.alloc(65537)], ['plugin.json', Buffer.from([255])],
    ['guides/use.md', Buffer.from(' ')], ['GUIDES/a', Buffer.alloc(1)], ['site', Buffer.alloc(1)],
    ['../file', Buffer.alloc(1)]] as const) assert.throws(() => validatePlugins([files().set(path, bytes)]));
  assert.throws(() => validatePlugins(Array(33).fill(files())), /set size/);
});

test('dependency order, exact versions and prior digest consistency per supplied history', () => {
  const need = { id: 'shared', publisher: forms.publisher, version: '1.0.0' };
  const shared = files({ ...forms, ...need });
  const main = files({ ...forms, needs: [need] });
  const pins = validatePlugins([main, shared]);
  assert.deepEqual(pins.map(pin => pin.id), ['shared', 'forms']);
  assert.deepEqual(validatePlugins([shared, main], pins), pins);
  assert.throws(() => validatePlugins([main], pins), /needs/);
  for (const change of [{ version: '2.0.0' }, { publisher: 'other' }, { needs: [need] }]) {
    assert.throws(() => validatePlugins([main, files({ ...forms, ...need, ...change })]));
  }
  denied(forms, { needs: [need, need], 'needs.0': { ...need, optional: true } });
  assert.throws(() => validatePlugins([shared, shared]), /duplicate package/);
  assert.throws(() => validatePlugins([shared], [{ ...pins[0]!, digest: 'bad' }]), /history.digest/);
  assert.throws(() => validatePlugins([shared], [{ ...pins[0]!, publisher: 'other' }]), /publisher conflict/);
  shared.set('extra', Buffer.from('changed'));
  assert.throws(() => validatePlugins([shared], pins), /different bytes/);
  assert.equal(validatePlugins([files({ ...forms, ...need, version: '2.0.0' })], pins).length, 1);
});

test('analytics is an isolated offer with no implicit rights, consumer or destination', () => {
  const { publisher, version, contract, guides } = provider;
  const offer = { service: 'analytics.events', major: 1 };
  const data = { publisher, version, contract, guides, id: 'counter', name: 'Counter',
    says: 'Count eligible events.', needs: [], provides: [offer] };
  const [pin] = validatePlugins([files(data)]);
  assert.equal(pin?.id, 'counter');
  for (const key of ['site', 'tables', 'operations', 'rights', 'uses', 'settings', 'secrets', 'addresses']) {
    assert.throws(() => validatePlugins([files({ ...data, [key]: {} })]), /Invalid plugin declaration/);
  }
  for (const provides of [[offer, offer], [{ ...offer, major: 2 }], [{ ...offer, sender: 'from' }]]) {
    assert.throws(() => validatePlugins([files({ ...data, provides })]), /at provides/);
  }
  assert.throws(() => validatePlugins([files({ ...data, needs: [{ publisher, id: 'example', version }] })]), /at provides/);
  assert.throws(() => validatePlugins([files({ ...forms, ...notice, uses: [offer] })]), /Invalid plugin declaration/);
});
