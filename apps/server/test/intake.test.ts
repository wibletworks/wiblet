// Submissions across an outage of management: the real program in its own process, the real server, real files and PostgreSQL.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { waiting } from '../../../internal/publishing/receipts.ts';
import { STAGES as TAKEN_FOR } from '../../intake/src/serve.ts';
import { enquiry, program, send, type Answer } from '../../intake/test/kit.ts';
import { compose, localState, startDatabase, type State } from '../src/checkout.ts';
import { adminPool, draftsPool, forServing, setUp, type DatabaseSettings } from '../src/database.ts';
import { fetchReceipts, FORMS, type Intake } from '../src/intake.ts';
import { setUpPublishing } from '../src/releases/setup.ts';
import { STAGES } from '../src/releases/stages.ts';
import { serve } from '../src/serve.ts';

const SITE = 'alder-street', OFFLINE = 7;
const root = mkdtempSync(join(tmpdir(), 'wiblet-intake-')), folder = join(root, 'intake'), at = (stage: string) => join(folder, stage);
const intake: Intake = { folder, every: 150, fresh: 1, forms: { ...FORMS, 'synthetic-enquiry': { ...FORMS['synthetic-enquiry']!, offline: OFFLINE } } };
let state: State, database: DatabaseSettings, admin: Pool, desk: Awaited<ReturnType<typeof program>>, server: Awaited<ReturnType<typeof serve>> | undefined;
const start = async (more: Partial<Intake> = {}) => { server = await serve({ port: 0, secret: state.secret, database: forServing(database), site: SITE, intake: { ...intake, ...more } }); };
const stop = async () => { await server?.stop(); server = undefined; };
/** The server as a program that dies at one step of one receipt. */
const dies = (step: string, attempt: string) => new Promise(ok => spawn(process.execPath, [fileURLToPath(new URL('./intake-crash.ts', import.meta.url))], { stdio: 'ignore', env: { ...process.env, CRASH: JSON.stringify({ database, site: SITE, intake, step, attempt }) } }).once('exit', (_code, signal) => ok(signal)));

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(what: string, is: () => Promise<boolean> | boolean) { for (let n = 0; n < 200; n++) { if (await is()) return; await wait(50); } assert.fail(`never: ${what}`); }
const inbox = async (stage: string) => (await admin.query('SELECT id FROM intake.receipts WHERE stage = $1 ORDER BY id', [stage])).rows.map(r => r.id as string);
const idle = (stage: string) => until('everything is fetched', async () => !(await waiting(at(stage))).length);
/** With the server up, a form is open again within a moment. */
const taken = async (stage: 'dev' | 'test' | 'production', value: object) => { let a: Answer; await until('it is taken', async () => (a = await send(desk.at[stage], value)).status < 300); return a!.body.receipt!; };
const refused = async (sent: Promise<Answer>) => { const { status, body } = await sent; return [status, body.error, body.receipt]; };
/** When the policy that is there now has run out, for every form or also for a low-risk one. */
const ranOut = async (seconds: number) => { const left = Date.parse(JSON.parse(readFileSync(join(at('test'), 'policy.json'), 'utf8')).renewed) + seconds * 1000 - Date.now(); await wait(Math.max(0, left) + 20); };

before(async () => {
  state = await localState(fileURLToPath(new URL('../../../.wiblet-local/test-releases/', import.meta.url))); startDatabase(state);
  database = { ...state.database, database: `intake_${Date.now()}` };
  const first = adminPool(state.database); await first.query(`CREATE DATABASE ${database.database}`); await first.end();
  await setUp(database, state.secret); await setUpPublishing(database); await setUpPublishing(database);
  admin = adminPool(database);
});
after(async () => { await stop(); await desk?.stop(); await admin.end(); compose(state, 'stop', 'db'); rmSync(root, { recursive: true, force: true }); });

