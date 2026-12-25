import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Stop } from '../../../internal/bridge/private.ts';

// The ID and the name of a project that came from starter/blank, which has neither. docs/site-project.md

/** What starter/blank is called until someone names it. */
export const UNNAMED = 'My site';
/** IDs that say nothing of the site: what a starter is called, and what people call a copy of one. */
const PLAIN = /^(?:(?:my|new|wiblet|web|empty|blank)-)*(?:site|website|blank|empty|starter|template|project|wiblet)?$/;
export const VALID = /^[a-z][a-z0-9-]{0,62}$/;
/** These words as an ID, or nothing if no letter from a to z is left of them. */
export const asId = (words: string): string => words.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 50).replace(/-+$/, '');
/** An ID for a project that has none: from its name, or else from its folder. With nothing to go by it is `site-` and some characters by chance. */
export const idFor = (at: string, name?: unknown): string => [typeof name === 'string' ? name : '', basename(resolve(at))].map(asId).find(id => !PLAIN.test(id)) ?? `site-${randomBytes(3).toString('hex')}`;

type Manifest = { id?: unknown; name?: unknown } | null;
const read = (file: string): { text: string; is: Manifest } | undefined => { try { const text = readFileSync(file, 'utf8'); return { text, is: JSON.parse(text.replace(/^\ufeff/, '')) as Manifest }; } catch { return undefined; } };
/** Sets one key at the top of a JSON file, and leaves every other character as it is. `was` is what it has now. */
function put(text: string, key: string, was: unknown, value: string): string {
  const has = new RegExp(`("${key}"\\s*:\\s*)${JSON.stringify(was)?.replace(/[^\w\s]/g, '\\$&')}`), written = JSON.stringify(value);
  const next = was !== undefined && has.test(text) ? text.replace(has, (_, before: string) => before + written) : text.replace('{', () => `{\n  "${key}": ${written},`);
  if ((JSON.parse(next.replace(/^\ufeff/, '')) as { [key: string]: unknown })[key] !== value) throw new Stop(`The project’s "${key}" couldn’t be written. Set it to ${written} yourself, at the top of wiblet.json. Nothing was changed.`);
  return next;
}

export interface Settled { id: string; name: string }
/**
 * Gives a project without an ID one, and a name if it still has none of its own, and writes both down. Changes nothing in one that
 * has an ID, which is for good once the site is imported, and nothing in one that it can’t read: `check` says what is wrong there.
 * `name` is what someone called it.
 */
export function settle(at: string, { name }: { name?: string } = {}): Settled | undefined {
  const file = join(at, 'wiblet.json'), here = read(file);
  if (!here || Object(here.is) !== here.is || Array.isArray(here.is) || here.is!.id !== undefined && here.is!.id !== '') return undefined;
  const said = name?.trim() || (here.is!.name === UNNAMED || here.is!.name === undefined ? '' : String(here.is!.name)), id = idFor(at, said);
  const called = said || (/^site-[0-9a-f]{6}$/.test(id) ? UNNAMED : id[0]!.toUpperCase() + id.slice(1).replaceAll('-', ' '));
  writeFileSync(file, put(put(here.text, 'name', here.is!.name, called), 'id', here.is!.id, id));
  // Only what a tool calls the folder, so it can go without.
  const tools = join(at, 'package.json'), its = existsSync(tools) ? read(tools) : undefined;
  if (its && (its.is as { name?: unknown } | null)?.name === 'my-site') writeFileSync(tools, put(its.text, 'name', 'my-site', id));
  return { id, name: called };
}
