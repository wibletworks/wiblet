import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSettings } from './database.ts';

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
