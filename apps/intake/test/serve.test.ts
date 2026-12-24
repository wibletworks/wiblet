import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { markTaken, readReceipt, renew, waiting, type Policy, type Step } from '../../../internal/publishing/receipts.ts';
import { takeFor, type Stage } from '../src/serve.ts';
import { enquiry, program, send } from './kit.ts';

const roots: string[] = [], stops: (() => Promise<void>)[] = [];
after(async () => { for (const stop of stops) await stop(); for (const r of roots) rmSync(r, { recursive: true, force: true }); });
const newRoot = () => { const r = mkdtempSync(join(tmpdir(), 'wiblet-intake-')); roots.push(r); return r; };
const files = (root: string, stage: string) => readdirSync(join(root, stage, 'receipts')).sort();
const fields = ['name', 'message'];
/** What management would write. `ago` is how many seconds since it last did. */
const allow = (root: string, stage: string, ago = 0, more: Partial<Policy> = {}) => renew(join(root, stage), { format: 1, stage, renewed: new Date(Date.now() - ago * 1000).toISOString(), fresh: 30, most: 1000,
  forms: { 'synthetic-enquiry': { fields, offline: 120 }, 'synthetic-default': { fields } }, ...more });
async function taking(root: string, stage: Stage = 'test', options: Parameters<typeof takeFor>[3] = {}) {
  const one = await takeFor(root, stage, 0, options); stops.push(one.stop);
  await allow(root, stage);
  return one.origin;
}
const error = async (sent: ReturnType<typeof send>) => { const { status, body } = await sent; return [status, body.error]; };

test('what is confirmed is in a file first, once, and the same again gets the same receipt', async () => {
  const root = newRoot(), to = await taking(root), first = await send(to, enquiry('syn-1'));
  assert.deepEqual([first.status, first.body.status], [201, 'kept']);
  const [name] = files(root, 'test'); assert.deepEqual(files(root, 'test'), [`${sha256('["synthetic-enquiry","syn-1"]')}.json`]);
  const kept = JSON.parse(readFileSync(join(root, 'test', 'receipts', name!), 'utf8'));
  assert.deepEqual([kept.id, kept.stage, kept.form, kept.key, kept.fields, kept.todo], [first.body.receipt, 'test', 'synthetic-enquiry', 'syn-1', enquiry('syn-1').fields, ['notify']]);
  assert.equal(statSync(join(root, 'test', 'receipts', name!)).mode & 0o77, 0, 'only this account reads it');
  const was = readFileSync(join(root, 'test', 'receipts', name!)), again = await send(to, { fields: { message: 'Synthetic 001', name: 'Synthetic Person' }, key: 'syn-1', form: 'synthetic-enquiry' });
  assert.deepEqual([again.status, again.body], [200, first.body], 'in whatever order it is written');
  assert.deepEqual(await error(send(to, enquiry('syn-1', undefined, 'Other words'))), [409, 'other-words']);
  assert.deepEqual(readFileSync(join(root, 'test', 'receipts', name!)), was);
  assert.notEqual((await send(to, enquiry('syn-1', 'synthetic-default'))).body.receipt, first.body.receipt, 'another form is another attempt');
});

test('F · the port decides the stage: one that a request names is refused, and Test and Production share nothing', async () => {
  const root = newRoot(), t = await taking(root), p = await taking(root, 'production'), same = enquiry('syn-f1');
  for (const sent of [send(t, { ...same, stage: 'production' }), send(t, { ...same, stage: 'test' }), send(t, same, { headers: { 'x-wiblet-stage': 'production' } })]) assert.deepEqual(await error(sent), [422, 'stage']);
  assert.deepEqual(await error(send(t, same, { path: '/submissions?stage=production' })), [400, 'query']);
  assert.deepEqual(await error(send(t, same, { path: '/production/submissions' })), [404, 'not-found']);
  assert.deepEqual(await error(send(t, { ...same, fields: { ...same.fields, stage: 'production' } })), [422, 'fields']);
  assert.deepEqual(await error(send(t, same, { headers: { host: new URL(p).host } })), [403, 'wrong-host']);
  assert.deepEqual([files(root, 'test'), files(root, 'production')], [[], []]);
  const [one, two] = [await send(t, same), await send(p, same)];
  assert.deepEqual([one.status, two.status], [201, 201]); assert.notEqual(one.body.receipt, two.body.receipt);
  assert.deepEqual(files(root, 'test'), files(root, 'production')); // One name, in two folders.
  assert.deepEqual([(await send(t, same)).body.receipt, (await send(p, same)).body.receipt], [one.body.receipt, two.body.receipt]);
  // A receipt or a policy that got into the other’s folder doesn’t count there.
  await assert.rejects(readReceipt(join(root, 'test'), 'production', basename(files(root, 'test')[0]!, '.json')), /somewhere else/);
  await renew(join(root, 'production'), JSON.parse(readFileSync(join(root, 'test', 'policy.json'), 'utf8')));
  assert.deepEqual(await error(send(p, enquiry('syn-f2'))), [503, 'closed']);
});

