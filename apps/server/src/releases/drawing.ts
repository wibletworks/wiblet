import type { Body, Json, PageLink } from '../../../admin/src/contracts.ts';
import type { HeldEntries } from '../../../admin/src/entry-pages.ts';
import { PAGE } from '../../../admin/src/site.ts';
import { asFiles, ENDINGS, type OwnFile } from '../embedded.ts';
import { aboutFile } from '../../../../internal/files/kinds.ts';
import { addressed } from '../../../../internal/files/send.ts';
import { sha256 } from '../../../../internal/publishing/delivery.ts';
import { filmFrame, isFilm } from '../../../../internal/publishing/players.ts';

// What is done with a page design’s own code. All of it runs in the room (../room/inside.ts), with nothing else of the server, and `design.ts` checks
// what comes out.

/** What a picture or a linked record was called when the copy was made. A picture’s `file` names its bytes. So does a document’s, which has a `size`
 * too, and as its `type` the ending of its file: its bytes never come this way. */
export interface Pinned { label: string; file?: string; type?: string; size?: number }
/**
 * Everything the pages are drawn from. No drafts, people or history. `linked` has the entries these records link to, such as artists, each
 * with its name and nothing else. `parts` has the site’s own pages, menus and settings. `entries` has the entries of collections made in the admin that
 * the design draws itself, with their name and the fields it asks for. Each is left out when there are none, so content
 * from before there could be any keeps its digest.
 */
export interface Content { records: { [recordId: string]: Body }; links: { [fieldId: string]: { [id: string]: Pinned } }; linked?: { [recordId: string]: Body }; parts?: { [entryId: string]: Body }; entries?: HeldEntries }
/** `about` says what a document is and how large. `film` gives the frame for a film: a site’s code can’t write one itself. */
export interface Look { (fieldId: string, id: string): { label: string; src?: string; about?: string } | string; film?(value: Json): string }

/** A site’s page design: code, written by a developer. It gets only what is passed in and gives back whole pages. */
export interface SiteDesign {
  /** What it uses. A copy is refused if the site’s fields don’t provide this. A site may still lack a field marked `ready`, and the design draws it once it is there. */
  contract: { id: string; fields: { [fieldId: string]: { type: string; required?: true; ready?: true } }; parts?: DesignParts; entries?: DesignEntries };
  pages(content: Content['records'], parts?: Content['parts'], entries?: Content['entries']): PageLink[];
  /** Null for a page there isn’t. */
  render(path: string, content: Content['records'], look: Look, parts?: Content['parts'], entries?: Content['entries']): string | null;
  missing(content: Content['records'], look: Look, parts?: Content['parts'], entries?: Content['entries']): string;
  /** What menus link to that has no page in this content. Only for a design that draws menus. */
  lost?(content: Content['records'], parts?: Content['parts'], entries?: Content['entries']): { menu: string; label: string; entry: string }[];
}
/** What a design draws of the site’s own pages, menus and settings: the fields that each page template shows, all fields of pages and settings, and the menus. */
export interface DesignParts { templates: { [templateId: string]: string[] }; fields: { [fieldId: string]: { type: string } }; menus: string[] }
/** What a design draws of collections made in the admin, by their IDs. With a `path` each entry has a page. A site can lack any of it. */
export interface DesignEntries { [collectionId: string]: { path?: string; fields: { [fieldId: string]: { type: string } } } }
/** Why this content and this design don’t make a release, for the person who asked. */
export class Unfit extends Error {}
/** A design that is here, and not only its name and what it uses. */
export interface Loaded { id: string; design: SiteDesign }

export const addressOf = ({ label, file, type, size }: Pinned) => size === undefined ? `/media/${file}.${ENDINGS[type!]}` : `/files/${file}/${addressed(label, type!)}`;
export const mediaLink = (pin: Pinned) => ({ label: pin.label, src: addressOf(pin), ...(pin.size === undefined ? {} : { about: aboutFile(pin.type!, pin.size) }) });
/** Nothing for what isn’t a film. */
export const film = (value: Json): string => isFilm(value) ? filmFrame(value) : '';