test('off until someone starts that program, and closed until the server says what is open', async () => {
  assert.deepEqual(Object.keys(TAKEN_FOR), Object.keys(STAGES));
  await start(); await wait(400); assert.equal(existsSync(folder), false, 'the server makes no folder');
  await stop(); desk = await program(folder);
  assert.deepEqual(await refused(send(desk.at.test, enquiry('syn-1'))), [503, 'closed', undefined]);
  await start(); const id = await taken('test', enquiry('syn-1')); await idle('test');
  assert.deepEqual(await inbox('test'), [id]);
  const [row] = (await admin.query('SELECT * FROM intake.receipts')).rows, body = JSON.parse(row.body);
  assert.deepEqual([row.site, row.stage, row.form, body.fields, body.todo], [SITE, 'test', 'synthetic-enquiry', enquiry('syn-1').fields, ['notify']]);
  for (const change of ["UPDATE intake.receipts SET form = 'x'", 'DELETE FROM intake.receipts', 'TRUNCATE intake.receipts']) await assert.rejects(admin.query(change), /cannot change/);
  const own = draftsPool(database); await assert.rejects(own.query('DELETE FROM intake.receipts'), /permission denied/); await own.end();
});

test('A · with the server stopped the default form refuses, and the same gives one receipt once it is back', async () => {
  await stop(); await ranOut(1); const before = await inbox('test');
  assert.deepEqual(await refused(send(desk.at.test, enquiry('syn-a1', 'synthetic-default'))), [503, 'closed', undefined]);
  assert.equal((await waiting(at('test'))).length, 0);
  await start(); const id = await taken('test', enquiry('syn-a1', 'synthetic-default'));
  assert.equal(await taken('test', enquiry('syn-a1', 'synthetic-default')), id);
  await idle('test'); assert.deepEqual((await inbox('test')).filter(i => !before.includes(i)), [id]);
});

test('B and C · a low-risk form goes on for its time. The program restarts, the server is killed before and after it commits, and one receipt arrives', async () => {
  await stop(); await ranOut(1); const before = await inbox('test');
  const { body: { receipt: id } } = await send(desk.at.test, enquiry('syn-b1')); assert.ok(id);
  await desk.stop('SIGKILL'); desk = await program(folder);
  await ranOut(OFFLINE);
  assert.deepEqual(await refused(send(desk.at.test, enquiry('syn-b2'))), [503, 'closed', undefined], 'C: its time is over');
  assert.equal((await send(desk.at.test, enquiry('syn-b1'))).body.receipt, id, 'C: what was confirmed stays confirmed');

  const [attempt] = await waiting(at('test')) as [string], file = join(at('test'), 'receipts', `${attempt}.json`), was = readFileSync(file);
  assert.equal(await dies('read', attempt), 'SIGKILL'); assert.deepEqual(await inbox('test'), before);
  assert.equal(await dies('committed', attempt), 'SIGKILL'); assert.deepEqual((await inbox('test')).filter(i => !before.includes(i)), [id]);
  assert.equal((await waiting(at('test'))).length, 1, 'the mark is lost');
  assert.equal(await dies('committed', attempt), 'SIGKILL', 'and once more'); await start(); await idle('test');
  assert.deepEqual((await inbox('test')).filter(i => !before.includes(i)), [id]);
  assert.deepEqual(readFileSync(file), was, 'the receipt is as it was written');
  // Even if every mark goes, nothing is added.
  await stop(); const count = (await inbox('test')).length;
  for (const f of readdirSync(join(at('test'), 'receipts'))) if (f.endsWith('.taken')) rmSync(join(at('test'), 'receipts', f));
  await start(); await idle('test'); assert.equal((await inbox('test')).length, count);
});

test('D · low-risk no longer: that holds as soon as it arrives, and what was taken before is kept and fetched', async () => {
  await stop(); await ranOut(1);
  const { body: { receipt: id } } = await send(desk.at.test, enquiry('syn-d1')); assert.ok(id);
  await start({ forms: { 'synthetic-default': FORMS['synthetic-default']! } }); await idle('test');
  assert.deepEqual(await refused(send(desk.at.test, enquiry('syn-d2'))), [403, 'form', undefined]);
  assert.ok((await inbox('test')).includes(id));
  await stop(); await ranOut(1); assert.deepEqual(await refused(send(desk.at.test, enquiry('syn-d2'))), [403, 'form', undefined], 'nor cut off');
  await start();
});

