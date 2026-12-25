import { lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readOwn } from './own-files.ts';

/** Wiblet’s own, from the package.json at the top of this repository. The developer package has it written in: tools/site-package. */
export const VERSION: string = (JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { version: string }).version;

/** The first two numbers of a version or of a simple range. Of an address or a path only its file or its tag counts, as anything can be a number in the rest. */
const numbers = (text: unknown): number[] | undefined => typeof text !== 'string' ? undefined : (/[/:#]/.test(text) ? /(?:^|[/#])(?:wiblet-|v)?(\d+)\.(\d+)\.\d+(?:-[\w.]+)?(?:\.tgz)?$/.exec(text.slice(-200)) : /^[\^~=v]*(\d+)\.(\d+)(?:\.|-|$)/.exec(text.trim()))?.slice(1, 3).map(Number);
/**
 * Whether this Wiblet is another one than the project was made with, in one sentence, or nothing. The project says so once, as the
 * version of `wiblet` in its package.json. It stops nothing: what can’t be read is told by itself. docs/site-project.md
 */
export function madeFor(at: string, mine = VERSION): string {
  const dir = resolve(at), file = join(dir, 'package.json'); let said: unknown;
  try { if (lstatSync(file).size > 1_000_000) return ''; const { devDependencies, dependencies } = JSON.parse(readOwn(dir, file).toString('utf8')) as { [of: string]: { wiblet?: unknown } | undefined }; said = devDependencies?.wiblet ?? dependencies?.wiblet; } catch { return ''; }
  const theirs = numbers(said), own = numbers(mine);
  if (!theirs || !own || theirs.join() === own.join()) return '';
  const older = own[0]! < theirs[0]! || own[0] === theirs[0] && own[1]! < theirs[1]!, was = `This project was made with Wiblet ${theirs.join('.')}, and this is ${own.join('.')}, which is ${older ? 'older' : 'newer'}.`;
  return older ? `${was} If something in it isn’t known here, bring Wiblet up to date first.` : `${was} To work on it with the same one, bring "wiblet" in its package.json to ${mine} and run npm install there.`;
}
