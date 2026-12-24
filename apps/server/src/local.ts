import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setUp, type DatabaseSettings } from './database.ts';
import { addFixture, allowCreating, DRAFT, makeOwner, offerChoices, SITE } from './fixture.ts';
import { localPublishing } from './releases/local.ts';
import { serve } from './serve.ts';

interface State { project: string; secret: string; database: DatabaseSettings }

const secret = () => randomBytes(24).toString('base64url');
/** For this account only. `wx` never replaces a file that is there. */
const keep = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
const freePort = () => new Promise<number>((ok, no) => {
  const s = createServer().once('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); });
});

/** Everything private to one local copy lives in `dir`, which Git ignores. Its database belongs to it. */
export async function localState(dir: string): Promise<State> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'state.json');
  if (!existsSync(file)) keep(file, {
    project: `wiblet-local-${randomBytes(4).toString('hex')}`, secret: secret(),
    database: { port: await freePort(), database: 'postgres', adminPassword: secret(), identityPassword: secret(), draftsPassword: secret() },
  } satisfies State);
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Where this copy keeps its private files. The browser checks keep their own beside yours, by name. */
export function localCopy(): string {
  const name = process.env.WIBLET_LOCAL_COPY;
  if (name && !/^[a-z0-9-]{1,40}$/.test(name)) throw new Error('WIBLET_LOCAL_COPY must be a plain name');
  return fileURLToPath(new URL(`../../../.wiblet-local/${name ? `${name === '1' ? 'journey' : name}/` : ''}`, import.meta.url));
}

export function compose(state: State, ...args: string[]): string {
  return execFileSync('docker', ['compose', '-p', state.project, '-f', fileURLToPath(new URL('../compose.yaml', import.meta.url)), ...args], {
    encoding: 'utf8', timeout: 90_000, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WIBLET_DB_PORT: String(state.database.port), WIBLET_DB_PASSWORD: state.database.adminPassword },
  });
}
export const startDatabase = (state: State) => compose(state, 'up', '-d', '--wait', '--wait-timeout', '60');

export function fixtureLogin(dir: string): { email: string; password: string } {
  const file = join(dir, 'fixture-login.json');
  if (!existsSync(file)) keep(file, { email: 'jo@example.test', password: secret() });
  return JSON.parse(readFileSync(file, 'utf8'));
}

async function main(command: string | undefined) {
  if (command !== 'start' && command !== 'fixture' && command !== 'allow-create' && command !== 'add-choices' && command !== 'make-owner') throw new Error('use start, fixture, allow-create, add-choices or make-owner');
  const dir = localCopy();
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
  const running = await serve({ port: Number(process.env.PORT ?? 4320), secret: state.secret, database: state.database, site: SITE, draft: DRAFT, publishing: await localPublishing(dir, state.database) });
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