test('the database stops while the server runs: the policy runs out by itself, and what was confirmed meanwhile arrives once', async () => {
  await taken('production', enquiry('syn-p0')); await idle('production');
  // The database that comes back is one from before this receipt.
  const lost = await taken('production', enquiry('syn-p1')); await idle('production');
  await admin.query('ALTER TABLE intake.receipts DISABLE TRIGGER keep'); await admin.query('DELETE FROM intake.receipts WHERE id = $1', [lost]); await admin.query('ALTER TABLE intake.receipts ENABLE TRIGGER keep');
  const before = [await inbox('test'), await inbox('production')], ids: { [stage: string]: string[] } = { test: [], production: [] };
  compose(state, 'stop', 'db'); await wait(1100);
  assert.deepEqual(await refused(send(desk.at.test, enquiry('syn-q0', 'synthetic-default'))), [503, 'closed', undefined], 'the server is there, but can’t take it');
  for (let n = 0; n < 20; n++) for (const stage of ['test', 'production'] as const) {
    const { status, body } = await send(desk.at[stage], enquiry(`syn-q${n}`)); if (status === 201) ids[stage]!.push(body.receipt!); else assert.equal(body.error, 'closed');
  }
  assert.ok(ids.test!.length && ids.production!.length, 'some were taken in the time there was');
  await ranOut(OFFLINE); assert.deepEqual(await refused(send(desk.at.test, enquiry('syn-r0'))), [503, 'closed', undefined]);
  startDatabase(state); await idle('test'); await idle('production'); ids.production!.push(lost);
  await until('what the database had lost is there again', async () => (await inbox('production')).includes(lost));
  for (const [n, stage] of ['test', 'production'].entries()) assert.deepEqual((await inbox(stage)).filter(i => !before[n]!.includes(i)), ids[stage]!.sort());
});

test('a damaged receipt is told and holds up nothing, and one that comes back is fetched', async () => {
  await stop(); const own = draftsPool(database), dir = join(at('test'), 'receipts'), sent = ['syn-w1', 'syn-w2', 'syn-w3'], fetch = (all = false) => fetchReceipts(own, SITE, 'test', at('test'), all);
  await start(); for (const key of sent) await taken('test', enquiry(key)); await idle('test'); await stop();
  // As if none had been fetched: another database, and marks that say otherwise.
  const other = `intake_again_${Date.now()}`; await admin.query(`CREATE DATABASE ${other}`);
  await setUp({ ...database, database: other }, state.secret); await setUpPublishing({ ...database, database: other });
  const empty = draftsPool({ ...database, database: other }), names = await waiting(at('test'), true), file = join(dir, `${names[1]}.json`), was = readFileSync(file);
  writeFileSync(file, was.subarray(0, 50));
  assert.deepEqual(await fetchReceipts(empty, SITE, 'test', at('test')), { added: 0, wrong: [] }, 'the marks are believed');
  const said = await fetchReceipts(empty, SITE, 'test', at('test'), true);
  assert.deepEqual([said.added, said.wrong], [names.length - 1, [`${names[1]}.json: it is damaged`]]);
  assert.equal(readFileSync(file).length, 50, 'it is left as it is');
  writeFileSync(file, was); assert.deepEqual(await fetchReceipts(empty, SITE, 'test', at('test'), true), { added: 1, wrong: [] });
  assert.deepEqual(await fetch(true), { added: 0, wrong: [] });
  // One mark can’t be written: that receipt is in the database, and the next one isn’t held up.
  const mark = `${file}.taken`, aside = join(root, 'aside'), next = join(dir, `${names[2]}.json.taken`);
  renameSync(mark, aside); rmSync(next);
  const { added, wrong } = await fetchReceipts(own, SITE, 'test', at('test'), false, (step, one) => { if (step === 'committed' && one === names[1]) mkdirSync(join(mark, 'x'), { recursive: true }); }); assert.equal(added, 0); assert.match(wrong.join(), new RegExp(`^${names[1]}.json: it is in the database, but can’t be marked`)); assert.ok(existsSync(next));
  rmSync(mark, { recursive: true }); renameSync(aside, mark);
  await Promise.all([own.end(), empty.end()]);
});

