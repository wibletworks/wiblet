import assert from 'node:assert/strict';
import test from 'node:test';
import { bundleDigest, candidate, checkCandidate, readBuild, type Build, type Field, type Inventory } from './build.ts';
import { canonical, sha256, type Manifest } from './delivery.ts';

const pin = { publisher: 'example', id: 'forms', version: '1.0.0', digest: sha256('package') };
const fields: Field[] = [{ id: 'from', kind: 'email', required: true }];
const send: Build['operations'][number] = { id: 'forms.send', by: 'visitor', effect: 'act', input: fields, output: [] };
const form = { id: 'enquiry', to: send.id, fields, presentation: sha256('Email and privacy line') };
const plain: Build = {
  format: 1, compiler: '1.0.0', contract: 1, draw: sha256('drawing code'), live: null,
  plugins: [], operations: [], forms: [],
};
const build: Build = { ...plain, plugins: [pin], operations: [send], forms: [form] };
const pages: Manifest = {
  format: 1, design: plain.draw, content: sha256('words'), media: [], missing: sha256('missing'),
  pages: [{ path: '/', label: 'Home', file: sha256('page'), sends: true }],
};
const text = JSON.stringify(build);
const approved = candidate(text, pages, null);
const { forms, operations } = approved.snapshot;
const ready: Inventory = {
  contracts: [1], enabled: [pin], operations: [operations[0]!.digest], forms: [forms[0]!.digest], bundles: [],
};

test('key order and whitespace are immaterial and only derived addresses enter the page', () => {
  const copy = checkCandidate(canonical(build), pages, null, approved.digest, ready);
  assert.deepEqual(copy, approved);
  assert.equal(readBuild(' ' + text).digest, copy.snapshot.digest);
  assert.match(forms[0]!.address, /^\/-\/forms\/enquiry\/[0-9a-f]{64}$/);
  assert.throws(() => { copy.snapshot.build.forms[0]!.fields[0]!.required = false; }, TypeError);
  assert.ok(Object.isFrozen(forms[0]));
});

test('a different provider or compiler also changes the form address', () => {
  for (const change of [{ compiler: '1.0.1' }, { contract: 2 }, { plugins: [{ ...pin, digest: sha256('changed') }] },
    { plugins: [{ ...pin, version: '2.0.0' }] }, { forms: [{ ...form, presentation: sha256('changed') }] }]) {
    const altered = canonical({ ...build, ...change });
    const next = candidate(altered, pages, null);
    assert.notEqual(next.snapshot.digest, approved.snapshot.digest);
    assert.notEqual(next.snapshot.forms[0]!.address, forms[0]!.address);
    assert.throws(() => checkCandidate(altered, pages, null, approved.digest, ready), /approval/);
  }
  for (const change of [{ content: sha256('later draft') }, { pages: [] }]) {
    assert.throws(() => checkCandidate(text, { ...pages, ...change }, null, approved.digest, ready), /approval/);
  }
  assert.throws(() => candidate(text, { ...pages, design: sha256('other') }, null), /match build/);
});

test('no open metadata or hand-written endpoints, even inside a schema', () => {
  for (const change of [
    { stage: 'test' }, { secret: 'fictional' }, { map: 'private.ts' }, { compiler: 'https://example.invalid' },
    { plugins: [{ ...pin, key: 'example' }] }, { plugins: [{ ...pin, version: 'latest' }] },
    { operations: [{ ...send, code: 'internal' }] }, { forms: [{ ...form, address: '//example.invalid' }] },
    { forms: [{ ...form, id: '../wrong' }] }, { forms: [{ ...form, fields: [{ ...fields[0], default: 'hidden' }] }] },
  ]) assert.throws(() => readBuild(canonical({ ...build, ...change })));
  assert.throws(() => readBuild('{"contract":2,' + text.slice(1)), /unambiguous/);
  assert.throws(() => readBuild('{"private"'), /^Error: Invalid build JSON$/);
});

test('reject ambiguous, incompatible, missing and inaccessible form targets', () => {
  for (const change of [
    { plugins: [] }, { plugins: [pin, pin] }, { operations: [send, send] }, { forms: [form, form] },
    { operations: [{ ...send, by: 'member' }] }, { operations: [{ ...send, effect: 'read' }] },
    { forms: [{ ...form, to: 'unknown' }] }, { operations: [{ ...send, input: [] }] },
    { operations: [{ ...send, input: [...fields, ...fields] }] },
    { operations: [{ ...send, output: [{ ...fields[0], id: 'wiblet-key' }] }] },
    { forms: [{ ...form, fields: [{ ...fields[0], kind: 'file' }] }] },
  ]) assert.throws(() => readBuild(canonical({ ...build, ...change })));
});

test('bounded UTF-8, lists and bytes', () => {
  assert.throws(() => readBuild('é'.repeat(131073)), /256 KiB/);
  assert.throws(() => readBuild(canonical({ ...build, forms: Array(129).fill(form) })), /too many/);
  assert.throws(() => readBuild(canonical({ ...build, operations: [{ ...send, input: Array(51).fill(fields[0]) }] })), /too many/);
  assert.throws(() => bundleDigest(Buffer.alloc(0)), /size/);
  assert.throws(() => bundleDigest(Buffer.alloc(4 * 1024 * 1024 + 1)), /size/);
});

test('the stage must have each enabled exact pin and provisioned schema', () => {
  for (const change of [
    { contracts: [2] }, { enabled: [] }, { enabled: [pin, pin] }, { enabled: [{ ...pin, publisher: 'other' }] },
    { enabled: [{ ...pin, digest: sha256('other') }] }, { enabled: [{ ...pin, version: '1.0.1' }] },
    { operations: [] }, { forms: [sha256('old')] },
  ]) assert.throws(() => checkCandidate(text, pages, null, approved.digest, { ...ready, ...change }));
  assert.throws(() => checkCandidate(text, pages, null, approved.digest, null), /contract/);
});

