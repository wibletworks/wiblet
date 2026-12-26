import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { LIMITS } from '../git/fetch.ts';
import { isName } from '../git/objects.ts';

// What was fetched, as files in a private folder of the admin’s. It is checked, shown and brought in from this one copy, so nothing can change in between.

/** Writes them all, or nothing. Each name is looked at again, because the program they come from talks to strangers. */
export function layOut(dir: string, names: unknown, bytes: Buffer[]): string {
  if (!Array.isArray(names) || names.length !== bytes.length || names.length > LIMITS.files || bytes.reduce((sum, b) => sum + b.length, 0) > LIMITS.bytes || !names.every(n => typeof n === 'string' && isName(n))) throw new Error('what was fetched can’t be used');
  // Digits alone, so that no ID is suggested from this folder’s name, which says nothing of the site.
  const at = join(dir, [...randomBytes(24)].map(b => b % 10).join('')); mkdirSync(dir, { recursive: true, mode: 0o700 }); mkdirSync(at, { mode: 0o700 });
  try { (names as string[]).forEach((name, n) => { const file = join(at, name); mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); writeFileSync(file, bytes[n]!, { flag: 'wx', mode: 0o600 }); }); return at; }
  catch (error) { rmSync(at, { recursive: true, force: true }); throw error; }
}
/** Copies that a program left behind when it was ended. A command and the server share the folder, so a new one may still be in use. */
export function sweep(dir: string): void {
  let there: string[] = []; try { there = readdirSync(dir); } catch { return; }
  for (const name of there) if (/^[0-9a-f]{24}$/.test(name)) try { if (Date.now() - statSync(join(dir, name)).mtimeMs > 3_600_000) rmSync(join(dir, name), { recursive: true, force: true }); } catch { /* Another did it. */ }
}
/** Its path in the site, and not where the copy lies. */
export const inSite = (at: string, file: string): string => { const path = relative(at, file); return path && !path.startsWith('..') ? path : file; };
