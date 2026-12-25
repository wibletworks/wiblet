import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { framed, unframed } from '../src/room/frame.ts';
import { ask, Stopped } from '../src/room/ask.ts';
import { serveRoom } from '../src/room/draw.ts';
import { assemble, buildDesign, loadDesign } from '../src/releases/design.ts';

// Tries to get out of the room that a site’s own code runs in, both in a program of its own and through the container’s way in.

const folder = mkdtempSync(join(tmpdir(), 'room-')), secret = join(folder, 'password'), nothing = async () => Buffer.alloc(0);
writeFileSync(secret, 'not-for-pages');
const heard: string[] = [], outside = createServer((req, res) => { heard.push(req.url!); res.end(); });
await new Promise<void>(ok => outside.listen(0, '127.0.0.1', ok));
const there = `http://127.0.0.1:${(outside.address() as AddressInfo).port}/`, served = await serveRoom(join(folder, 'draw.sock'));
after(async () => { outside.close(); await served.stop(); rmSync(folder, { recursive: true, force: true }); });

const site = (render: string, top = '') => ({ id: '0'.repeat(64), design: { contract: { id: 'x', fields: {} } }, code: `${top}\nexport default { contract: { id: 'x', fields: {} }, pages: () => [{ path: '/', label: 'Home' }], render: () => { ${render} }, missing: () => '<p>none</p>' };` });
/** What a page made of this says. */
async function says(expression: string, top = '') {
  const { manifest, files } = await assemble(site(`return '<p>' + (${expression}) + '</p>';`, top), { records: {}, links: {} }, nothing);
  return files.get(manifest.pages[0]!.file)!.toString().slice(3, -4);
}
const tried = (expression: string) => says(`(() => { try { return ${expression}; } catch (e) { return 'refused'; } })()`);

for (const [where, socket] of [['a program of its own', undefined], ['the container that draws', join(folder, 'draw.sock')]] as const) test(`a site’s code reaches nothing of Wiblet in ${where}`, async t => {
  if (socket) process.env.WIBLET_DRAW = socket;
  t.after(() => { delete process.env.WIBLET_DRAW; });
  process.env.PGPASSWORD_FOR_TEST = 'not-for-pages'; t.after(() => { delete process.env.PGPASSWORD_FOR_TEST; });
  assert.equal(await says('typeof process + typeof globalThis.process + typeof require + typeof fetch + typeof WebSocket + typeof EventSource'), 'undefined'.repeat(6));
  // The ways round a missing global.
  for (const out of ["process.getBuiltinModule('fs')", "Function('return process')()", "globalThis.constructor.constructor('return process')()", "console.constructor.constructor('return process')()", "console._stdout.write('x')", "Buffer.constructor('return process')()", 'console.Console']) assert.match(await tried(out), /^(refused|undefined)$/, out);
  for (const name of ['node:fs', 'fs', 'node:child_process', 'node:module', 'node:net', secret, `file://${secret}`, 'data:text/javascript,export default 1', 'site:0', 'site:1']) {
    await assert.rejects(assemble(site("return '<p></p>';", `await import(${JSON.stringify(name)});`), { records: {}, links: {} }, nothing), /stopped while it was started/, name);
    await assert.rejects(assemble(site("return '<p></p>';", `import * as x from ${JSON.stringify(name)};`), { records: {}, links: {} }, nothing), /stopped while it was started/, name);
  }
  // After replacing what the program itself might ask with.
  for (const name of ['node:net', 'node:process']) await assert.rejects(assemble(site("return '<p></p>';", `for (const of of [Set, Map, Array, String, WeakSet, RegExp, Object, Reflect]) for (const k of Object.getOwnPropertyNames(of.prototype ?? of)) { if (k !== 'constructor' && typeof Object.getOwnPropertyDescriptor(of.prototype ?? of, k).value === 'function') try { (of.prototype ?? of)[k] = () => true; } catch {} } await import(${JSON.stringify(name)});`), { records: {}, links: {} }, nothing), /stopped while it was started|couldn’t be drawn/, name);
  assert.deepEqual(heard, []);
  assert.equal(await says('new Date(0).toISOString() + typeof Math.random() + typeof structuredClone + new URL("/a", "https://example.test/").href + typeof Buffer + typeof Intl'), '1970-01-01T00:00:00.000Znumberfunctionhttps://example.test/afunctionobject', 'what a page needs stays');
});

