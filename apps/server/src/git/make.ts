import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { accessSync, constants, cpSync, existsSync, lstatSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Message } from '../room/frame.ts';
import { asId, settle } from '../site-id.ts';
import { run as answerAs, type Asked } from './wire.ts';

// The one program that writes on the person’s own computer: a new folder in `projects/`, from the empty site project that comes with Wiblet. It has no network,
// no secret and no database, and never touches a folder that is there. docs/architecture/22a-first-launch.md

export type MakeSaid = { can: boolean } | { folder: string; id: string } | { problem: 'taken' | 'name' | 'cannot-write' | 'failed' | 'busy'; folder?: string };
export interface Places { /** What is copied. */ from: string; projects: string }
const HERE = fileURLToPath(new URL('../../../../', import.meta.url));
export const usual = (): Places => ({ from: process.env.WIBLET_STARTER ?? join(HERE, 'starter/blank'), projects: process.env.WIBLET_PROJECTS ?? join(HERE, 'projects') });
/** What a site called this gets as its folder. */
export const folderFor = (name: string) => asId(name) || 'site';

/** Git with none of this computer’s settings. What it commits has Wiblet’s name on it, because someone’s own would go out with their first push. */
const git = (at: string, ...args: string[]) => spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', '-c', 'core.fsmonitor=false', '-c', 'user.name=Wiblet', '-c', 'user.email=wiblet@localhost', ...args],
  { cwd: at, stdio: 'ignore', timeout: 20_000, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: join(at, '..'), LC_ALL: 'C' } }).status === 0;

export function make(name: unknown, { from, projects }: Places): MakeSaid {
  if (typeof name !== 'string' || !name.trim() || name.length > 100 || /[\p{C}]/u.test(name)) return { problem: 'name' };
  const folder = folderFor(name), to = join(projects, folder), half = join(projects, `.new-${randomBytes(6).toString('hex')}`);
  if (lstatSync(to, { throwIfNoEntry: false })) return { problem: 'taken', folder };
  try {
    // Whole or not at all: it is made beside its place first.
    cpSync(from, half, { recursive: true, filter: file => !['node_modules', '.git', 'dist'].includes(basename(file)) });
    const settled = settle(half, { name: name.trim() }); if (!settled) return { problem: 'failed' };
    if (!git(half, 'init', '--quiet', '--initial-branch=main', '--template=') || !git(half, 'add', '--all') || !git(half, 'commit', '--quiet', '--message', 'Start from Wiblet’s empty site')) return { problem: 'failed' };
    if (lstatSync(to, { throwIfNoEntry: false })) return { problem: 'taken', folder };
    renameSync(half, to);
    return { folder, id: settled.id };
  } catch (error) { return { problem: ['EACCES', 'EPERM', 'EROFS'].includes((error as { code?: string }).code ?? '') ? 'cannot-write' : 'failed' }; }
  finally { rmSync(half, { recursive: true, force: true }); }
}
const canMake = ({ from, projects }: Places) => { try { accessSync(projects, constants.R_OK); return existsSync(join(from, 'wiblet.json')); } catch { return false; } };

/** In a container this program starts as root, with nothing that root can do but to become someone else. So each folder is made by whoever `projects/` belongs to, and is theirs. */
export async function answerMake({ said }: Asked, places = usual()): Promise<Message> {
  const { what, name } = Object(said) as { what?: unknown; name?: unknown }, answer = (value: MakeSaid): Message => ({ said: value, bytes: [] });
  if (what === 'can') return answer({ can: canMake(places) });
  if (what !== 'new') return answer({ problem: 'failed' });
  if (process.getuid?.() !== 0) return answer(make(name, places));
  let owner; try { owner = statSync(places.projects); } catch { return answer({ problem: 'cannot-write' }); }
  if (owner.uid === 0) return answer(make(name, places));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(import.meta.url), '--as-owner', JSON.stringify({ name, places })], { uid: owner.uid, gid: owner.gid, stdio: ['ignore', 'pipe', 'ignore'], cwd: '/', env: { PATH: process.env.PATH ?? '/usr/bin:/bin' }, timeout: 60_000, killSignal: 'SIGKILL' });
  let out = ''; child.stdout.on('data', d => { out += d; });
  await new Promise<void>(ok => { child.once('error', () => ok()).once('close', () => ok()); });
  try { return answer(JSON.parse(out) as MakeSaid); } catch { return answer({ problem: 'cannot-write' }); }
}
if (import.meta.main) {
  if (process.argv[2] === '--as-owner') { const { name, places } = JSON.parse(process.argv[3]!) as { name: unknown; places: Places }; process.stdout.write(JSON.stringify(make(name, places))); }
  else if (process.argv[2] === 'new') { const said = make(process.argv.slice(3).join(' '), usual()); console.log('folder' in said && 'id' in said ? `projects/${said.folder} is ready. Go back to the browser.` : 'problem' in said && said.problem === 'taken' ? `projects/${said.folder} is there already. Choose another name.` : 'It couldn’t be made here. Check who the projects folder belongs to.'); if ('problem' in said) process.exitCode = 1; }
  else await answerAs(asked => answerMake(asked), { most: 10_000, atOnce: 1 });
}
