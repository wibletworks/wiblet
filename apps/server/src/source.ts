import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Stop } from '../../../internal/bridge/private.ts';

/** Where Wiblet itself is kept. */
export const UPSTREAM = 'https://github.com/wibletworks/wiblet';
/**
 * Where whoever uses this Wiblet can get its source, which section 13 of the licence has the host of a changed one offer.
 * `given`: whoever runs it said so. `version`: this repository at the commit that runs. `unknown`: this repository, and nothing says that it is the same.
 */
export type Source = { is: 'given' | 'unknown'; address: string; version?: undefined } | { is: 'version'; address: string; version: string };

/** `given` is the setting as it was typed. It becomes a link in everyone’s admin, so only a plain web address will do. It isn’t repeated in the refusal, because it can have a password in it. */
export function sourceOf(given: string | undefined, commit: () => string | null): Source {
  if (given) {
    // The parser takes out line breaks and tabs and puts slashes in, so look at what was typed first.
    const url = given.length <= 2000 && /^https?:\/\/[^\s\p{C}]+$/iu.test(given) && URL.canParse(given) ? new URL(given) : null;
    if (!url || url.username || url.password) throw new Stop('WIBLET_SOURCE has to be the web address of your source code, like https://code.example.com/our-wiblet, without a name or password in it. Wiblet wasn’t started.');
    return { is: 'given', address: url.href };
  }
  const known = commit();
  return known ? { is: 'version', address: `${UPSTREAM}/tree/${known}`, version: known.slice(0, 7) } : { is: 'unknown', address: UPSTREAM };
}

const OURS = /^(?:https:\/\/(?:[^/@]*@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])wibletworks\/wiblet(?:\.git)?\/?$/i;
/** The commit in this folder, if nothing in it was changed and it is on this repository’s main branch, going by the last fetch. Otherwise null, also without Git: a guess would send people to other code than what runs. */
export function commitAt(folder: string): string | null {
  // A hook or another tool can point Git elsewhere with these.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (...args: string[]) => execFileSync('git', ['--no-optional-locks', '--no-replace-objects', '-C', folder, ...args], { encoding: 'utf8', timeout: 5000, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'], env }).trim();
  try {
    if (realpathSync(git('rev-parse', '--show-toplevel')) !== realpathSync(folder)) return null;
    // Git’s settings can leave a change out of its status: a file it was told not to look at, which has a small letter or an S here, and a new one that only this checkout ignores.
    if (git('status', '--porcelain', '--untracked-files=no') || git('ls-files', '--others', '--exclude-per-directory=.gitignore') || /^[a-zS]/m.test(git('ls-files', '-v'))) return null;
    const commit = git('rev-parse', 'HEAD');
    if (!/^[0-9a-f]{40,64}$/.test(commit)) return null;
    // A push moves `refs/remotes/` on as a fetch does, so what goes to a fork would look as if it were here.
    const ours = git('remote').split('\n').filter(name => name && [git('remote', 'get-url', '--all', name), git('remote', 'get-url', '--push', '--all', name)].join('\n').split('\n').every(url => OURS.test(url)));
    return ours.some(name => { try { git('merge-base', '--is-ancestor', commit, `refs/remotes/${name}/main`); return true; } catch { return false; } }) ? commit : null;
  } catch { return null; }
}
/** Asked once, as Wiblet starts, because that is the code that then runs. */
export const sourceHere = () => sourceOf(process.env.WIBLET_SOURCE, () => commitAt(fileURLToPath(new URL('../../../', import.meta.url))));
