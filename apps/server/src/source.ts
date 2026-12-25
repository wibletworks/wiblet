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
/** The commit in this folder, if nothing in it was changed and this repository has it, going by the last fetch. Otherwise null, also without Git: a guess would send people to other code than what runs. */
export function commitAt(folder: string): string | null {
  // A hook or another tool can point Git elsewhere with these.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (...args: string[]) => execFileSync('git', ['--no-optional-locks', '-C', folder, ...args], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], env }).trim();
  try {
    if (realpathSync(git('rev-parse', '--show-toplevel')) !== realpathSync(folder) || git('status', '--porcelain')) return null;
    const commit = git('rev-parse', 'HEAD'), having = git('for-each-ref', '--contains', commit, '--format=%(refname)', 'refs/remotes/').split('\n');
    const ours = git('config', '--get-regexp', '^remote\\..*\\.url$').split('\n').map(line => /^remote\.(.*)\.url (.*)$/.exec(line)).filter(m => m && OURS.test(m[2]!)).map(m => `refs/remotes/${m![1]}/`);
    return /^[0-9a-f]{40,64}$/.test(commit) && having.some(ref => ours.some(remote => ref.startsWith(remote))) ? commit : null;
  } catch { return null; }
}
/** Asked once, as Wiblet starts, because that is the code that then runs. */
export const sourceHere = () => sourceOf(process.env.WIBLET_SOURCE, () => commitAt(fileURLToPath(new URL('../../../', import.meta.url))));