test('server bytes are checked again independently of the stage and never returned', () => {
  const bytes = Buffer.from('synthetic server bytes');
  const live = bundleDigest(bytes);
  const source = canonical({ ...plain, live, operations: [{ ...send, id: 'site.send' }] });
  const staticPages = { ...pages, pages: [] };
  const copy = candidate(source, staticPages, bytes);
  const installed = { ...ready, operations: [copy.snapshot.operations[0]!.digest] };
  assert.throws(() => checkCandidate(source, staticPages, bytes, copy.digest, installed), /lacks live bundle/);
  const stage = { ...installed, bundles: [live] };
  assert.deepEqual(checkCandidate(source, staticPages, bytes, copy.digest, stage), copy);
  assert.ok(!canonical(copy).includes(bytes.toString()));
  bytes.fill(0);
  assert.throws(() => checkCandidate(source, staticPages, bytes, copy.digest, stage), /bundle changed/);
  assert.throws(() => candidate(source, staticPages, null), /bundle changed/);
});

test('existing static designs have no live dependency and still require approval', () => {
  const source = canonical(plain);
  assert.equal(readBuild(source).digest, 'c6b37a82e1683f5d93ea37d10dd1c1340e02916598e11b30e80f288d8fedf679');
  const files = { ...pages, pages: [{ path: '/', label: 'Home', file: sha256('page') }] };
  const copy = candidate(source, files, null);
  assert.deepEqual(checkCandidate(source, files, null, copy.digest, null), copy);
  assert.throws(() => checkCandidate(source, files, null, approved.digest, null), /approval/);
  assert.throws(() => candidate(source, pages, null), /needs a form/);
});

test('one declared visitor action serves two exact forms and refuses a stale schema', () => {
  const message = { id: 'message', kind: 'long', required: true };
  const enquiry = { ...form, fields: [{ id: 'name', kind: 'line', required: true }, ...fields, message,
    { id: 'day', kind: 'date', required: false }] };
  const question = { id: 'question', to: send.id, fields: [...fields, message], presentation: sha256('Reply and privacy') };
  const shared = { ...build, operations: [{ ...send, input: 'form' }], forms: [enquiry, question] };
  const source = canonical(shared);
  const copy = candidate(source, pages, null);
  const stage = { ...ready, operations: copy.snapshot.operations.map(op => op.digest), forms: copy.snapshot.forms.map(f => f.digest) };
  assert.notEqual(stage.forms[0], stage.forms[1]);
  assert.deepEqual(checkCandidate(source, pages, null, copy.digest, stage), copy);
  const changed = canonical({ ...shared, forms: [enquiry, { ...question, fields }] });
  const next = candidate(changed, pages, null);
  assert.equal(next.snapshot.forms[0]!.digest, stage.forms[0]);
  assert.notEqual(next.snapshot.forms[1]!.digest, stage.forms[1]);
  assert.throws(() => checkCandidate(changed, pages, null, next.digest, stage), /lacks form: question/);
  assert.throws(() => checkCandidate(changed, pages, null, copy.digest, stage), /approval/);
  for (const change of [{ forms: [] }, { forms: [{ ...question, fields: [] }] }, { operations: [send] },
    { operations: [{ ...send, input: '*' }] }, { operations: [{ ...send, input: 'form', by: 'member' }] }]) {
    assert.throws(() => readBuild(canonical({ ...shared, ...change })));
  }
});

test('staff actions reference distinct declared rights and are never form targets', () => {
  for (const [name, action, by] of [['read', 'list', 'read'], ['sort', 'move', 'handle'], ['note', 'set', 'handle'],
    ['export', 'export', 'export'], ['delete', 'delete', 'delete']]) {
    const op = { id: 'forms.' + name, do: action, by, effect: action === 'list' ? 'read' : 'act', input: fields, output: [] };
    const source = (change: object) => canonical({ ...build, forms: [], operations: [{ ...op, ...change }] });
    assert.equal(readBuild(source({})).build.operations[0]!.by, by);
    for (const wrong of ['member', 'visitor', 'agent', 'read', 'handle', 'export', 'delete'].filter(right => right !== by)) {
      assert.throws(() => readBuild(source({ by: wrong })), /staff right/);
    }
    if (action !== 'export') {
      assert.throws(() => readBuild(source({ effect: op.effect === 'read' ? 'act' : 'read' })), /staff effect/);
    }
    assert.throws(() => readBuild(source({ do: undefined, by: 'member' })), /audience/);
    assert.throws(() => readBuild(canonical({ ...build, operations: [op], forms: [{ ...form, to: op.id }] })), /visitor action/);
  }
});

test('package and visitor names exclude prototype properties and respect the narrower transport limits', () => {
  const many = Array.from({ length: 33 }, (_, n) => ({ ...send, id: 'forms.send' + n }));
  assert.throws(() => readBuild(canonical({ ...build, forms: [], operations: many })), /Too many operations/);
  for (const id of ['constructor', 'prototype', 'toString', '__proto__', 'a'.repeat(62)]) {
    for (const change of [{ plugins: [{ ...pin, publisher: id }] }, { forms: [{ ...form, id }] },
      { operations: [{ ...send, output: [{ ...fields[0], id }] }] },
      { forms: [], operations: [{ ...send, id: 'forms.' + id }] }]) {
      assert.throws(() => readBuild(canonical({ ...build, ...change })));
    }
  }
  assert.throws(() => readBuild(canonical({ ...build, operations: [{ ...send, output: [{ ...fields[0], id: 'a'.repeat(61) }] }] })));
});
