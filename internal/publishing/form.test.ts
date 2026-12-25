import assert from 'node:assert/strict';
import test from 'node:test';
import { canonical, sha256 } from './delivery.ts';
import { compileForms, date, email, form, line, long } from './form.ts';

// Projection of the contract-1 declaration consumed here. The package validator runs separately.
const identity = { publisher: 'wiblet-works', id: 'forms', version: '1.0.4' };
const columns = { form: 'form', name: 'text?', from: 'email?', message: 'long?', more: 'answers',
  state: ['new', 'open', 'handled', 'spam'], note: 'long?', like: 'enquiry?' };
const operations = {
  send: { by: 'visitor', do: 'add', from: 'form', to: 'enquiry' },
  note: { by: 'handle', do: 'set', in: 'enquiry', columns: ['note'] },
  read: { by: 'read', do: 'list', of: 'enquiry' },
};
function fixture(change = {}) {
  const manifest = { ...identity, contract: 1, tables: { enquiry: { columns } }, operations, ...change };
  const bytes = Buffer.from(JSON.stringify(manifest));
  const digest = sha256(JSON.stringify([['plugin.json', sha256(bytes)]]));
  return { compiler: '1.0.0', draw: sha256('draw'), pin: { ...identity, digest }, files: new Map([['plugin.json', bytes]]) };
}
const host = fixture();
const to = 'forms.send';
const enquiry = form('enquiry', {
  to, privacy: 'We use your details to reply.',
  fields: { name: line('Your name'), from: email('Email'), message: long('Message'), day: date('Which day?', false) },
});
const options = { to, privacy: 'We use your email and question to reply.',
  fields: { from: email('Where can we reply?'), message: long('What would you like to know?') } };
const question = form('question', options);

test('two forms share one pinned operation and render the exact reviewed addresses only in release markup', () => {
  const forms = [enquiry, question];
  const preview = compileForms(host, forms);
  const { snapshot, html } = compileForms(host, JSON.parse(JSON.stringify(forms)), 'release');
  assert.deepEqual(preview.snapshot, snapshot);
  assert.equal(snapshot.operations.length, 1);
  assert.deepEqual(snapshot.build.forms.map(f => f.fields.length), [4, 2]);
  assert.notEqual(snapshot.forms[0]!.digest, snapshot.forms[1]!.digest);
  for (const [i, item] of snapshot.forms.entries()) {
    assert.ok(html[i]!.startsWith(`<form method="post" action="/-/forms/${item.id}/${item.digest}">`));
    assert.doesNotMatch(preview.html[i]!, /<form| action=| name=|submit/);
    assert.equal(preview.html[i]!.match(/ disabled/g)?.length, snapshot.build.forms[i]!.fields.length + 1);
    assert.match(preview.html[i]!, /Sending is off/);
  }
  assert.match(html[0]!, /type="email" name="from" required/);
  assert.match(html[0]!, /Which day\? \(optional\) <input type="date" name="day">/);
  assert.match(html[1]!, /id="privacy-question">We use your email and question to reply.<\/p><button aria-describedby="privacy-question"/);
  assert.throws(() => compileForms(host, [question, question]), /Duplicate/);
});

test('bind ordered plain text and escape it in both modes', () => {
  const text = '<script>"&\'';
  const edited = form('question', { ...options, privacy: text, fields: { ...options.fields, from: email(text) } });
  const result = compileForms(host, [edited]);
  for (const html of [result.html[0]!, compileForms(host, [edited], 'release').html[0]!]) {
    assert.doesNotMatch(html, /<script>/);
    assert.equal(html.match(/&lt;script&gt;&quot;&amp;&#39;/g)?.length, 2);
  }
  const labels = [text, options.fields.message.label];
  assert.equal(result.snapshot.build.forms[0]!.presentation, sha256(canonical({ labels, privacy: text })));
  const original = compileForms(host, [question]).snapshot.forms[0]!.digest;
  for (const change of [{ privacy: 'Changed' }, { fields: { ...options.fields, from: email('Changed') } },
    { fields: { ...options.fields, from: email(options.fields.from.label, false) } }]) {
    const next = form('question', { ...options, ...change });
    assert.notEqual(compileForms(host, [next]).snapshot.forms[0]!.digest, original);
  }
});

test('reject missing notices, arbitrary markup properties and untrusted targets after transport', () => {
  for (const change of [{ privacy: undefined }, { privacy: ' ' }, { privacy: '\u200b' }, { privacy: 'a'.repeat(501) },
    { to: 'https://example.invalid' }, { to: '//example.invalid' }, { to: 'forms.send?x' }, { action: '/other' },
    { to: 'forms.note' }, { to: 'forms.read' }, { to: 'other.send' }, { to: 'forms.missing' },
    { provider: 'example' }, { secret: 'fictional' }, { fields: {} }, { fields: { 'wiblet-key': line('Key') } },
    { fields: { from: { ...email('Email'), kind: 'file' } } }, { fields: { from: { ...email('Email'), value: 'raw' } } }]) {
    assert.throws(() => compileForms(host, [JSON.parse(JSON.stringify({ ...question, ...change }))], 'release'));
  }
  assert.throws(() => line(' '));
  assert.throws(() => form('question', { ...options, fields: Object.create({ from: email('From') }) }));
  assert.throws(() => compileForms(host, [question], 'active' as 'release'));
});

test('reject incompatible columns and staff fields while preserving extra typed questions', () => {
  for (const fields of [{ from: line('Email') }, { note: long('Private') }, { state: line('State') },
    { form: line('Name') }, { more: long('Answers') }, { like: line('Like') }]) {
    assert.throws(() => compileForms(host, [form('question', { ...options, fields })]), /visitor schema/);
  }
  const noExtras = fixture({ tables: { enquiry: { columns: { ...columns, more: 'long?' } } } });
  assert.throws(() => compileForms(noExtras, [enquiry]), /visitor schema/);
});

test('pin exact bytes and keep optional mail declarations out of pages and build data', () => {
  const consumer = fixture({ settings: { office: { type: 'email', required: true } },
    uses: [{ service: 'email.transactional', major: 1, purpose: 'submission.notice', recipient: 'office', template: 'submission.notice.v1' }] });
  assert.throws(() => compileForms({ ...consumer, pin: host.pin }, [question]), /bytes changed/);
  const output = compileForms(consumer, [question], 'release');
  assert.doesNotMatch(canonical(output), /office|submission.notice|email.transactional|provider|https?:|secret/i);
  assert.notEqual(output.snapshot.forms[0]!.digest, compileForms(host, [question]).snapshot.forms[0]!.digest);
});
