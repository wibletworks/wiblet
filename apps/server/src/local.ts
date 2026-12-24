import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addColleague } from './colleague.ts';
import { setUp, type DatabaseSettings } from './database.ts';
import { addFixture, allowCreating, DRAFT, makeOwner, offerChoices, SITE } from './fixture.ts';
import { serve } from './serve.ts';

export interface State { project: string; secret: string; database: DatabaseSettings }

const secret = () => randomBytes(24).toString('base64url');
/** For this account only. `wx` never replaces a file that is there. */
const keep = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
export const freePort = () => new Promise<number>((ok, no) => {
  const s = createServer().once('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); });
});

/** Each copy's containers and volume have a name of their own. */
export const projectName = () => `wiblet-local-${randomBytes(4).toString('hex')}`;

/** Everything private to one local copy lives in `dir`, which Git ignores. Its database belongs to it. */
export async function localState(dir: string): Promise<State> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'state.json');
  if (!existsSync(file)) keep(file, {
    project: projectName(), secret: secret(),
    database: { port: await freePort(), database: 'postgres', adminPassword: secret(), identityPassword: secret(), draftsPassword: secret() },
  } satisfies State);
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function compose(state: Pick<State, 'project' | 'database'>, ...args: string[]): string {
  return execFileSync('docker', ['compose', '-p', state.project, '-f', fileURLToPath(new URL('../compose.yaml', import.meta.url)), ...args], {
    encoding: 'utf8', timeout: 90_000, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WIBLET_DB_PORT: String(state.database.port), WIBLET_DB_PASSWORD: state.database.adminPassword },
  });
}
export const startDatabase = (state: Pick<State, 'project' | 'database'>) => compose(state, 'up', '-d', '--wait', '--wait-timeout', '60');

function login(dir: string, name: string, email: string): { email: string; password: string } {
  const file = join(dir, name);
  if (!existsSync(file)) keep(file, { email, password: secret() });
  return JSON.parse(readFileSync(file, 'utf8'));
}
export const fixtureLogin = (dir: string) => login(dir, 'fixture-login.json', 'jo@example.test');
export const COLLEAGUE = 'colleague-login.json';
export const colleagueLogin = (dir: string) => login(dir, COLLEAGUE, 'kit@example.test');

async function main(command: string | undefined) {
  if (command !== 'start' && command !== 'fixture' && command !== 'allow-create' && command !== 'add-choices' && command !== 'make-owner' && command !== 'add-colleague') throw new Error('use start, fixture, allow-create, add-choices, make-owner or add-colleague');
  // The browser check keeps its own copy beside this one.
  const dir = fileURLToPath(new URL(`../../../.wiblet-local/${process.env.WIBLET_LOCAL_COPY ? 'journey/' : ''}`, import.meta.url));
  const state = await localState(dir);
  startDatabase(state);
  await setUp(state.database, state.secret);
  if (command === 'fixture') {
    await addFixture(state.database, state.secret, fixtureLogin(dir));
    console.log(`Synthetic person and empty exhibition ready. Sign-in details: ${join(dir, 'fixture-login.json')}`);
    return;
  }
  if (command === 'allow-create') {
    await allowCreating(state.database, fixtureLogin(dir).email);
    console.log('The synthetic person can create exhibitions.');
    return;
  }
  if (command === 'add-choices') {
    await offerChoices(state.database, fixtureLogin(dir).email);
    console.log('The synthetic person can choose the example pictures and artists.');
    return;
  }
  if (command === 'make-owner') {
    await makeOwner(state.database, fixtureLogin(dir).email);
    console.log('The synthetic person owns the site.');
    return;
  }
  if (command === 'add-colleague') {
    const n = await addColleague(state.database, state.secret, SITE, colleagueLogin(dir));
    console.log(`A second synthetic person can open and edit ${n === 1 ? 'the one exhibition' : `all ${n} exhibitions`} there ${n === 1 ? 'is' : 'are'} now. Sign-in details: ${join(dir, COLLEAGUE)}`);
    return;
  }
  const running = await serve({ port: Number(process.env.PORT ?? 4320), secret: state.secret, database: state.database, site: SITE, draft: DRAFT });
  console.log(`Local Workbench: ${running.origin}/workbench/\n${running.workbench ? '' : 'This checkout has no connected Workbench entry yet, so only the API answers.\n'}Stop with Ctrl+C. Drafts are kept.`);
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {
    if (stopping) return; stopping = true;
    void running.stop().then(() => compose(state, 'stop', 'db')).then(() => process.exit(0), () => {
      console.error('The database may still be running.'); process.exit(1);
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv[2]).catch(error => {
  // Compose and database errors can repeat their input. Give the first line only.
  console.error(String(error?.message ?? error).split('\n')[0]);
  process.exitCode = 1;
});