test('anything but one small, plain submission from here is refused, and nothing is kept', async () => {
  const root = newRoot(), to = await taking(root), good = enquiry('syn-2');
  const wrong: [string, Parameters<typeof send>[2] | object, number, string][] = [
    ['another name', { headers: { host: 'example.test' } }, 403, 'wrong-host'], ['a page elsewhere', { headers: { origin: 'http://127.0.0.1:4324' } }, 403, 'wrong-origin'],
    ['a look', { method: 'GET', raw: '' }, 405, 'only-post'], ['another method', { method: 'PUT' }, 405, 'only-post'], ['a browser’s question first', { method: 'OPTIONS' }, 405, 'only-post'],
    ['a plain form', { headers: { 'content-type': 'application/x-www-form-urlencoded' } }, 415, 'json-only'], ['no JSON', { raw: '{"form"' }, 400, 'not-json'], ['bytes that are no text', { raw: Buffer.concat([Buffer.from('{"form":"synthetic-enquiry","key":"syn-u","fields":{"name":"'), Buffer.from([0xff]), Buffer.from('"}}')]) }, 400, 'not-json'],
    ['too much', { raw: JSON.stringify(enquiry('syn-2', undefined, 'x'.repeat(20_000))) }, 413, 'too-large']];
  for (const [what, how, status, said] of wrong) assert.deepEqual(await error(send(to, good, how)), [status, said], what);
  const shapes: unknown[] = [null, [], { ...good, more: 1 }, { ...good, key: '../../x' }, { ...good, key: 'abc' }, { ...good, key: 7 }, { ...good, form: 'Synthetic' }, { form: good.form, key: good.key }, { ...good, fields: {} },
    { ...good, fields: ['a'] }, { ...good, fields: { name: { a: 1 } } }, enquiry('syn-2', undefined, 'x'.repeat(5001))];
  for (const s of shapes) assert.deepEqual(await error(send(to, s)), [422, 'shape'], JSON.stringify(s)?.slice(0, 80));
  assert.deepEqual(await error(send(to, enquiry('syn-2', 'constructor'))), [403, 'form']);
  assert.deepEqual(await error(send(to, enquiry('syn-2', 'another-form'))), [403, 'form']);
  assert.deepEqual(files(root, 'test'), []);
});

test('A, C and D · without a fresh policy only a low-risk form is taken, for its own time, and what was confirmed stays', async () => {
  const root = newRoot(), to = await taking(root), at = async (ago: number, more?: Partial<Policy>) => allow(root, 'test', ago, more);
  const early = await send(to, enquiry('syn-b1')), other = await send(to, enquiry('syn-a0', 'synthetic-default'));
  await at(31);
  assert.deepEqual(await error(send(to, enquiry('syn-a1', 'synthetic-default'))), [503, 'closed'], 'A: the default refuses');
  assert.equal((await send(to, enquiry('syn-b2'))).status, 201);
  await at(121);
  assert.deepEqual(await error(send(to, enquiry('syn-c1'))), [503, 'closed'], 'C: its time is over');
  assert.deepEqual([(await send(to, enquiry('syn-b1'))).body, (await send(to, enquiry('syn-a0', 'synthetic-default'))).body], [early.body, other.body], 'C: a repeat still gets its receipt');
  await at(-60); assert.deepEqual(await error(send(to, enquiry('syn-c2'))), [503, 'closed'], 'one from the future would never end');
  await at(31, { forms: { 'synthetic-enquiry': { fields } } });
  assert.deepEqual(await error(send(to, enquiry('syn-d1'))), [503, 'closed'], 'D: no longer low-risk, as soon as that arrives');
  await at(0, { forms: {} });
  assert.deepEqual(await error(send(to, enquiry('syn-d2'))), [403, 'form'], 'D: no longer open');
  const policy = join(root, 'test', 'policy.json');
  for (const text of ['{"format":1', '{}', JSON.stringify({ ...JSON.parse(readFileSync(policy, 'utf8')), fresh: 1e9 })]) { writeFileSync(policy, text); assert.deepEqual(await error(send(to, enquiry('syn-c3'))), [503, 'closed'], text.slice(0, 20)); }
  rmSync(policy); assert.deepEqual(await error(send(to, enquiry('syn-c3'))), [503, 'closed'], 'none at all');
  assert.ok(!readdirSync(join(root, 'test')).includes('policy.json'), 'it never makes one itself');
  assert.equal(files(root, 'test').length, 3);
});

