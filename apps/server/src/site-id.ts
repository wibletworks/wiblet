import { randomBytes } from 'node:crypto';
import { lstatSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Stop } from '../../../internal/bridge/private.ts';
import { readOwn } from './own-files.ts';
import { isWords } from './shapes.ts';

// The ID and the name of a project that came from starter/blank, which has neither. docs/site-project.md

/** What starter/blank is called until someone names it. */
export const UNNAMED = 'My site';
/** IDs that say nothing of the site: what a starter is called, and what people call a copy of one. */
const PLAIN = /^(?:(?:my|new|wiblet|web|empty|blank)-)*(?:site|website|blank|empty|starter|template|project|wiblet)?$/;
export const VALID = /^[a-z][a-z0-9-]{0,62}$/;
/** These words as an ID, or nothing if no letter from a to z is left of them. */
export const asId = (words: string): string => words.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 50).replace(/-+$/, '');
/** An ID for a project that has none: from its name, or else from what its folder is called. With nothing to go by it is `site-` and some characters by chance. */
export const idFor = (at: string, name?: unknown, folder = basename(resolve(at))): string => [typeof name === 'string' ? name : '', folder].map(asId).find(id => !PLAIN.test(id)) ?? `site-${randomBytes(3).toString('hex')}`;

type Manifest = { id?: unknown; name?: unknown };
/** A file of the project itself, and never what a link leads to. One with a second name somewhere else would be changed there too. */
const read = (dir: string, file: string): { text: string; is: Manifest } | undefined => { try { if (lstatSync(file).nlink > 1) return undefined; const text = readOwn(dir, file).toString('utf8'), is: unknown = JSON.parse(text.replace(/^\ufeff/, '')); return typeof is === 'object' && is && !Array.isArray(is) ? { text, is } : undefined; } catch { return undefined; } };
/** Sets one key at the top of a JSON file, and leaves every other character as it is. `was` is what it has now, however that is written. */
function put(text: string, key: string, was: unknown, value: string): string {
  if (was === value) return text;
  const written = JSON.stringify(value), has = was === undefined ? undefined : [...text.matchAll(new RegExp(`("${key}"\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*")`, 'g'))].find(m => { try { return JSON.parse(m[2]!) === was; } catch { return false; } });
  const next = has ? text.slice(0, has.index) + has[1] + written + text.slice(has.index + has[0].length) : text.replace('{', () => `{\n  "${key}": ${written},`);
  if ((JSON.parse(next.replace(/^\ufeff/, '')) as { [key: string]: unknown })[key] !== value) throw new Stop(`The project’s "${key}" couldn’t be written. Set it to ${written} yourself, at the top of the file. Nothing was changed.`);
  return next;
}

export interface Settled { id: string; name: string }
/**
 * Gives a project without an ID one, and a name if it still has none of its own, and writes both down. Changes nothing in one that
 * has an ID, which is for good once the site is imported, and nothing in one that it can’t read: `check` says what is wrong there.
 * `name` is what someone called it, and `folder` is the name its folder will get, if it has another for now.
 */
export function settle(at: string, { name, folder }: { name?: string; folder?: string } = {}): Settled | undefined {
  const dir = resolve(at), file = join(dir, 'wiblet.json'), here = read(dir, file);
  if (!here || here.is.id !== undefined && here.is.id !== '' || here.is.name !== undefined && here.is.name !== '' && !isWords(here.is.name)) return undefined;
  const said = name?.trim() || (here.is.name === undefined || here.is.name === UNNAMED ? '' : here.is.name as string), id = idFor(at, said, folder);
  const called = said || (/^site-[0-9a-f]{6}$/.test(id) ? UNNAMED : id[0]!.toUpperCase() + id.slice(1).replaceAll('-', ' '));
  // Only what a tool calls the folder, so it can go without. Both are ready before either is written.
  const tools = join(dir, 'package.json'), its = read(dir, tools), next = put(put(here.text, 'name', here.is.name, called), 'id', here.is.id, id), theirs = its?.is.name === 'my-site' ? put(its.text, 'name', 'my-site', id) : undefined;
  try { writeFileSync(file, next); }
  catch (error) { throw new Stop(`The site’s ID can’t be written here (${String((error as Error).message).split(',')[0]}). Write "id": ${JSON.stringify(id)} into wiblet.json yourself.`); }
  if (theirs !== undefined) try { writeFileSync(tools, theirs); } catch { /* The site doesn’t need it. */ }
  return { id, name: called };
}