test('one that comes in during the first look is marked too, and a look at many is over as soon as the server stops', async () => {
  await start(); await taken('dev', enquiry('syn-l0')); await idle('dev'); await stop();
  const own = draftsPool(database), said = await fetchReceipts(own, SITE, 'dev', at('dev'), true, async step => { if (step === 'listed') assert.equal((await send(desk.at.dev, enquiry('syn-l1'))).status, 201); });
  assert.deepEqual(said, { added: 0, wrong: [] }); assert.equal((await waiting(at('dev'))).length, 1, 'it waits for the next look');
  assert.deepEqual(await fetchReceipts(own, SITE, 'dev', at('dev')), { added: 1, wrong: [] }); assert.equal((await waiting(at('dev'))).length, 0);
  let looked = 0; await fetchReceipts(own, SITE, 'dev', at('dev'), true, step => { if (step === 'read') looked++; }, () => looked > 0); assert.equal(looked, 1);
  await own.end();
});

test('a policy that can’t be written holds up no receipt, and a database that takes none closes the forms', async () => {
  await start(); await taken('dev', enquiry('syn-n0')); await idle('dev'); await stop();
  assert.equal((await send(desk.at.dev, enquiry('syn-n1'))).status, 201);
  const policy = join(at('dev'), 'policy.json'), aside = join(root, 'policy'); renameSync(policy, aside); mkdirSync(join(policy, 'x'), { recursive: true });
  // A server that was killed above, perhaps just then, may have left one.
  const halves = () => readdirSync(at('dev')).filter(f => f.endsWith('.new')), before = halves();
  await start(); await idle('dev'); await wait(500); await stop();
  assert.deepEqual(halves(), before, 'and leaves no halves behind');
  rmSync(policy, { recursive: true }); renameSync(aside, policy);

  await start(); await taken('dev', enquiry('syn-n2', 'synthetic-default')); await idle('dev');
  await admin.query('REVOKE INSERT ON intake.receipts FROM wiblet_drafts');
  try {
    const { body: { receipt: id } } = await send(desk.at.dev, enquiry('syn-n3', 'synthetic-default')); assert.ok(id);
    await until('it closes', async () => (await send(desk.at.dev, enquiry(`syn-n${Math.random().toString(36).slice(2)}`, 'synthetic-default'))).body.error === 'closed');
    await admin.query('GRANT INSERT ON intake.receipts TO wiblet_drafts'); await idle('dev'); assert.ok((await inbox('dev')).includes(id));
  } finally { await admin.query('GRANT INSERT ON intake.receipts TO wiblet_drafts'); }
  await taken('dev', enquiry('syn-n4', 'synthetic-default')); await stop();
});

test('two servers that fetch at once add each receipt once', async () => {
  await start(); await taken('dev', enquiry('syn-x')); await stop();
  const pools = [draftsPool(database), draftsPool(database)];
  for (let n = 0; n < 30; n++) await send(desk.at.dev, enquiry(`syn-x${n}`));
  const expected = await waiting(at('dev')), before = (await inbox('dev')).length; assert.ok(expected.length >= 20);
  const said = await Promise.all(pools.map(p => fetchReceipts(p, SITE, 'dev', at('dev'))));
  assert.equal(said[0]!.added + said[1]!.added, expected.length, 'none twice'); assert.deepEqual(said.flatMap(s => s.wrong), []);
  assert.equal((await inbox('dev')).length, before + expected.length);
  await Promise.all(pools.map(p => p.end()));
});