export const withFilm = (lookup: Look): Look => Object.assign(lookup, { film });

/** Marks are attributes. The same letters in someone’s words are only words. */
export function marked(html: string): boolean {
  // One attribute at a time, as a browser reads them: quotes, slashes and missing spaces included.
  const attribute = /[\s/]*([^\s/>=]*)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*))?/y;
  for (const tag of html.matchAll(/<[a-z][^\s/>]*/gi)) for (attribute.lastIndex = tag.index + tag[0].length; ;) {
    const found = attribute.exec(html);
    if (!found?.[0]) break;
    if (/^data-wb-/i.test(found[1]!)) return true;
  }
  return false;
}
/** What an entry of another collection is called in this content. */
const nameOf = ({ linked, entries }: Content, id: string): Json | undefined => Object.values(linked?.[id] ?? {})[0] ?? Object.values(entries ?? {}).filter(h => Object.hasOwn(h.entries, id)).map(h => h.entries[id]![h.name])[0];
/** What was drawn, before anyone looked at it. The pages up to where it stopped, if it did. */
export interface Drawn {
  list: { path: string; label: string }[];
  /** Null is a page that it lists and doesn’t draw. Anything that isn’t a page is given as the empty one. */
  pages: (Buffer | null)[];
  missing: Buffer | null;
  /** The pictures and documents of the content that its pages show. */
  shows: { path: string; type: string; file: string }[];
  files: OwnFile[];
  /** For the person who asked. */
  stopped?: string;
}
export const sharing = (pages: { path: string; label: string }[], path: string) => `Two pages have the address ${path}: ${pages.filter(p => p.path === path).map(p => p.label).sort().join(' and ')}. Give one of them another.`;
/** Every page. The design draws from a copy, so nothing it does to it can become content nobody approved. */
export function drawAll({ design }: Loaded, content: Content): Drawn {
  const { records, parts, entries }: Content = structuredClone(content), shows = new Map<string, Drawn['shows'][number]>(), files = new Map<string, OwnFile>(), brought = new Map<string, OwnFile | null>();
  const out: Drawn = { list: [], pages: [], missing: null, shows: [], files: [] };
  const look = withFilm((fieldId: string, linked: string) => {
    // A name from the copy itself, or one pinned beside it. The design can’t tell which.
    const name = nameOf(content, linked), found = content.links[fieldId]?.[linked] ?? (typeof name === 'string' ? { label: name } as Pinned : undefined);
    if (!found) throw new Unfit(`The page design names something in ${fieldId} that isn’t in this copy.`);
    if (!found.file) return { label: found.label };
    const link = mediaLink(found), path = link.src;
    shows.set(path, { path, type: found.type!, file: found.file });
    return link;
  });
  // Its words can quote what someone wrote, so they stay here.
  const run = <T>(doing: string, part: () => T): T => { try { return part(); } catch (error) { throw error instanceof Unfit ? error : new Unfit(`The page design stopped while ${doing}. Its developer has to correct that.`); } };
  // Fonts and pictures of the design itself go out as files beside the pages.
  const draw = (path: string, part: () => string | null): Buffer | null => {
    const html = run(`drawing ${path}`, part);
    if (html === null) return null;
    if (typeof html !== 'string') return Buffer.alloc(0);
    const { html: whole, files: own } = asFiles(html, brought);
    for (const f of own) files.set(f.path, f);
    return Buffer.from(whole);
  };
  try {
    out.list = run('listing its pages', () => design.pages(records, parts, entries).map(({ path, label }) => ({ path, label })));
    // With pages that people make, two with one address needn’t be the design’s doing. Whoever asked says so before any page counts.
    if (!((parts || entries) && new Set(out.list.map(p => p.path)).size < out.list.length)) {
      for (const { path } of out.list) out.pages.push(draw(path, () => design.render(path, records, look, parts, entries)));
      out.missing = draw('its “not found” page', () => design.missing(records, look, parts, entries));
    }
  } catch (error) { if (!(error instanceof Unfit)) throw error; out.stopped = error.message; }
  return { ...out, shows: [...shows.values()], files: [...files.values()] };
}