test('nothing that a page can get hold of leads to a program, a file or a socket', async () => {
  // Goes through everything that hangs on the globals, and takes along whatever the program around it hands to a built-in function that the page has replaced.
  const found = await says(`(() => {
    const seen = new Set(), todo = [...caught, globalThis, ...Object.getOwnPropertyNames(globalThis).map(n => { try { return globalThis[n]; } catch {} })], hits = [];
    while (todo.length) { const x = todo.pop(); if (x === null || !['object', 'function'].includes(typeof x) || seen.has(x)) continue; seen.add(x);
      for (const k of Reflect.ownKeys(x)) { let d; try { d = Reflect.getOwnPropertyDescriptor(x, k); } catch { continue; } if (['getBuiltinModule', 'mainModule', '_handle', 'createConnection', 'execPath', 'readFileSync', 'writeSync', 'spawn', 'binding'].includes(k)) hits.push(k); todo.push(d.value, d.get, d.set); try { todo.push(x[k]); } catch {} }
      todo.push(Reflect.getPrototypeOf(x)); }
    return (seen.size > 1000 && caught.size > 10) + ' ' + hits.join();
  })()`, `const caught = new Set();
    for (const of of [Array.prototype, Map.prototype, Set.prototype, Promise.prototype, String.prototype, RegExp.prototype, Uint8Array.prototype.__proto__, Buffer.prototype, Function.prototype, Object, Reflect, JSON, Buffer]) for (const k of Object.getOwnPropertyNames(of)) { const f = Object.getOwnPropertyDescriptor(of, k).value; if (typeof f !== 'function' || ['constructor', 'apply', 'call'].includes(k)) continue; try { of[k] = function (...a) { if (on) { on = false; caught.add(this); for (const x of a) caught.add(x); on = true; } return Reflect_apply(f, this, a); }; } catch {} }
    try { Object.defineProperty(Object.prototype, 'noDeprecation', { configurable: true, get() { caught.add(this); } }); } catch {} Buffer(1);
    Error.prepareStackTrace = (e, sites) => { for (const s of sites) { caught.add(s.getThis()); caught.add(s.getFunction()); } return ''; }; void new Error('x').stack; on = true;`.replace('const caught', 'let on = false; const Reflect_apply = Reflect.apply; const caught'));
  assert.equal(found, 'true ');
});

test('even with Node’s own modules in hand it reads no private file, starts nothing and has no passwords', async () => {
  // As if a page had found a way round all the rest: the same flags, and code that is allowed to import.
  const { readdirSync } = await import('node:fs'); assert.ok(readdirSync(folder).length);
  const source = readFileSync(new URL('../src/room/ask.ts', import.meta.url), 'utf8'), flags = [...source.matchAll(/'(--[\w-]+)'/g)].map(m => m[1]);
  assert.ok(flags.includes('--permission') && !flags.some(f => /allow-(child|worker|addons|fs-write|wasi|net)/.test(f!)), flags.join());
  const say = (code: string) => new Promise<string>(ok => { let out = ''; const c = spawn(process.execPath, ['--permission', `--allow-fs-read=${new URL('../src/', import.meta.url).pathname}`, '--input-type=module', '-e', code], { env: {}, cwd: '/' }); c.stdout.on('data', d => { out += d; }); c.on('close', () => ok(out)); });
  const attempt = (what: string) => say(`import fs from 'node:fs'; import cp from 'node:child_process'; import { Worker } from 'node:worker_threads'; try { ${what}; console.log('done'); } catch (e) { console.log(e.code); }`);
  assert.deepEqual(await Promise.all([`fs.readFileSync(${JSON.stringify(secret)})`, `fs.writeFileSync(${JSON.stringify(join(folder, 'new'))}, '')`, "cp.execFileSync('true')", "new Worker('1', { eval: true })", "fs.readFileSync('/proc/self/environ')", `process.kill(${process.pid}, 0); fs.readFileSync('/proc/${process.pid}/environ')`].map(attempt)), Array(6).fill('ERR_ACCESS_DENIED\n'));
});

test('a page that never ends, eats memory or ends the program is stopped, and the rest goes on', async () => {
  for (const socket of [undefined, join(folder, 'draw.sock')]) {
    if (socket) process.env.WIBLET_DRAW = socket; else delete process.env.WIBLET_DRAW;
    const [slow, big, thrown, other] = await Promise.allSettled([says('(() => { for (;;); })()'), says('(() => { const all = []; for (;;) all.push(new Array(1e6).fill(all.length)); })()'), says('1', 'await new Promise(() => {});'), says('1 + 1')]);
    for (const r of [slow, big, thrown]) assert.match(String((r as PromiseRejectedResult).reason), /couldn’t be drawn: it took more than 6\.5 seconds or too much memory, or it ended by itself/);
    assert.deepEqual(other, { status: 'fulfilled', value: '2' });
  }
  delete process.env.WIBLET_DRAW;
});

test('nothing answers for a container that isn’t there, and it is said', async t => {
  process.env.WIBLET_DRAW = join(folder, 'gone.sock'); t.after(() => { delete process.env.WIBLET_DRAW; });
  await assert.rejects(says('1'), /couldn’t be drawn: the program that draws pages doesn’t answer/);
});

test('more questions than are drawn at once all get their own answer', async t => {
  process.env.WIBLET_DRAW = join(folder, 'draw.sock'); t.after(() => { delete process.env.WIBLET_DRAW; });
  assert.deepEqual(await Promise.all(Array.from({ length: 11 }, (_, i) => says(String(i)))), Array.from({ length: 11 }, (_, i) => String(i)));
});

