// The Bridge beside `wiblet site`, without Docker Compose for the rest: its database, Keeper and a live side for each stage.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { peerFile, reachFile } from '../../bridge/src/folder.ts';
import { meetingPlace } from '../../bridge/src/main.ts';
import { asking } from '../../../internal/bridge/link.ts';
import { bridgesHere } from '../src/bridge-local.ts';
import { pair } from '../src/bridge.ts';
import { compose, type State } from '../src/checkout.ts';

const dir = mkdtempSync(join(tmpdir(), 'wb-local-')), { folder, sockets } = bridgesHere(dir), state = (stage = 'test') => JSON.parse(readFileSync(join(dir, 'bridge/keeper', stage, 'state.json'), 'utf8')) as State;
const children = new Set<ChildProcess>();
const start = (...stages: string[]) => { const child = spawn(process.execPath, [fileURLToPath(new URL('../src/bridge-local.ts', import.meta.url)), dir, ...stages], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); children.add(child); return child; };
const gone = async (child: ChildProcess, how: () => void) => { const left = once(child, 'exit'); how(); await left; children.delete(child); };
async function until(what: string, is: () => Promise<boolean> | boolean) { for (let n = 0; n < 300; n++) { if (await Promise.resolve(is()).catch(() => false)) return; await new Promise(r => setTimeout(r, 100)); } assert.fail(`never: ${what}`); }
const running = (stage = 'test') => compose(state(stage), 'ps', '--status', 'running', '-q').trim() !== '';
const lives = () => execFileSync('ps', ['-eo', 'pid,args'], { encoding: 'utf8' }).split('\n').filter(l => l.includes('bridge/src/main.ts') && l.includes(dir)).map(l => Number(l.trim().split(' ')[0]));
const ready = async (stage: 'test' | 'production') => { const p = peerFile.read(join(folder, stage))!; return ((await asking(sockets[stage]!, { ...p, bridge: p.bridge! })('status')) as { state: string }).state === 'ready'; };

after(() => {
  for (const child of children) child.kill('SIGKILL');
  for (const stage of ['test', 'production']) try { compose(state(stage), 'down', '--volumes'); } catch { /* It never got that far. */ }
  rmSync(meetingPlace(dir), { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true });
});

test('two sites run independently, one that is killed comes back, and it ends with the last site', { timeout: 160_000 }, async () => {
  const one = start('test'), two = start('production');
  for (const stage of ['test', 'production'] as const) await until(`${stage} is paired`, async () => !!(await pair(sockets[stage]!, join(folder, stage))));
  await until('both are ready', async () => await ready('test') && await ready('production'));
  assert.notEqual(reachFile.read(join(dir, 'bridge/live/test'))!.password, reachFile.read(join(dir, 'bridge/live/production'))!.password);

  assert.notEqual(state().project, state('production').project);
  assert.notEqual(state().database.port, state('production').database.port);
  assert.notEqual(state().database.adminPassword, state('production').database.adminPassword);
  const prod = compose(state('production'), 'ps', '-q');
  const [first] = lives(); assert.equal(lives().length, 2); process.kill(first!, 'SIGKILL');
  await until('another is there', () => lives().length === 2 && !lives().includes(first!)); await until('it answers', async () => await ready('test') && await ready('production'));

  await gone(one, () => { one.kill('SIGINT'); }); assert.ok(!running() && running('production')); assert.equal(compose(state('production'), 'ps', '-q'), prod); assert.ok(await ready('production')); await until('only that one’s live side went', () => lives().length === 1);
  // Whoever started the other one is gone without a word.
  await gone(two, () => { two.disconnect(); }); assert.equal(running(), false); assert.deepEqual(lives(), []);

  // Two for the same stage. The second waits, and takes over.
  const both = [start('test'), start('test')]; await until('it answers', () => ready('test')); await new Promise(r => setTimeout(r, 1500)); assert.equal(lives().length, 1);
  compose(state(), 'kill', 'db'); await until('its database is started again', async () => running() && await ready('test'));
  for (const child of both) { await until('one of them has it', () => ready('test')); await gone(child, () => { child.kill('SIGINT'); }); }

  const again = start('test'); await until('it is there again, with what it had', () => ready('test'));
  await gone(again, () => { again.kill('SIGTERM'); }); assert.equal(running(), false);
});

test('an old Keeper or a damaged peer leaves the stage closed without introducing a replacement', async () => {
  const legacy = join(dir, 'bridge/keeper/state.json');
  mkdirSync(join(dir, 'bridge/keeper'), { recursive: true });
  writeFileSync(legacy, '{}');
  const old = start('dev');
  assert.equal((await once(old, 'exit'))[0], 1); children.delete(old);
  assert.ok(!existsSync(join(dir, 'bridge/live/dev')));
  rmSync(legacy);
  mkdirSync(join(folder, 'dev'), { recursive: true });
  writeFileSync(join(folder, 'dev/bridge.json'), 'broken');
  const damaged = start('dev');
  assert.equal((await once(damaged, 'exit'))[0], 1); children.delete(damaged);
  assert.ok(!existsSync(join(dir, 'bridge/keeper/dev')));
  assert.deepEqual(bridgesHere(dir).sockets, sockets);
});
