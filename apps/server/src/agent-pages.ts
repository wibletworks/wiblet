import type { Body } from '../../admin/src/contracts.ts';
import type { HeldEntries } from '../../admin/src/entry-pages.ts';
import { ask as askRoom, NoAnswer, Stopped } from './room/ask.ts';

// For an agent: which pages the site’s own code makes. It finds the others with its drafts, and no draft stands for one of these.
// No agent can ask for it yet: it is in no list of tools and has no address. An owner has to approve it for each key first, and that is being built.

/** What `listed` gives. `theirs` is a page that people edit, or an entry’s of a collection made in the admin. */
type Given = { path: string; label: string; theirs: boolean }[];
type Result = { status: 'ok'; pages: { path: string; name: string }[]; more: boolean; after?: string } | { status: 'invalid' | 'denied' | 'fields-only' | 'busy' | 'stopped'; next: string };
/**
 * All that a list is made of, as one agent may read it at one moment. `kinds` has each collection that isn’t put away, by its ID: `main` is the project’s own, a `part` is one of the
 * site’s pages, menus, details and design, `name` is the field with its name, and `entries` are the drafts. `template` is the code of the design that the drafts use, and `parts` are
 * the whole of that design’s own `parts`, as the import stored them.
 */
export interface PageBundle {
  kinds: Record<string, { main: boolean; part: boolean; name: string; entries: Record<string, Body> }>;
  template: string;
  parts: { collections?: { id: string }[] } | null;
}
/** What the check of a key calls once it has read that bundle. It reads all of it again before anything goes out. These two types, with `Result`, move to pages-grant.ts, which comes with that check. */
export type PageProducer = (input: PageBundle, sent: { after: string }) => Promise<Result>;

/** How many come at a time. */
export const AT_A_TIME = 100;
/** Seconds. The code runs for an agent, which nobody watches, so it gets less than a person’s own question. */
const LONGEST = 5;
const NONE = 'The pages that the site’s code makes can’t be listed now: ';
const STOPPED = `${NONE}it stopped, took too long or gave something that is no list of pages. Ask once more a little later. If it says this again, tell the person that whoever develops the site should look: \`wiblet check\` may find it, but not when the cause is something that people wrote, such as a title that the code makes an address of.`;
const BUSY = 'A list of these pages is being made just now. Ask again in a few seconds.';

/** One at a time, whichever agents ask: with Docker there are two places for drawing, and people need one to publish. Another hears so at once, because waiting here would keep the other agents waiting too. */
let drawing = false;

/** Whether a browser asks this site for exactly this. So it isn’t another site, and nothing in it is dropped or written another way. */
const isHere = (path: string) => { const at = path.startsWith('/') && URL.parse(path, 'http://here.invalid'); return !!at && at.host === 'here.invalid' && at.pathname === path && !path.startsWith('/-/'); };

/** What the tool would tell a client of itself. Nothing registers it. */
export const PAGES_TOOL = {
  name: 'core_pages_list_v1', takes: { after: { kind: 'text', about: 'For the next 100: the `after` that came with these.', optional: true } },
  description: 'List the pages that the site’s own code makes, such as a front page or a list of every entry, by address, each with the name that the code has for it. It needs a key with this tool that was let in to the whole site. core_entries_find_v1 doesn’t have these, because no draft stands for one, and you can’t change them: a developer does. A menu goes to one by its address, as `href`. An empty list is normal: the code then makes no page beyond those that people edit and each entry’s own, which aren’t here. A menu goes to one of those by its ID, as `entry`, where core_schema_read_v1 has it among the choices for that menu. All this is as the drafts are, as far as you may read them, and can be ahead of what visitors see on any stage. It changes nothing.',
} as const;

/** The pages that the site’s code makes of this, by address, after the address `after`. It reads nothing else. Nothing of the code is in the answer, nor of why it stopped. */
export const codePages: PageProducer = async ({ kinds: all, template, parts }, { after }) => {
  const kinds = Object.entries(all), records = kinds.find(([, k]) => k.main)?.[1].entries ?? {}, kept: PageBundle['kinds'][string]['entries'] = Object.assign({}, ...kinds.filter(([, k]) => k.part).map(([, k]) => k.entries));
  const held: HeldEntries = Object.fromEntries(kinds.filter(([, k]) => !k.main && !k.part).map(([id, { name, entries }]) => [id, { name, entries }]));
  let given: Given;
  if (drawing) return { status: 'busy', next: BUSY };
  drawing = true;
  try { ({ value: given } = await askRoom<Given>('listed', [template], { parts, records, kept, held }, LONGEST)); }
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
  const left = [...own].map(([path, name]) => ({ path, name })).sort((a, b) => a.path < b.path ? -1 : 1).filter(p => p.path > after), pages = left.slice(0, AT_A_TIME), on = left.length > pages.length;
  return { status: 'ok', pages, more: on, ...(on ? { after: pages.at(-1)!.path } : {}) };
};
