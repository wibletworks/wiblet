import type { Body } from '../../admin/src/contracts.ts';
import type { HeldEntries } from '../../admin/src/entry-pages.ts';
import type { SitePage } from '../../admin/src/site.ts';
import { ask as askRoom, NoAnswer, Stopped } from './room/ask.ts';

// For an agent: which pages the site’s own code makes. It finds the others with its drafts, and no draft stands for one of these.

type Records = { [id: string]: Body };
export interface CodePage { path: string; name: string }
export type PagesSaid = { status: 'ok'; pages: CodePage[]; more: boolean; after?: string } | { status: 'stopped' | 'denied' | 'invalid' | 'fields-only'; next: string };
/** One question to the database for this agent, which answers a refusal in the words that every address here has. */
export type AskHere = <T>(ok: boolean, statement: string, values: string[]) => Promise<{ status: 'ok' } & T | { status: 'denied' | 'invalid' | 'fields-only'; next: string }>;

/** How many come at a time. */
export const AT_A_TIME = 100;
/** Seconds. The code runs for an agent, which nobody watches, so it gets less than a person’s own question. */
const LONGEST = 5;
const NONE = 'The pages that the site’s code makes can’t be listed now: ';
const STOPPED = `${NONE}it stopped, or took too long. Ask once more a little later. If it says this again, tell the person that whoever develops the site should run \`wiblet check\`.`;
const NO_PROJECT = `${NONE}this copy of Wiblet has no site that was imported. Tell the person.`;

/**
 * Whether it may, and then only what this agent can read of the drafts. That it may is what `agent_site` says of it: it was let in to every page of the
 * site, or to all of a site whose pages are all the code’s. One let in to less would learn of pages that nobody let it in to.
 */
const READABLE = `WITH here AS MATERIALIZED (SELECT agent_site($1, $2) AS said), kinds AS (
    SELECT c.id, c.name_field, c.owner = 'project' AND p.collection IS NULL AS main, p.collection IS NOT NULL AS part
    FROM collections c LEFT JOIN site_parts p ON p.site = c.site AND p.collection = c.id WHERE c.site = $1 AND NOT is_away($1, c.id)
  )
  SELECT CASE WHEN EXISTS (SELECT FROM here, jsonb_array_elements(here.said -> 'collections') c WHERE c.value ->> 'entries' = 'all' AND (c.value ->> 'part' = 'pages' OR (here.said ->> 'whole')::boolean AND (c.value ->> 'main')::boolean)) THEN jsonb_build_object(
    'installed', to_regprocedure('installation.template(text)') IS NOT NULL,
    'kinds', (SELECT jsonb_object_agg(k.id, jsonb_build_object('main', k.main, 'part', k.part, 'name', k.name_field, 'entries', (
      SELECT coalesce(jsonb_object_agg(e.name, d.body), '{}') FROM entry_collections e CROSS JOIN LATERAL load_draft($1, e.name, $2) d WHERE e.site = $1 AND e.collection = k.id))) FROM kinds k)) END`;
interface Readable { installed: boolean; kinds: { [id: string]: { main: boolean; part: boolean; name: string; entries: Records } } }

let last: Promise<unknown> = Promise.resolve();
/** One at a time, whichever agents ask: with Docker there are two places for drawing, and people need one to publish. */
function alone<T>(run: () => Promise<T>): Promise<T> { const mine = last.then(run); last = mine.catch(() => {}); return mine; }

/** The pages that the code of the drafts’ own design makes, by address. `sent` is what the agent sent, as it came. Nothing of the code is in the answer, nor of why it stopped. */
export async function codePages(ask: AskHere, site: string, agent: string, sent: unknown): Promise<PagesSaid> {
  const { after: mark = '', ...more } = Object(sent) as { [name: string]: unknown }, after = typeof mark === 'string' ? mark : null, plain = typeof sent === 'object' && sent !== null && !Array.isArray(sent);
  const read = await ask<Readable>(plain && !Object.keys(more).length && after !== null && after.length <= 2000, READABLE, [site, agent]);
  if (read.status !== 'ok') return read;
  if (!read.installed) return { status: 'stopped', next: NO_PROJECT };
  const code = await ask<{ template: string; parts: { collections?: { id: string }[] } | null }>(true, "SELECT jsonb_build_object('template', installation.template(v ->> 'digest'), 'parts', installation.imported_schema(v ->> 'digest') -> 'parts') FROM installation.version() v WHERE v ->> 'id' = $1", [site]);
  if (code.status !== 'ok') return { status: 'stopped', next: NO_PROJECT };
  const kinds = Object.entries(read.kinds), records = kinds.find(([, k]) => k.main)?.[1].entries ?? {}, kept: Records = Object.assign({}, ...kinds.filter(([, k]) => k.part).map(([, k]) => k.entries));
  const held: HeldEntries = Object.fromEntries(kinds.filter(([, k]) => !k.main && !k.part).map(([id, { name, entries }]) => [id, { name, entries }]));
  let given: SitePage[];
  try { ({ value: given } = await alone(() => askRoom<SitePage[]>('listed', [code.template], { parts: code.parts, records, kept, held }, LONGEST))); }
  catch (error) { if (error instanceof Stopped || error instanceof NoAnswer) return { status: 'stopped', next: STOPPED }; throw error; }
  // Whatever the code gave, an address is one, and what isn’t is left out.
  if (!Array.isArray(given)) return { status: 'stopped', next: STOPPED };
  const list = given.filter(p => typeof p?.path === 'string' && /^\/[^\s\p{C}]*$/u.test(p.path) && p.path.length <= 1000), taken = new Set(list.filter(p => p.entry !== undefined).map(p => p.path));
  const own = new Map(list.filter(p => !taken.has(p.path) && !p.path.split('/').some(part => Object.hasOwn(records, part))).map(p => [p.path, typeof p.label === 'string' ? p.label.slice(0, 200) : '']));
  const left = [...own].map(([path, name]): CodePage => ({ path, name })).sort((a, b) => a.path < b.path ? -1 : 1).filter(p => p.path > after!), pages = left.slice(0, AT_A_TIME), on = left.length > pages.length;
  return { status: 'ok', pages, more: on, ...(on ? { after: pages.at(-1)!.path } : {}) };
}