const empty = (v: unknown) => v === undefined || v === null || v === '' || Array.isArray(v) && !v.length;
/**
 * Fields that these pages show now and would stop showing under another design, though they aren’t empty. A design’s list of fields can’t tell,
 * because an imported one lists them all. So entries that have it are drawn by both, with the value and without, until three were found that show it now, or fifty were tried. One example of each is given. `had` leaves out what isn’t shown there now at all.
 */
export function vanishing(before: Loaded, after: Loaded, content: Content, fieldIds: string[], had: (recordId: string, fieldId: string) => boolean = () => true): { fieldId: string; recordId: string }[] {
  const look = withFilm((fieldId: string, id: string) => {
    const name = nameOf(content, id), pin = content.links[fieldId]?.[id];
    return pin ? pin.file ? mediaLink(pin) : { label: pin.label } : { label: String(name ?? '') };
  });
  // Entries that the site’s code asks for are no part of this: the code says itself which of their fields it shows. A few of each stand in for all, because a menu or a setting can show on their pages, and hundreds would be drawn again for every field.
  const few: Content['entries'] = content.entries && Object.fromEntries(Object.entries(content.entries).map(([c, h]) => [c, { ...h, entries: Object.fromEntries(Object.entries(h.entries).slice(0, 3)) }]));
  /** The digest of all its pages for a site with this one entry, because whole ones would fill the memory. Null if it stops. */
  const drawn = ({ design }: Loaded, recordId: string, body: Body): string | null => {
    // One of the site’s own pages, menus or settings shows with the rest of them, and without any record.
    const own = Object.hasOwn(content.parts ?? {}, recordId), mine = (): [Content['records'], Content['parts'], Content['entries']] => structuredClone(own ? [{}, { ...content.parts, [recordId]: body }, few] : [{ [recordId]: body }, content.parts, few]);
    try { const [records, parts, entries] = mine(); return sha256(JSON.stringify(design.pages(records, parts, entries).map(({ path, label }) => [path, label, design.render(path, records, look, parts, entries)]))); } catch { return null; }
  };
  /** One of the site’s own pages by itself. Null if it stops. */
  const alone = ({ design }: Loaded, recordId: string, body: Body, path: string): string | null => { try { return design.render(path, {}, look, structuredClone({ ...content.parts, [recordId]: body }), structuredClone(few)); } catch { return null; } };
  const all = { ...content.records, ...content.parts };
  /** Whether it makes a difference there. When it can’t be tried, whatever keeps someone from losing it unasked. */
  const reacts = (built: Loaded, whole: Map<string, string | null>, recordId: string, fieldId: string, unsure: boolean) => {
    const body = all[recordId]!;
    // Most fields of a page show on that page. Then there is no need to draw all the others four times.
    if (typeof body[PAGE.path] === 'string' && Object.hasOwn(content.parts ?? {}, recordId)) {
      const [has, hasnt] = [body, { ...body, [fieldId]: null }].map(b => alone(built, recordId, b, body[PAGE.path] as string));
      if (has !== null && hasnt !== null && has !== hasnt) return true;
    }
    if (!whole.has(recordId)) whole.set(recordId, drawn(built, recordId, body));
    return whole.get(recordId) === null ? unsure : whole.get(recordId) !== drawn(built, recordId, { ...body, [fieldId]: null });
  };
  const [was, now] = [new Map<string, string | null>(), new Map<string, string | null>()];
  return fieldIds.flatMap(fieldId => {
    // Three that show it now, because a design may show it only beside something else.
    let shown = 0, tried = 0;
    for (const recordId of Object.keys(all)) {
      if (empty(all[recordId]![fieldId]) || !had(recordId, fieldId)) continue;
      if (++tried > 50) break;
      if (!reacts(before, was, recordId, fieldId, true)) continue;
      if (!reacts(after, now, recordId, fieldId, false)) return [{ fieldId, recordId }];
      if (was.get(recordId) !== null && ++shown === 3) break;
    }
    return [];
  });
}
