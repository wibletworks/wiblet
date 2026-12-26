// SPDX-License-Identifier: MIT
/** What a site written in React imports from 'wiblet'. */
import { createElement as h, isValidElement, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { Body, DrawnEntry, KeptPage, Occurrence, Records, Rendered, Request, Site } from './contract.ts';
import { asked, Collection, CollectionEntry, Entry, EntryPages, LATE, TITLE, sample, standIn, titleOf, unwritten } from './entries.ts';
import { DrawnField, EntryField, Field, labelOf, Menu, type Kind, type More, type Part } from './fields.ts';
import { hidden } from './words.ts';
import { current, drawable, during, here, stop, use, type LeftOut, type Named, type Now } from './now.ts';

export { choice, colour, componentDesign, date, design, details, longText, option, picture, document, video, text, title, type DocumentLink, type Film, type Field, type More, type Picture } from './fields.ts';
export { collection, Entry, useEntries, type Collection, type CollectionEntry, type MoreDrawn } from './entries.ts';

/** The fields of an entry, each with its type. The file wiblet-env.d.ts of a project fills it in from its wiblet.json. */
export interface EntryFields {}

type Drawn = ComponentType | ReactNode;
export interface MorePage { help?: string; label?: string; template?: string }
/** A design that several pages can have, and that people can choose for a new one. */
export class Template {
  readonly id: string; readonly label: string; readonly body: Drawn; readonly help: string | undefined; readonly at: Error;
  constructor(id: string, label: string, body: Drawn, help: string | undefined, at: Error) { this.id = id; this.label = label; this.body = body; this.help = help; this.at = at; }
  /** A page there is from the start. `values` are its words, by the ID of the field. */
  page(id: string, path: string, name: string, values: Body = {}): Page { return new Page(id, path, name, this, values, here(this.page)); }
}
export class Page {
  readonly id: string; readonly path: string; readonly title: string; readonly template: Template; readonly values: Body; readonly at: Error;
  constructor(id: string, path: string, name: string, template: Template, values: Body, at: Error) { this.id = id; this.path = path; this.title = name; this.template = template; this.values = values; this.at = at; }
}
export function template(id: string, label: string, body: Drawn, more: { help?: string } = {}): Template { const at = here(template); drawable(body, () => at); return new Template(id, label, body, more.help, at); }
/** A page with a design of its own. `body` is a component. */
export function page(id: string, path: string, name: string, body: Drawn, more: MorePage = {}): Page { const at = here(page); drawable(body, () => at); return new Page(id, path, name, new Template(more.template ?? id, more.label ?? name, body, more.help, at), {}, at); }

/** A link of a menu: a page of page(), or a label with an address. */
export type Item = Page | { label: string; entry: Page | string } | { label: string; href: string };
/** A menu that people change. `{menu(…)}` prints a link for each item, and `.links` has them to print yourself. */
export function menu(id: string, label: string, items: Item[] | (() => Item[])): Menu {
  const at = here(menu), start = (typeof items === 'function' ? items() : items).map((i, n) => !i ? stop(`The menu ${id} leads to a page that isn’t written yet, in place ${n + 1}.`, 'write () => [ … ] round the list, or give the page’s ID.', at)
    : i instanceof Page ? { label: i.title, entry: i.id } : 'entry' in i ? { label: i.label, entry: typeof i.entry === 'string' ? i.entry : i.entry.id } : i);
  const m = new Menu(id, label, start, at);
  use(current(), m, false);
  return m;
}

/** The page that is open: its address and title, and whether an editor looks at it. */
export function usePage(): { path: string; title: string; editing: boolean } { const now = current() ?? stop('There is no page yet while the template loads.', 'ask for it inside a component.', here(usePage)); return { path: now.path, title: now.title, editing: now.purpose === 'preview' }; }
type EntryBody = ComponentType<{ entry: Entry }> | ComponentType<{ entry: CollectionEntry }>;
/** A page for each entry, under `path`. The component gets the entry: function Exhibition({ entry }: { entry: Entry }). */
export function entryPages(path: string, body: ComponentType<{ entry: Entry }>): EntryPages<EntryBody>;
/** The same for a collection made in the admin: entryPages('/work', Work, { of: works }). Each address ends with the entry’s name, or with what is in the field `address`. */
export function entryPages(path: string, body: ComponentType<{ entry: CollectionEntry }>, more: { of: Collection; address?: string }): EntryPages<EntryBody>;
export function entryPages(path: string, body: EntryBody, more: { of?: Collection; address?: string } = {}): EntryPages<EntryBody> {
  const at = here(entryPages);
  if ('of' in more && !(more.of instanceof Collection)) stop(`The pages under ${path} are of something that isn’t a collection.`, LATE, at);
  if (more.address !== undefined && !more.of) stop(`The addresses under ${path} can’t end with ${more.address}.`, 'leave it out. A page of the site’s own collection ends with the entry’s ID.', at);
  if (!/^\/$|^(?:\/[a-z0-9-]+)+$/.test(path)) stop(`${path} can’t be what the addresses of entries start with.`, 'write it like /exhibitions. Each entry’s ID comes after it.', at);
  drawable(body, () => at);
  return new EntryPages(path, body, at, more.of, more.address);
}

/** How it is most likely called in the code. */
const idIn = (id: string): string => /^[\w$]+$/.test(id) ? id : 'field';
const Step = ({ run }: { run: () => void }): ReactNode => { run(); return null; };
/** memo(…) and forwardRef(…) make an object of a component. */
const body = (d: Drawn): ReactNode => typeof d === 'function' || Object(d).$$typeof && !isValidElement(d) ? h(d as ComponentType) : d as ReactNode;
const NOBODY: Site = { pages: {}, menus: {}, details: {}, design: {} };
/** React says these with a number and a link to its website. */
const SAYS: { [code: string]: [string, string] } = {
  31: ['A component gives React an object that it can’t draw.', 'give it words, a number, an element or a list of those.'],
  399: ['An element that can’t hold anything has something in it, such as <img> or <br>.', 'take out what is between its tags, or its children.'], 426: ['Something on the page waits for data, and a page is drawn in one go.', 'take out use(…), lazy(…) or async. What a page shows comes from what is in Wiblet.'],
  60: ['An element has both children and dangerouslySetInnerHTML.', 'keep one of them.'], 61: ['dangerouslySetInnerHTML isn’t written as React has it.', 'write dangerouslySetInnerHTML={{ __html: … }}.'],
  65: ['An element has a name that no element can have.', 'write the name in the code. What someone wrote can’t be one.'], 130: ['Something is drawn that isn’t a component.', 'check the name in its import, and that its file exports it.'],
};

export interface Given { layout: ComponentType<{ children?: ReactNode }>; pages: (Page | Template | EntryPages<EntryBody>)[]; notFound?: Drawn }
interface Seen { fields: string[]; used: Set<string>; start: { [id: string]: Field<any> } }
/** The whole site. Export what it gives from the template’s own file: export const { parts, pages, render } = site({ … }). */
export function site({ layout, pages: given, notFound = h('h1', null, 'Page not found') }: Given) {
  const at = here(site); drawable(layout, () => at);
  /** A trace names the whole module at each step, which is a large word. So it is only written out for a message. */
  const place = (id: string, at: Error): void => void where.push({ id, get stack() { return at.stack; } });
  const fields = new Map<string, Field<any>>(), menus = new Map<string, Menu>(), designs = new Map<string, Template>(), pages: Page[] = [], where: { id: string; stack: string | undefined }[] = [];
  const each = given.filter(p => p instanceof EntryPages && !p.home) as EntryPages<ComponentType<{ entry: Entry }>>[], one = each[0];
  /** Collections made in the admin that the code names, with the fields it asks for. A release has these of an entry and nothing else. */
  const homes = new Map<string, { home: Named; pages?: EntryPages<ComponentType<{ entry: CollectionEntry }>>; fields: Map<string, DrawnField<any>> }>();
  const homeOf = (home: Named) => {
    const had = homes.get(home.id) ?? { home, fields: new Map<string, DrawnField<any>>() };
    if (!homes.has(home.id)) { homes.set(home.id, had); place(home.id, home.at); }
    if (had.home.label !== home.label || had.home.plural !== home.plural) stop(`The collection ${home.id} has two different names: ${had.home.plural}, and ${home.plural}.`, 'write collection(…) once, and use that everywhere.', home.at, had.home.at);
    return had;
  };
  const stand = (n: number, home: Named, full: boolean): DrawnEntry => ({ id: `sample-${n}`, path: homes.get(home.id)?.pages ? `${homes.get(home.id)!.pages!.of(`sample-${n}`)}` : null, title: full ? 'Sample' : '', titleField: 'sample_name', values: {} });
  if (each[1]) stop('Two lists of pages are for the same entries.', 'keep one entryPages(…). A page of page() can list them in another way.', each[1].at, one!.at);
  const addressOf = (id: string): string => one?.of(id) ?? '';
  /** As they come on the pages, which is how the form has them. One can be asked for long before it is printed. */
  const inOrder = new Set<string>(), entries = new Map<string, EntryField<any>>(), used = new Set<string>(), leftOut: LeftOut[] = [], leave = (what: LeftOut): void => { if (leftOut.length < 20) leftOut.push(what); };
  const draw = (now: Now, inside: ReactNode, before = () => {}, after = () => {}): string => during(now, () => {
    try { return renderToStaticMarkup(h(layout, null, h(Step, { run: before }), inside, h(Step, { run: after }))); }
    catch (error) { const [says, fix] = SAYS[/Minified React error #(\d+)/.exec(String(Object(error).message))?.[1] ?? ''] ?? []; throw says ? Object.assign(new Error(says), { fix, stack: '' }) : error; }
  });

  const known = (f: Field<any>, into: Seen | undefined) => {
    const had = fields.get(f.id);
    if (!had) place(f.id, f.at);
    const start = into?.start[f.id] ?? (f.part === 'pages' ? undefined : had);
    if (start && start.start !== undefined && f.start !== undefined && JSON.stringify(start.start) !== JSON.stringify(f.start) && start.at.stack === f.at.stack) stop(`${f.id} starts with something else each time it is asked for.`, 'write its words as they are. They can’t depend on the time, on chance or on what else is on the page.', f.at);
    const what = (x: Field<any>) => JSON.stringify([x.part, x.kind]);
    if (had && what(had) !== what(f)) stop(`${f.id} is ${f.part === had.part ? 'a field of two kinds' : `in the ${had.part} and in the ${f.part}`}.`, 'give one of them another ID. Two pages can have the same field, and it is of one kind.', f.at, had.at);
    for (const more of ['label', 'help'] as const) if (had && f.more[more] !== undefined && had.more[more] !== undefined && f.more[more] !== had.more[more]) stop(`${f.id} has two different ${more === 'label' ? 'labels' : 'texts as help'}: ${had.more[more]}, and ${f.more[more]}.`, 'give both the same, or write it in one place and leave it out in the other.', f.at, had.at);
    if (had && f.part !== 'pages' && f.start !== undefined && had.start !== undefined && JSON.stringify(f.start) !== JSON.stringify(had.start)) stop(`${f.id} starts as two different things, and the whole site has it once.`, 'write what it starts with in one place, or use one of them in both.', f.at, had.at);
    // What was said in one place holds for the other.
    fields.set(f.id, had && had !== f ? new Field<any>(had.part, f.id, had.kind, had.start ?? f.start, { ...f.more, ...had.more }, had.at) : f);
    if (f.part !== 'pages') return;
    if (!into) stop(`${f.id} is a field of pages, and this isn’t on one.`, `write it in a page of page() or template(). What the whole site has once is details.${f.kind.type === 'long-text' ? 'longText' : 'text'}('${f.id}', …).`, f.at);
    if (!into.fields.includes(f.id)) into.fields.push(f.id);
    if (f.start === undefined) return;
    if (into.start[f.id] && JSON.stringify(into.start[f.id]!.start) !== JSON.stringify(f.start)) stop(`${f.id} starts as two different things on one page.`, 'give one of them another ID, or write what it starts with once.', f.at, into.start[f.id]!.at);
    into.start[f.id] ??= f;
  };
  // Only synthetic discovery contributes usage. Rendering visitor or editor data must never change it.
  const declarations = new Set<string>(), observed = new Set<string>();
  const libraries = new WeakSet<readonly string[]>();
  const none = (): Seen => ({ fields: [], used: new Set(), start: Object.create(null) });
  /**
   * Draws it to find what is asked for: with nothing written, with everything, and with each option in turn. The first has to work,
   * as a new site is like that. What goes wrong in the others is for the check to say, which draws the site’s real pages.
   */
  const read = (inside: (records: Records, full: boolean) => ReactNode, { id: name, path, title, page, entry, route }: { id: string; path: string; title: string; page?: string; entry?: true; route?: string }, seen: Seen = none()): Seen => {
    const component = (catalogue: readonly string[], placement: string) => {
      if (!libraries.has(catalogue)) {
        libraries.add(catalogue);
        for (const line of catalogue) { if (declarations.size >= 201) break; declarations.add(line); }
      }
      if (observed.size < 201) observed.add('Observed ' + placement + ' on ' + name + (route ? ' at ' + route : ''));
    };
    const once = (full: boolean, chosen?: { id: string; part: Part; value: string }) => {
      let into: Seen | undefined, nowhere: { of: string; at: Error } | undefined;
      // Several, so that what comes between two or after the second one is found too. The page of an entry always has that one.
      const records: Records = full ? { sample: standIn(), 'sample-2': standIn(), 'sample-3': standIn() } : entry ? { sample: unwritten() } : {}, values: Body = {}, details: Body = {}, styles: Body = {}, links: Site['menus'] = {};
      const note = (c: { id: string }, used: boolean) => {
        if (c instanceof DrawnField) {
          const { fields: its, home } = homes.get(c.home)!, had = its.get(c.id), what = (x: DrawnField<any>) => JSON.stringify(x.kind);
          if (had && what(had) !== what(c)) stop(`${c.id} of ${home.plural} is a field of two kinds.`, 'write it as the kind it has in the admin, in both places.', c.at, had.at);
          if (!had) { its.set(c.id, c); place(`${c.home} ${c.id}`, c.at); }
          else if (had.sample === undefined && c.sample !== undefined) its.set(c.id, c);
          return;
        }
        if (c instanceof EntryField && c.name) return;
        if (c instanceof EntryField) return void entries.set(c.id, entries.get(c.id) ?? c);
        if (c instanceof Menu) {
          const had = menus.get(c.id);
          if (had && JSON.stringify([had.label, had.start]) !== JSON.stringify([c.label, c.start])) stop(`There are two menus with the ID ${c.id}.`, 'give one of them another ID, or use one menu in both places.', c.at, had.at);
          if (!had) { menus.set(c.id, c); place(c.id, c.at); }
          if (full) links[c.id] = c.start.map(l => ({ label: l.label, href: 'href' in l ? l.href : '/', here: false }));
          return;
        }
        const f = c as Field<any>;
        if (f.kind.type === 'page-title') return;
        known(f, into);
        if (used && full && !chosen) { if (f.part === 'pages') into?.used.add(f.id); inOrder.add(f.id); }
        const at = f.part === 'pages' ? values : f.part === 'details' ? details : styles;
        at[f.id] = chosen?.id === f.id && chosen.part === f.part ? chosen.value : full ? f.start ?? sample(f.kind.type) : null;
      };
      const html = draw({ path, records, purpose: 'preview', look: (_, value) => ({ label: value || 'Sample', src: 'data:,' }), site: { pages: {}, menus: links, details, design: styles }, title, own: entry && { id: 'sample', field: TITLE, title: full ? title : null }, page: page === undefined ? null : { id: page, path, title, template: name, values }, occurrences: [], knows: () => true, addressOf, leave, used, entriesOf: home => { homeOf(home); return full ? [1, 2, 3].map(n => stand(n, home, true)) : []; }, has: () => true, reading: { component, note, full, nowhere: (of, at) => { nowhere ??= { of, at }; } } },
        inside(records, full), () => { into = page === undefined ? undefined : seen; }, () => { into = undefined; });
      // An empty address leads to the page that it stands on.
      if (nowhere && /<a\b[^>]*? href=""/.test(html)) { const [of, how] = nowhere.of.split('\n'); stop(`A link goes to a page of ${of}, and they have no pages of their own.`, `write ${how} in the pages of site(…), or take the link out.`, nowhere.at); }
    };
    try { once(false); }
    catch (error) {
      const { fix, message, name: kind } = Object(error) as Error & { fix?: string };
      const method = /\.(\w+) is not a function/.exec(message)?.[1] ?? '', words = method in String.prototype && !(method in Array.prototype) || /^(?:includes|indexOf|slice|concat)$/.test(method);
      throw fix || kind === 'ReferenceError' ? error : Object.assign(new Error(`${path} can’t be drawn before anything is written: ${message}`), { fix: words ? `a field isn’t a string. Write lead.value?.${method}(…) to decide something, or {lead.as(words => words.${method}(…))} to print it.` : 'correct this line. A new site has no entries yet, and any field can be empty.', stack: Object(error).stack });
    }
    // One option can bring another, so those that turn up are tried as well.
    const tried = new Set<string>(), quietly = (...how: Parameters<typeof once>) => { try { once(...how); } catch (error) { if (Object(error).fix) throw error; } };
    quietly(true);
    for (let more = true; more;) { more = false; for (const f of [...fields.values()]) if (f.kind.of && !tried.has(f.id) && (f.part === 'design' || f.part === 'details' || seen.fields.includes(f.id))) { tried.add(f.id); more = true; for (const { value } of f.kind.of) quietly(true, { id: f.id, part: f.part, value }); } }
    return seen;
  };
  const sorted = <T,>(all: T[], id: (one: T) => string): T[] => { const at = [...inOrder], where = (one: T) => { const n = at.indexOf(id(one)); return n < 0 ? at.length : n; }; return [...all].sort((a, b) => where(a) - where(b)); };
  const seenOf = new Map<Template, Seen>(), startOf = new Map<Page, Seen['start']>();
  // A list can come before the pages that it leads to.
  for (const thing of given) if (thing instanceof EntryPages && thing.home) {
    const its = homeOf(thing.home); if (its.pages) stop(`${thing.home.plural} have two pages each.`, 'keep one entryPages(…) for a collection.', thing.at, its.pages.at);
    its.pages = thing as NonNullable<typeof its.pages>;
  }
  for (const thing of given) {
    if (thing instanceof EntryPages) {
      place(thing.path, thing.at);
      if (thing.home) {
        const { home } = thing, Its = homeOf(home).pages!.body;
        read((_, full) => h(Its, { entry: new CollectionEntry(home, stand(1, home, full)) }), { id: 'entry', path: thing.of('sample-1'), title: 'Sample', entry: true });
        continue;
      }
      read(records => h(one!.body, { entry: new Entry('sample', thing.of('sample'), records.sample!) }), { id: 'entry', path: thing.of('sample'), title: 'Sample', entry: true });
      continue;
    }
    const t = thing instanceof Page ? thing.template : thing;
    if (!(t instanceof Template)) stop('Something in the pages isn’t a page.', 'give it page(…), template(…), entryPages(…) or a page of a template.', at);
    if (!seenOf.has(t)) { designs.set(t.id, t); place(t.id, t.at); }
    // Once for each page that has it, as a component can ask which one is open.
    const seen = seenOf.get(t);
    if (!(thing instanceof Page)) { if (!seen) seenOf.set(t, read(() => body(t.body), { id: t.id, path: '/', title: t.label, page: t.id })); }
    // What it starts with is that page’s own, as `Welcome to ${usePage().title}` is.
    else { const its = read(() => body(t.body), { id: t.id, path: thing.path, route: thing.path, title: thing.title, page: thing.id }, { ...seen ?? none(), start: Object.create(null) }); seenOf.set(t, its); startOf.set(thing, its.start); }
    if (thing instanceof Page) { pages.push(thing); place(thing.id, thing.at); for (const [id, f] of Object.entries(startOf.get(thing)!)) place(`${thing.id} ${id}`, f.at); for (const id of Object.keys(thing.values)) place(`${thing.id} ${id}`, thing.at); }
  }
  read(() => body(notFound), { id: 'not-found', path: '/not-found', title: 'Page not found' });

  const named = ({ label, help }: More, or: string) => ({ label: label ?? or, ...(help === undefined ? {} : { help }) });
  const of = (part: Part) => sorted([...fields.values()].filter(f => f.part === part), f => f.id), field = ({ id, kind, more }: { id: string; kind: Kind; more: More }) => ({ id, ...named(more, labelOf(id)), ...kind });
  const parts: { [part: string]: unknown } = {};
  if (seenOf.size) parts.pages = {
    fields: of('pages').map(field),
    // Each was asked for by the page’s own code, so none is there for nothing. Which one made no difference is worth a look, and no fault.
    templates: [...seenOf].map(([t, seen]) => ({ id: t.id, label: t.label, ...(t.help === undefined ? {} : { help: t.help }), fields: [...seen.used, ...seen.fields.filter(id => !seen.used.has(id))], ...(seen.fields.length ? { sometimes: seen.fields } : {}) })),
    start: pages.map(p => ({ id: p.id, path: p.path, title: p.title, template: p.template.id, values: { ...Object.fromEntries(Object.entries(startOf.get(p)!).map(([id, f]) => [id, f.start])), ...p.values } })),
  };
  if (menus.size) parts.menus = [...menus.values()].map(({ id, label, start }) => ({ id, label, start }));
  for (const part of ['details', 'design'] as const) { const own = of(part); if (own.length) parts[part] = { fields: own.map(field), start: Object.fromEntries(own.filter(f => f.start !== undefined).map(f => [f.id, f.start])) }; }
  if (homes.size) parts.collections = [...homes.values()].map(({ home: { id, label, plural }, pages: own, fields: its }) => {
    const address = own?.address, had = address === undefined ? undefined : its.get(address);
    if (had && had.kind.type !== 'text') stop(`The addresses of ${plural} can’t end with ${had.id}, which isn’t one line of text.`, 'name a field of text(…), or leave it out to use the entry’s name.', own!.at, had.at);
    if (address !== undefined && !had) { its.set(address, new DrawnField(id, '', {}, address, { type: 'text' }, {}, own!.at)); place(`${id} ${address}`, own!.at); }
    if (address !== undefined) used.add(address);
    const all = [...its.values()];
    return { id, label, plural, ...(own ? { path: own.path, ...(address === undefined ? {} : { address }) } : {}),
      fields: all.map(f => ({ id: f.id, label: f.more.label!, ...f.kind, ...(f.sample === undefined ? {} : { sample: f.sample }) })), ...(all.length ? { sometimes: all.map(f => f.id) } : {}) };
  });
  if (declarations.size) Object.defineProperty(parts, 'componentReport', { value: [...declarations, ...observed] });
  Object.defineProperties(parts, { where: { value: where }, leftOut: { value: leftOut }, unused: { get: () => [...asked.values(), ...[...fields.values(), ...menus.values(), ...entries.values(), ...[...homes.values()].flatMap(its => [...its.fields.values()])].filter(c => !used.has(c.id)).map(c => ({ says: `${c.id} is asked for, and nothing is drawn or decided with it on any page.`, fix: `print it, {${idIn(c.id)}}, or decide something with ${idIn(c.id)}.value or .filled. Compared by itself, it is never equal to a word and never empty.`, stack: c.at.stack }))] } });

  /** `open` is the design of the page that is drawn. A field that another page has isn’t on this one. */
  const knows = (c: { id: string }, open: Template | null | undefined): boolean => c instanceof DrawnField ? JSON.stringify(homes.get(c.home)?.fields.get(c.id)?.kind) === JSON.stringify(c.kind) || lost(c) : c instanceof EntryField || c instanceof Menu && menus.has(c.id) || c instanceof Field && (c.kind.type === 'page-title' || fields.get(c.id)?.part === c.part && (c.part !== 'pages' || !!open && !!seenOf.get(open)?.fields.includes(c.id))) || lost(c as Field | Menu);
  const as = (f: Field) => ({ 'long-text': 'longText', image: 'picture' } as { [type: string]: string })[f.kind.type] ?? f.kind.type;
  /** One in a component that wasn’t drawn when the template loaded. A page never stops for it, and the check does. */
  const lost = (c: Field | Menu): false => { const had = c instanceof DrawnField ? homes.get(c.home)?.fields.get(c.id) : undefined; leave({ ...had ? { says: `${c.id} of ${homes.get((c as DrawnField).home)!.home.plural} is a field of two kinds, ${as(had)} and ${as(c as Field)}.`, fix: 'write it as the kind it has in the admin, in both places.' } : { ...hidden(c.id, c instanceof Menu ? 'menu' : c instanceof DrawnField ? `entry.${as(c)}` : c.part === 'pages' ? as(c) : `${c.part}.${as(c)}`) }, stack: c.at.stack }); return false; };
  return {
    parts,
    pages: (records: Records, _site?: Site): { path: string; label: string }[] => one ? Object.keys(records).map(id => ({ path: one.of(id), label: 'Its own page' })) : [],
    render: (request: Request): Rendered => {
      const occurrences: Occurrence[] = [], { path, records, page: kept } = request, t = kept && designs.get(kept.template), its = t ? null : request.entry, theirs = its ? homes.get(its.collection) : undefined, id = t || theirs?.pages ? undefined : Object.keys(records).find(id => one?.of(id) === path);
      const inside = t ? body(t.body) : theirs?.pages ? h(theirs.pages.body, { entry: new CollectionEntry(theirs.home, its!) }) : id !== undefined ? h(one!.body, { entry: new Entry(id, path, records[id]!) }) : body(notFound);
      return { html: `<!doctype html>${draw({ ...request, title: t ? kept!.title : theirs?.pages ? its!.title : id !== undefined ? titleOf(records[id]!) : 'Page not found', own: t ? undefined : theirs?.pages ? { id: its!.id, field: its!.titleField, title: its!.title } : id !== undefined && Object.hasOwn(records[id]!, TITLE) ? { id, field: TITLE, title: records[id]![TITLE] } : undefined, occurrences, knows: c => knows(c, t), addressOf, leave, used, entriesOf: (home, at) => { if (homes.has(home.id)) return request.site.collections?.[home.id]?.entries ?? []; const { stack } = at(); leave({ says: `${home.plural} are listed in a component that isn’t always drawn, so Wiblet doesn’t find them and the list stays empty.`, fix: 'call useEntries(…) for them at the top of the page’s own component, and hand the list down.', stack }); return []; }, has: (home, id, kind) => JSON.stringify(homes.get(home)?.fields.get(id)?.kind) === JSON.stringify(kind) }, inside)}`, occurrences };
    },
  };
}