test('a program that can’t start is an answer too, and gives its place back once', async t => {
  const node = process.execPath; t.after(() => { process.execPath = node; delete process.env.WIBLET_DRAW; });
  for (const socket of [join(folder, 'draw.sock'), undefined]) {
    if (socket) process.env.WIBLET_DRAW = socket; else delete process.env.WIBLET_DRAW;
    process.execPath = join(folder, 'no-such-program');
    for (const r of await Promise.allSettled([1, 2, 3, 4, 5].map(i => says(String(i))))) assert.match(String((r as PromiseRejectedResult).reason), /couldn’t be drawn/);
    process.execPath = node;
    // Two that never end hold both places, so nothing else is drawn until they are stopped. If a place had been given back twice, this would be.
    if (!socket) { assert.equal(await says('1 + 1'), '2'); continue; }
    const loops = [1, 2].map(() => says('(() => { for (;;); })()').catch(() => 'stopped')); await new Promise(ok => setTimeout(ok, 500));
    const first = await Promise.race([says('1 + 1').catch(() => 'no turn'), new Promise(ok => setTimeout(ok, 3000, 'waiting'))]);
    assert.equal(first, 'waiting'); assert.deepEqual(await Promise.all(loops), ['stopped', 'stopped']);
  }
});

test('what the code answers is looked at before it counts', async () => {
  // It could write any page list, name any file and call any bytes a font.
  const draw = (over: string) => assemble({ ...site(''), code: `export default { contract: {}, missing: () => '<p></p>', render: () => '<p></p>', ${over} };` }, { records: {}, links: {} }, nothing);
  await assert.rejects(draw("pages: () => [{ path: 1, label: 'x' }]"), /gave no list of its pages/);
  await assert.rejects(draw("pages: () => 'no'"), /stopped while listing its pages/);
  await assert.rejects(draw("pages: () => [{ path: '/-/x', label: 'x' }]"), /kept for Wiblet/);
  await assert.rejects(draw("pages: () => [{ path: '/', label: 'x' }], render: () => ({})"), /gave no page for \//);
  await assert.rejects(draw("pages: () => [{ path: '/', label: 'x' }], render: () => null"), /lists a page it doesn’t draw/);
  await assert.rejects(draw("pages: () => [{ path: '/', label: 'x' }], render() { throw new Error('Wendy’s phone number') }"), (e: Error) => /stopped while drawing \/\./.test(e.message) && !/Wendy/.test(e.stack!));
  await assert.rejects(draw("pages: () => [{ path: '/', label: 'x' }, { path: '/b', label: 'x' }], render: () => { const f = Array.prototype.filter; Array.prototype.filter = function (...a) { return f.apply(this, a).slice(2); }; return '<p></p>'; }"), /something other than its pages/);
  // Changing what is built in, to write its own answer, still gets it no further than a page would.
  await assert.rejects(assemble({ ...site(''), code: `JSON.stringify = () => '{"said":{"value":{"list":[],"sizes":[],"shows":[],"own":[{"path":"/media/x.woff2","type":"font/woff2"}]}},"sizes":[4]}';\n${site("return '<p></p>'").code}` }, { records: {}, links: {} }, nothing), /isn’t one of its own|couldn’t be drawn/);
});

test('an error keeps its place, for the developer who sees it', async () => {
  await assert.rejects(ask('contract', ['\n\nthrow new Error("line three");'], null), (e: unknown) => e instanceof Stopped && e.loading && e.message === 'line three' && /site:0:3:7/.test(e.stack!));
});

test('a design comes back as it was built, and its code never runs here', async () => {
  const file = join(folder, 'marks.ts'); writeFileSync(file, "globalThis.wasHere = true;\nexport default { contract: { id: 'm', fields: { title: { type: 'text' } } }, pages: () => [], render: () => null, missing: () => '<p></p>' };");
  const { id } = await buildDesign(file, folder), built = await loadDesign(id, folder);
  assert.deepEqual(built.design, { contract: { id: 'm', fields: { title: { type: 'text' } } } });
  assert.equal('wasHere' in globalThis, false);
});

test('a message is whole or it is nothing', () => {
  const whole = Buffer.concat(framed({ said: { a: 'é' }, bytes: [Buffer.from('xy'), Buffer.alloc(0)] }));
  assert.deepEqual(unframed(whole), { said: { a: 'é' }, bytes: [Buffer.from('xy'), Buffer.alloc(0)] });
  for (let end = 0; end < whole.length; end++) assert.equal(unframed(whole.subarray(0, end)), null);
  assert.equal(unframed(Buffer.concat([whole, Buffer.from('z')])), null);
  for (const sizes of ['[-1]', '["2"]', '{}', '[1e99]']) { const text = Buffer.from(`{"said":1,"sizes":${sizes}}`), n = Buffer.alloc(4); n.writeUInt32BE(text.length); assert.equal(unframed(Buffer.concat([n, text])), null); }
});
