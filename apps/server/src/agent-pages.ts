import type { Body } from '../../admin/src/contracts.ts';
import type { HeldEntries } from '../../admin/src/entry-pages.ts';
import { ask as askRoom, NoAnswer, Stopped } from './room/ask.ts';

// For an agent: which pages the site’s own code makes. It finds the others with its drafts, and no draft stands for one of these.
// No agent can ask for it yet: it is in no list of tools and has no address. An owner has to approve it for each key first, and that is being built.

/** What `listed` gives. `theirs` is a page that people edit, or an entry’s of a collection made in the admin. */
type Given = { path: string; label: string; theirs: boolean }[];
type Records = { [id: string]: Body };
/** One question to the database for the agent that was proved. A refusal comes in the words that every address here has. */
type Ask = <T>(ok: boolean, statement: string, values: string[]) => Promise<({ status: 'ok' } & T) | { status: 'invalid' | 'denied' | 'fields-only'; next: string }>;
type Result = { status: 'ok'; pages: { path: string; name: string }[]; more: boolean; after?: string } | { status: 'invalid' | 'denied' | 'fields-only' | 'busy' | 'stopped'; next: string };
/** What the check of a key takes. It asks whether this key has the tool before this runs. When this is done it asks that again, and repeats the first question, so that nothing goes out that the agent may no longer read. */
export type PageProducer = (ask: Ask, site: string, agent: string, sent: unknown) => Promise<Result>;

/** How many come at a time. */
export const AT_A_TIME = 100;
/** Seconds. The code runs for an agent, which nobody watches, so it gets less than a person’s own question. */
const LONGEST = 5;
const NONE = 'The pages that the site’s code makes can’t be listed now: ';
const STOPPED = `${NONE}it stopped, took too long or gave something that is no list of pages. Ask once more a little later. If it says this again, tell the person that whoever develops the site should look: \`wiblet check\` may find it, but not when the cause is something that people wrote, such as a title that the code makes an address of.`;
const NO_PROJECT = `${NONE}this copy of Wiblet has no site that was imported. Tell the person.`;
const BUSY = 'A list of these pages is being made just now. Ask again in a few seconds.';

/** What the list is made of is the whole site as this agent reads it. That gives nobody the tool. It only keeps it from one let in to less, which would get a list with pages missing and no word of it. */
const WHOLE = "(agent_site($1, $2) ->> 'whole')::boolean";
/** Every draft that this agent can read, each through `load_draft`. It is the first question and the only one about what people wrote, and gives the same for as long as the agent may read the same. */
const READABLE = `WITH kinds AS (
    SELECT c.id, c.name_field, c.owner = 'project' AND p.collection IS NULL AS main, p.collection IS NOT NULL AS part
    FROM collections c LEFT JOIN site_parts p ON p.site = c.site AND p.collection = c.id WHERE c.site = $1 AND NOT is_away($1, c.id)
  )
  SELECT CASE WHEN ${WHOLE} THEN jsonb_build_object(
    'installed', to_regprocedure('installation.template(text)') IS NOT NULL,
    'kinds', (SELECT jsonb_object_agg(k.id, jsonb_build_object('main', k.main, 'part', k.part, 'name', k.name_field, 'entries', (
      SELECT coalesce(jsonb_object_agg(e.name, d.body), '{}') FROM entry_collections e CROSS JOIN LATERAL load_draft($1, e.name, $2) d WHERE e.site = $1 AND e.collection = k.id))) FROM kinds k)) END`;
interface Readable { installed: boolean; kinds: { [id: string]: { main: boolean; part: boolean; name: string; entries: Records } } }

/** One at a time, whichever agents ask: with Docker there are two places for drawing, and people need one to publish. Another hears so at once, because waiting here would keep the other agents waiting too. */
let drawing = false;

/** Whether a browser asks this site for exactly this. So it isn’t another site, and nothing in it is dropped or written another way. */
const isHere = (path: string) => { const at = path.startsWith('/') && URL.parse(path, 'http://here.invalid'); return !!at && at.host === 'here.invalid' && at.pathname === path && !path.startsWith('/-/'); };

