import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { uptime } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { introduce, peerFile, reachFile, selfFile, STAGES, type Stage } from '../../bridge/src/folder.ts';
import { keepAll } from '../../bridge/src/keeper.ts';
import { ELSEWHERE, frontOf, meetingPlace, socketOf } from '../../bridge/src/main.ts';
import type { Bridges } from './bridge.ts';
import { compose, freePort, projectName, startDatabase, type State } from './checkout.ts';
import { keepPrivate, secret } from './installation.ts';

// Without Docker Compose: the Bridge beside `wiblet site`. This program starts its database, keeps it, and runs one live side for each stage that
// is served, each in a process of its own. It is a process of its own too, so whatever goes wrong here, the pages go on.

const parts = (installation: string) => { const at = join(installation, 'bridge'); return { admins: join(at, 'admin'), lives: join(at, 'live'), keeper: join(at, 'keeper') }; };

/** For `wiblet start`: where the live sides of this installation answer, whenever they run. */
export function bridgesHere(installation: string): Bridges {
  const place = meetingPlace(installation), { admins } = parts(installation);
  return { folder: admins, sockets: Object.fromEntries(STAGES.map(stage => [stage, socketOf(place, stage)])) };
}

/** Begins it beside the pages and forgets about it. It ends with this process. Gives where each stage’s pages hand over what visitors send. */
export function liveBeside(installation: string, stages: string[]): (stage: string) => string | undefined {
  for (const stage of stages) {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), installation, stage], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    child.on('error', error => console.error(`What is live on the site isn’t running: ${error.message}`));
    child.unref(); (child.channel as unknown as { unref(): void }).unref();
  }
  try { const place = meetingPlace(installation); return stage => frontOf(place, stage); } catch { return () => undefined; } // The other process says why. The pages go on.
}

/** Whether the process that wrote this still runs. After another start of the computer its number can be anyone’s. */
const alive = (file: string, pid: number) => { try { if (statSync(file).mtimeMs < Date.now() - uptime() * 1000) return false; process.kill(pid, 0); return true; } catch { return false; } };
/** Everyone who needs the database says so in a file with the number of their process. The last one stops it. */
function using(running: string) {
  mkdirSync(running, { recursive: true, mode: 0o700 });
  const mine = join(running, String(process.pid));
  writeFileSync(mine, '');
  return { last(): boolean { try { unlinkSync(mine); } catch { /* Gone already. */ } return !readdirSync(running).some(n => { if (alive(join(running, n), Number(n))) return true; try { unlinkSync(join(running, n)); } catch { /* Someone else tidied it. */ } return false; }); } };
}

async function beside(installation: string, stage: Stage) {
  const { admins, lives, keeper: root } = parts(installation), { sockets } = bridgesHere(installation), place = meetingPlace(installation), stop = new AbortController(), children = new Set<ChildProcess>();
  const keeper = join(root, stage), file = join(keeper, 'state.json'), folder = join(lives, stage), admin = join(admins, stage);
  if (existsSync(join(root, 'state.json'))) throw new Error('Shared Bridge found. Keep a backup and follow docs/setup.md before upgrading.');
  const reach = reachFile.read(folder), peer = peerFile.read(admin), self = selfFile.read(folder);
  if ([reach, peer, self].some(item => item && item.stage !== stage) ||
      (reach && !existsSync(file)) || (peer?.bridge && (peer.bridge !== self?.key.public || peer.name !== reach?.name)) ||
      (self?.admin && (self.admin !== peer?.key.public || !reach?.established))) {
    throw new Error(`${stage}: Bridge files are missing or do not match. Restore the matching backup. See docs/setup.md.`);
  }
  mkdirSync(keeper, { recursive: true, mode: 0o700 });
  if (!existsSync(file)) {
    const made = { project: `${projectName()}-bridge-${stage}`, secret: '', database: { port: await freePort(), database: 'postgres', adminPassword: secret(), identityPassword: '', draftsPassword: '' } } satisfies State;
    try { keepPrivate(file, JSON.stringify(made, null, 2) + '\n'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; } // Another one was first.
  }
  const state = JSON.parse(readFileSync(file, 'utf8')) as State;

  if (!new RegExp(`^wiblet-local-[a-f0-9]{8}-bridge-${stage}$`).test(state.project) ||
      (reach && (reach.host !== '127.0.0.1' || reach.port !== state.database.port))) throw new Error(`${stage}: wrong Keeper state. Restore the matching backup.`);
  introduce(admin, folder);
  const here = using(join(keeper, 'running'));

  function live(stage: Stage, wait = 500) {
    if (stop.signal.aborted) return;
    const began = Date.now(), child = spawn(process.execPath, [fileURLToPath(new URL('../../bridge/src/main.ts', import.meta.url)), stage, join(lives, stage), sockets[stage]!, frontOf(place, stage)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    children.add(child);
    child.once('exit', code => {
      children.delete(child);
      // Another `wiblet site` has this stage. If that one ends, this takes over.
      if (code === ELSEWHERE) { if (!stop.signal.aborted) setTimeout(live, 5000, stage, 500).unref(); return; }
      // Longer each time, unless it ran for a while.
      const next = Date.now() - began > 60_000 ? 500 : Math.min(wait * 2, 60_000);
      if (!stop.signal.aborted) { console.error(`What is live on ${stage} has stopped. It starts again in ${Math.round(next / 1000) || 1} s.`); setTimeout(live, next, stage, next); }
    });
  }
  let ending = false;
  const end = async () => {
    if (ending) return; ending = true; stop.abort();
    await Promise.all([...children].map(child => new Promise(done => { child.once('exit', done); child.kill(); setTimeout(() => child.kill('SIGKILL'), 5000).unref(); })));
    if (here.last()) try { compose(state, 'stop', 'db'); } catch { /* Docker may be gone already. */ }
    process.exit(0);
  };
  // Ctrl+C reaches everything in the terminal at once. Whoever started this may also just be gone.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, end);
  process.on('disconnect', end);

  live(stage);
  const { port, adminPassword: password } = state.database;
  let said = false, tried = 0;
  /** Not in the pages' process, because this waits. Also when it stops later, as when Docker is started again. */
  const wake = () => {
    if (stop.signal.aborted || Date.now() - tried < 15_000) return;
    tried = Date.now();
    try {
      // An established server must already have a container. Never let Compose initialise a replacement.
      if (reachFile.read(folder)?.established) {
        if (!compose(state, 'ps', '-aq', 'db').trim()) throw new Error('Missing Bridge database container. Restore its backup.');
        compose(state, 'start', 'db');
      } else startDatabase(state);
      if (said) console.log('What is live on the site has its database again.');
      said = false;
    } catch (error) {
      if (!said) console.error(`What is live on the site waits for its database, which Docker runs (${String((error as Error).message).split('\n')[0]!.slice(0, 120)}). The pages don’t need it.`);
      said = true;
    }
  };
  wake();
  await keepAll({ host: '127.0.0.1', port, password }, { [stage]: folder }, words => { if (/gone|empty|another/.test(words)) console.error(words); }, { signal: stop.signal, away: wake });
}

if (import.meta.main) {
  const [installation = '', stage, extra] = process.argv.slice(2);
  if (!installation || !STAGES.includes(stage as Stage) || extra) throw new Error('Expected one installation and one stage.');
  await beside(installation, stage as Stage).catch(error => { console.error(`What is live on the site isn’t running: ${String((error as Error).message).split('\n')[0]}`); process.exit(1); });
}