test('a clock that is put back doesn’t give a low-risk form more time, and one spelling of JSON is as good as another', async () => {
  const root = newRoot(); let clock = Date.now(); const site = await takeFor(root, 'test', 0, { now: () => clock }); await allow(root, 'test', 100);
  try {
    assert.equal((await send(site.origin, enquiry('syn-t1'), { headers: { 'content-type': 'Application/JSON ; charset=utf-8' } })).status, 201);
    clock += 30_000; assert.equal((await send(site.origin, enquiry('syn-t2'))).body.error, 'closed');
    await allow(root, 'test', 119); clock = Date.now(); assert.equal((await send(site.origin, enquiry('syn-t3'))).status, 201);
    clock -= 60_000; await new Promise(r => setTimeout(r, 1100));
    assert.equal((await send(site.origin, enquiry('syn-t4'))).body.error, 'closed');
  } finally { await site.stop(); }
});

test('E · nothing is confirmed that couldn’t be kept, and what was confirmed stays', async () => {
  // A full disk, given by hand at the moment the file is written, and at the moment the folder is flushed.
  const root = newRoot(); let full: Step | undefined;
  const to = await taking(root, 'test', { at: step => { if (step === full) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); } }), first = await send(to, enquiry('syn-e1'));
  full = 'begun'; assert.deepEqual(await error(send(to, enquiry('syn-e2'))), [503, 'storage']);
  assert.equal(files(root, 'test').length, 1, 'nor is a half left');
  full = 'linked'; assert.deepEqual(await error(send(to, enquiry('syn-e3'))), [503, 'storage']);
  full = undefined; assert.equal((await send(to, enquiry('syn-e3'))).status, 200, 'it was there, only not confirmed');
  assert.deepEqual((await send(to, enquiry('syn-e1'))).body, first.body);
  // A folder that has gone isn’t made again empty.
  const dir = join(root, 'test', 'receipts'); renameSync(dir, `${dir}-away`);
  assert.deepEqual(await error(send(to, enquiry('syn-e4'))), [503, 'storage']);
  renameSync(`${dir}-away`, dir); assert.equal(files(root, 'test').length, 2);

  // The real program on a folder it may read and not write. An administrator may write anywhere, so then it runs as nobody.
  const shut = newRoot(); chmodSync(shut, 0o777); const nobody = process.getuid!() === 0 ? 65534 : undefined, real = await program(shut, nobody);
  await allow(shut, 'test'); const had = await send(real.at.test, enquiry('syn-e5')); assert.equal(had.status, 201);
  chmodSync(join(shut, 'test', 'receipts'), 0o555);
  assert.deepEqual(await error(send(real.at.test, enquiry('syn-e6'))), [503, 'storage']);
  assert.deepEqual((await send(real.at.test, enquiry('syn-e5'))).body, had.body);
  assert.equal(files(shut, 'test').length, 1);
  assert.match(real.said(), /^Test site: EACCES\n$/, 'its log names the failure and not what was sent');
  chmodSync(join(shut, 'test', 'receipts'), 0o755); await real.stop();
});

test('when too much waits it refuses, until some is fetched', async () => {
  const root = newRoot(), to = await taking(root); await allow(root, 'test', 0, { most: 3 });
  const said = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(n => send(to, enquiry(`syn-m${n}`))));
  const kept = said.filter(s => s.status === 201).length; assert.ok(kept >= 1 && kept <= 3, 'also when they come at once');
  for (let n = kept; n < 3; n++) assert.equal((await send(to, enquiry(`syn-n${n}`))).status, 201);
  assert.deepEqual(await error(send(to, enquiry('syn-o1'))), [503, 'full']); assert.equal((await waiting(join(root, 'test'))).length, 3);
  await markTaken(join(root, 'test'), (await waiting(join(root, 'test')))[0]!);
  assert.equal((await send(to, enquiry('syn-o1'))).status, 201);
});