/** What the tool would tell a client of itself. Nothing registers it. */
export const PAGES_TOOL = {
  name: 'core_pages_list_v1', takes: { after: { kind: 'text', about: 'For the next 100: the `after` that came with these.', optional: true } },
  description: 'List the pages that the site’s own code makes, such as a front page or a list of every entry, by address, each with the name that the code has for it. It needs a key with this tool that was let in to the whole site. core_entries_find_v1 doesn’t have these, because no draft stands for one, and you can’t change them: a developer does. A menu goes to one by its address, as `href`. An empty list is normal: the code then makes no page beyond those that people edit and each entry’s own, which aren’t here. A menu goes to one of those by its ID, as `entry`, where core_schema_read_v1 has it among the choices for that menu. All this is as the drafts are, as far as you may read them, and can be ahead of what visitors see on any stage. It changes nothing.',
} as const;

/** The pages that the code of the drafts’ own design makes, by address. `sent` is what the agent sent, as it came. Nothing of the code is in the answer, nor of why it stopped. */
export const codePages: PageProducer = async (ask, site, agent, sent) => {
  const { after: mark = '', ...more } = Object(sent) as { [name: string]: unknown }, after = typeof mark === 'string' ? mark : null, plain = typeof sent === 'object' && sent !== null && !Array.isArray(sent);
  const read = await ask<Readable>(plain && !Object.keys(more).length && after !== null && after.length <= 2000, READABLE, [site, agent]);
  if (read.status !== 'ok') return read;
  if (!read.installed) return { status: 'stopped', next: NO_PROJECT };
  // The design that the drafts use. It holds nothing that people wrote.
  const code = await ask<{ template: string; parts: { collections?: { id: string }[] } | null }>(true, "SELECT jsonb_build_object('template', installation.template(v ->> 'digest'), 'parts', installation.imported_schema(v ->> 'digest') -> 'parts') FROM installation.version() v WHERE v ->> 'id' = $1", [site]);
  if (code.status !== 'ok') return { status: 'stopped', next: NO_PROJECT };
  const kinds = Object.entries(read.kinds), records = kinds.find(([, k]) => k.main)?.[1].entries ?? {}, kept: Records = Object.assign({}, ...kinds.filter(([, k]) => k.part).map(([, k]) => k.entries));
  const held: HeldEntries = Object.fromEntries(kinds.filter(([, k]) => !k.main && !k.part).map(([id, { name, entries }]) => [id, { name, entries }]));
  let given: Given;
  if (drawing) return { status: 'busy', next: BUSY };
  drawing = true;
  try { ({ value: given } = await askRoom<Given>('listed', [code.template], { parts: code.parts, records, kept, held }, LONGEST)); }
  catch (error) { if (error instanceof Stopped || error instanceof NoAnswer) return { status: 'stopped', next: STOPPED }; throw error; }
  finally { drawing = false; }
  // Whatever came back, an address is one. Something else among them means that this isn’t the site’s list, and part of it would pass for all.
  if (!Array.isArray(given) || !given.every(p => typeof p?.path === 'string' && isHere(p.path))) return { status: 'stopped', next: STOPPED };
  // An entry’s own page is the first with its ID, as for a menu that goes to it (`addressIn`). Any other with it is the code’s.
  const own = new Map<string, string>(), theirs = new Set(given.filter(p => p.theirs).map(p => p.path)), met = new Set<string>();
  for (const { path, label } of given) {
    const of = path.split('/').filter(part => Object.hasOwn(records, part) && !met.has(part));
    for (const id of of) met.add(id);
    if (!of.length && !theirs.has(path)) own.set(path, typeof label === 'string' ? label : '');
  }
  const left = [...own].map(([path, name]) => ({ path, name })).sort((a, b) => a.path < b.path ? -1 : 1).filter(p => p.path > after!), pages = left.slice(0, AT_A_TIME), on = left.length > pages.length;
  return { status: 'ok', pages, more: on, ...(on ? { after: pages.at(-1)!.path } : {}) };
};