test('a damaged receipt is never taken for none, and never confirmed', async () => {
  const root = newRoot(), to = await taking(root); await send(to, enquiry('syn-g1'));
  const file = join(root, 'test', 'receipts', files(root, 'test')[0]!), was = readFileSync(file, 'utf8');
  for (const text of ['', was.slice(0, 40), was.replace('Synthetic 001', 'Synthetic 002')]) {
    writeFileSync(file, text); assert.deepEqual(await error(send(to, enquiry('syn-g1'))), [503, 'storage']);
    assert.equal(readFileSync(file, 'utf8'), text, 'nor written over');
  }
  assert.equal((await send(to, enquiry('syn-g2'))).status, 201, 'others go on');
});

test('killed at each step before the answer: the same sent again gives exactly one receipt', async () => {
  for (const [n, step] of (['begun', 'written', 'linked', 'flushed'] as Step[]).entries()) {
    const root = newRoot(), child = spawn(process.execPath, [fileURLToPath(new URL('./crash.ts', import.meta.url))], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, CRASH: JSON.stringify({ root, stage: 'test', step }) } });
    const ended = new Promise(ok => child.once('exit', (_code, signal) => ok(signal))), origin = await new Promise<string>(ok => child.stdout.once('data', c => ok(String(c).trim())));
    await allow(root, 'test');
    await assert.rejects(send(origin, enquiry('syn-k1')), step); assert.equal(await ended, 'SIGKILL');
    const there = files(root, 'test').filter(f => f.endsWith('.json')); assert.equal(there.length, n < 2 ? 0 : 1, step);
    for (const f of files(root, 'test')) if (f.endsWith('.new')) utimesSync(join(root, 'test', 'receipts', f), 1, 1);
    const kept = there[0] && JSON.parse(readFileSync(join(root, 'test', 'receipts', there[0]), 'utf8')).id, to = await taking(root), again = await send(to, enquiry('syn-k1'));
    assert.equal(again.status, n < 2 ? 201 : 200, step); if (kept) assert.equal(again.body.receipt, kept);
    assert.deepEqual((await send(to, enquiry('syn-k1'))).body, again.body);
    assert.equal(files(root, 'test').length, 1, `${step}: no half is left either`);
  }
});

test('two programs on one folder, the same attempt at the same moment: one receipt, and both give it', async () => {
  const root = newRoot(); mkdirSync(join(root, 'test'), { recursive: true });
  const [a, b] = await Promise.all([program(root), program(root)]); await allow(root, 'test');
  for (let n = 0; n < 25; n++) {
    const said = await Promise.all([a, b, a, b].map(p => send(p.at.test, enquiry(`syn-t${n}`))));
    assert.deepEqual(said.map(s => s.status).sort(), [200, 200, 200, 201]); assert.equal(new Set(said.map(s => s.body.receipt)).size, 1);
    const [x, y] = await Promise.all([send(a.at.test, enquiry(`syn-u${n}`, undefined, 'One')), send(b.at.test, enquiry(`syn-u${n}`, undefined, 'Two'))]);
    assert.deepEqual([x.status, y.status].sort(), [201, 409], 'with other words, one is told');
  }
  assert.equal(files(root, 'test').length, 50);
  await Promise.all([a.stop(), b.stop()]);
});

test('nothing it loads can reach a database, management or a release', () => {
  const seen = new Set<string>(), look = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, name] of readFileSync(file, 'utf8').matchAll(/\b(?:from|import)\b\s*\(?\s*['"`]([^'"`]+)/g)) {
      if (name!.startsWith('node:')) continue;
      assert.match(name!, /^\.{1,2}\//, `${file} loads ${name}`);
      look(new URL(name!, `file://${file}`).pathname);
    }
  };
  look(fileURLToPath(new URL('../src/serve.ts', import.meta.url)));
  assert.deepEqual([...seen].map(f => f.split('/').slice(-3).join('/')).sort(), ['intake/src/serve.ts', 'internal/publishing/delivery.ts', 'internal/publishing/receipts.ts']);
  // `delivery.ts` can write releases too. This uses it only for names and flushing.
  for (const f of seen) if (!f.endsWith('delivery.ts')) assert.doesNotMatch(readFileSync(f, 'utf8'), /writeDelivery|readDelivery|pointer/, f);
});
