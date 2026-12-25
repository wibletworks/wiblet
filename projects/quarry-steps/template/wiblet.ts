/**
 * Fields written where a page uses them. One line names a field, prints what people wrote in it and lets them press it on the page:
 *
 *     html`<h1>${text('lead', 'Mind the last step.')}</h1>`
 *
 * There is no published package to import this from yet, so the project keeps its own copy, like contract.ts. Copy both, and don’t
 * change them. Everything a page can hold is made once, when the template loads, so Wiblet finds a field that isn’t drawn today too.
 * docs/editable-pages.md in Wiblet’s repository has the steps, and docs/architecture/01c-fields-in-code.md the reasons.
 */
import type { Body, Entry, KeptPage, MenuLink, Occurrence, Request } from './contract.ts';

/** What a function in a page gets: the request, and the marks of this drawing, for what the project marks itself. */
export interface Now extends Request { occurrences: Occurrence[] }
/** What can stand in html`…`. Words are made safe. HTML from elsewhere has to say so, with raw(). */
export type Content = string | number | boolean | null | undefined | Html | Raw | Field<any> | Menu | Filled | When | Each | Content[] | ((now: Now) => Content);
export interface More { label?: string; help?: string }
/** `attributes` are the others of the <img>, as they were: 'class="wide" width="600" loading="lazy"'. */
export interface MorePicture extends More { attributes?: string }
/** `attributes` are more of the <a>, such as 'class="button"'. */
export interface MoreLink extends More { attributes?: string }
export interface Picture { asset: string; alt?: string; crop?: { x: number; y: number; zoom: number } }
/** `words` are what the link says. Left out, it has the document’s own name. */
export interface Document { file: string; words?: string }
/** `id` is what comes after `watch?v=` on YouTube, or the number of the film on Vimeo. */
export interface Film { from: 'youtube' | 'vimeo'; id: string; key?: string; title: string }
type Part = 'pages' | 'details' | 'design' | 'entries';
interface Kind { type: string; of?: { value: string; label: string }[]; records?: string; target?: string }

const SAFE: { [letter: string]: string } = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const text_ = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => SAFE[c]!);
const placeOf = (f: AnyField) => f.home ? f.home.plural : `the ${f.part}`;
const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || Array.isArray(value) && !value.length;
/** Where something was written, for a message about it. */
function here(made: Function): Error { const at = new Error('here'); (Error as { captureStackTrace?: (at: Error, made: Function) => void }).captureStackTrace?.(at, made); return at; }
/** Stops with a message that leads to where it was written. `cause` is another place that it is about. */
function stop(says: string, fix: string, at: Error, cause?: Error): never { throw Object.assign(new Error(says, cause && { cause }), { fix, stack: at.stack }); }

/** What isn’t words yet. In an ordinary `…` it would come out as [object Object], so it stops there. */
class Piece {
  readonly at: Error;
  constructor(at: Error) { this.at = at; }
  toString(): string { return stop(`${this instanceof Field || this instanceof Menu ? this.id : 'A piece of a page'} stands in ordinary \`…\`, which only takes words.`, 'write html before the `, or print it with show(…).', this.at); }
}
/** HTML of the project’s own, taken as it is. Never give it what someone typed. */
export class Raw { readonly markup: string; constructor(markup: string) { this.markup = markup; } toString(): string { return this.markup; } }
export const raw = (markup: string): Raw => new Raw(markup);

/** One field. What is under `part`, `id` and `kind` is what Wiblet keeps, and the rest is how this place prints it. */
export class Field<V = string> extends Piece {
  readonly part: Part; readonly id: string; readonly kind: Kind; readonly start: unknown; readonly more: MorePicture;
  readonly draw: ((value: V, now: Now) => Content) | undefined;
  /** The collection it is of, for one of an entry. */
  readonly home: Home | undefined;
  constructor(part: Part, id: string, kind: Kind, start: unknown, more: MorePicture, at: Error, draw?: (value: V, now: Now) => Content, home?: Home) { super(at); this.part = part; this.id = id; this.kind = kind; this.start = start; this.more = more; this.draw = draw; this.home = home; }
  /** The same field, printed by you. It is asked only when there is something in it. */
  as(draw: (value: V, now: Now) => Content): Field<V> { return new Field(this.part, this.id, this.kind, this.start, this.more, this.at, draw, this.home); }
  /** Something round it that visitors get only when there is something in it. An editor always gets it, to fill it in. */
  unlessEmpty(round: (field: Field<V>) => Content): Filled { return new Filled(this, round(this)); }
  /** For when(): whether this is what people chose. */
  is(value: string): Is { return new Is(this, value); }
}
type AnyField = Field<any>;
export class Is { readonly field: AnyField; readonly value: string; constructor(field: AnyField, value: string) { this.field = field; this.value = value; } }
export class Filled extends Piece { readonly field: AnyField | Menu; readonly inside: Content; constructor(field: AnyField | Menu, inside: Content) { super(field.at); this.field = field; this.inside = inside; } }
export class When extends Piece {
  readonly test: Is | ((now: Now) => unknown); readonly then: Content; readonly otherwise: Content;
  constructor(test: Is | ((now: Now) => unknown), then: Content, otherwise: Content, at: Error) { super(at); this.test = test; this.then = then; this.otherwise = otherwise; }
}
/** One or the other. Both are read when the template loads, so the fields in the one that isn’t drawn today are known too. */
export function when(test: Is | ((now: Now) => unknown), then: Content, otherwise?: Content): When { return new When(test, then, otherwise, here(when)); }

function ownPicture(id: string, more: MorePicture | undefined, at: Error): MorePicture | undefined {
  const own = /(?:^|[\s"'])(style|src|srcset|alt)\s*=/i.exec((more?.attributes ?? '').replace(/"[^"]*"|'[^']*'/g, '""'))?.[1];
  if (own) stop(`${id} has ${own} among the attributes of its picture, and Wiblet writes that itself.`, own === 'style' ? 'give it a class, and put the style there.' : own === 'alt' ? 'write it in what the picture starts with: { asset, alt }.' : 'take it out.', at);
  return more;
}
function ownLink(id: string, more: MoreLink | undefined, at: Error): MoreLink | undefined {
  if (/(?:^|[\s"'])href\s*=/i.test((more?.attributes ?? '').replace(/"[^"]*"|'[^']*'/g, '""'))) stop(`${id} has href among the attributes of its link, and Wiblet writes that itself.`, 'take it out.', at);
  return more;
}
/** `Opening hours` for `opening-hours` and `openingHours`, and `Person 1 name` for `person1Name`. */
const labelOf = (id: string) => { const words = id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim().toLowerCase(); return words.charAt(0).toUpperCase() + words.slice(1); };
function kinds(part: Part) {
  const make = <V = string>(made: Function, id: string, kind: Kind, start: unknown, more: MorePicture = {}) => new Field<V>(part, id, kind, start, more, here(made));
  return {
    /** One line. */
    text: function text(id: string, start?: string, more?: More): Field { return make(text, id, { type: 'text' }, start, more); },
    /** Several lines. Each new line is a <br>, unless `as` prints it otherwise. */
    longText: function longText(id: string, start?: string, more?: More): Field { return make(longText, id, { type: 'long-text' }, start, more); },
    /** As 2027-03-06, unless `as` prints it otherwise. */
    date: function date(id: string, start?: string, more?: More): Field { return make(date, id, { type: 'date' }, start, more); },
    /** `asset` is the ID of one under "pictures" in wiblet.json. */
    picture: function picture(id: string, start?: Picture, more?: MorePicture): Field<Picture> { return make<Picture>(picture, id, { type: 'image' }, start, ownPicture(id, more, here(picture))); },
    /** A link to a PDF or another file that people add in Media, with its kind and size. It starts empty. `as` gets its address and name with `now.look(id, value.file)`. */
    document: function document(id: string, more?: MoreLink): Field<Document> { return make<Document>(document, id, { type: 'document' }, undefined, ownLink(id, more, here(document))); },
    /** A film that stays with YouTube or Vimeo, as wide as the place it is in. Nothing comes from there until a visitor presses play. */
    video: function video(id: string, start?: Film, more?: More): Field<Film> { return make<Film>(video, id, { type: 'video' }, start, more); },
    colour: function colour(id: string, start?: string, more?: More): Field { return make(colour, id, { type: 'colour' }, start, more); },
    /** One of a few, each with what to call it: { round: 'Round corners', square: 'Square corners' }. */
    option: function option(id: string, of: { [value: string]: string }, start?: string, more?: More): Field { return make(option, id, { type: 'option', of: Object.entries(of).map(([value, label]) => ({ value, label })) }, start, more); },
    /** One of a list under "records" in wiblet.json. */
    choice: function choice(id: string, records: string, start?: string, more?: More): Field { return make(choice, id, { type: 'choice', records }, start, more); },
  };
}
/** Fields of a page. Each page has its own words under the same ID. */
export const { text, longText, date, picture, document, video, colour, option, choice } = kinds('pages');
/** Kept once for the whole site, such as a phone number: details.text('phone', '01632 960 077'). */
export const details = kinds('details');
/** Settings of the site’s styles: design.colour('accent', '#7a3b1d'). */
export const design = kinds('design');
/** The page’s own title. Every page has one. Of an entry it is the entry’s name. */
export const title: Field = new Field<string>('pages', 'page_title', { type: 'text' }, undefined, { label: 'Title' }, new Error('here'));
/** Where an entry has its page, for a link to it. */
export const address: Content = now => (now.entry ? now.entry.path : now.page?.path) ?? '';

// ---- Collections made in the admin

interface Home { readonly id: string; readonly label: string; readonly plural: string; readonly at: Error }
/** `label` and `plural` are what the code calls them, for its own messages and for an owner who has yet to make the collection. */
export interface MoreCollection { label?: string; plural?: string }
/**
 * `only` and `sort` get entries as { id, path, title, values }, where a field with nothing in it is null. By themselves they come by name.
 * `values` has the fields that the code asks for. One that no page prints is asked for by itself: declare(…, works.date('done')).
 * `first` is how many there are at most, and `none` is there when there is nothing to show.
 */
export interface MoreEach { only?: (entry: Entry, now: Now) => unknown; sort?: (a: Entry, b: Entry) => number; first?: number; none?: Content }
/** The same for each entry of a collection. */
export class Each extends Piece { readonly home: Home; readonly inside: Content; readonly more: MoreEach; constructor(home: Home, inside: Content, more: MoreEach, at: Error) { super(at); this.home = home; this.inside = inside; this.more = more; } }
/** `address` is the field that an address ends with, in small letters and hyphens. Left out, that is the entry’s name. */
export interface MoreEntryPages { address?: Field; head?: Content }
export class EntryPages {
  readonly home: Home; readonly path: string; readonly body: Content; readonly more: MoreEntryPages; readonly at: Error;
  constructor(home: Home, path: string, body: Content, more: MoreEntryPages, at: Error) { this.home = home; this.path = path; this.body = body; this.more = more; this.at = at; }
}
/**
 * A collection that an owner makes in the admin, by the ID it has under Collections and fields. Its fields are written where a page
 * has them, by their IDs there. What comes after the ID is only an example, for trying the pages, and visitors never see it.
 */
export function collection(id: string, more: MoreCollection = {}) {
  const label = more.label ?? labelOf(id), home: Home = { id, label, plural: more.plural ?? (/s$/.test(label) ? label : `${label}s`), at: here(collection) };
  const make = <V = string>(made: Function, fieldId: string, kind: Kind, sample: unknown, more: MorePicture = {}) => new Field<V>('entries', fieldId, kind, sample, more, here(made), undefined, home);
  return {
    text: function text(id: string, sample?: string, more?: More): Field { return make(text, id, { type: 'text' }, sample, more); },
    longText: function longText(id: string, sample?: string, more?: More): Field { return make(longText, id, { type: 'long-text' }, sample, more); },
    date: function date(id: string, sample?: string, more?: More): Field { return make(date, id, { type: 'date' }, sample, more); },
    picture: function picture(id: string, more?: MorePicture): Field<Picture> { return make<Picture>(picture, id, { type: 'image' }, undefined, ownPicture(id, more, here(picture))); },
    document: function document(id: string, more?: MoreLink): Field<Document> { return make<Document>(document, id, { type: 'document' }, undefined, ownLink(id, more, here(document))); },
    video: function video(id: string, more?: More): Field<Film> { return make<Film>(video, id, { type: 'video' }, undefined, more); },
    /** The name of what an entry leads to. `target` is the ID of that collection. */
    choice: function choice(id: string, target: string, sample?: string, more?: More): Field { return make(choice, id, { type: 'choice', target }, sample, more); },
    /** The same HTML for each of them: works.each(html`<li><a href="${address}">${title}</a></li>`). */
    each: function each(inside: Content, more: MoreEach = {}): Each { return new Each(home, inside, more, here(each)); },
    /** A page for each of them, under `path`. */
    pages: function pages(path: string, body: Content, more: MoreEntryPages = {}): EntryPages { return new EntryPages(home, path, body, more, here(pages)); },
  };
}

/** A link of a menu: a page of page(), or a label with an address. */
export type Item = Page | { label: string; entry: Page | string } | { label: string; href: string };
export class Menu extends Piece {
  readonly id: string; readonly label: string; readonly start: ({ label: string; entry: string } | { label: string; href: string })[];
  readonly draw: (links: MenuLink[], now: Now) => Content;
  constructor(id: string, label: string, start: Menu['start'], at: Error, draw: Menu['draw']) { super(at); this.id = id; this.label = label; this.start = start; this.draw = draw; }
  /** The same menu, printed by you. */
  as(draw: (links: MenuLink[], now: Now) => Content): Menu { return new Menu(this.id, this.label, this.start, this.at, draw); }
  /** Something round it that is there only when the menu has anything in it. */
  unlessEmpty(round: (menu: Menu) => Content): Filled { return new Filled(this, round(this)); }
}
/** A menu that people change. It prints a link for each item, and marks the page that is open with aria-current. */
export function menu(id: string, label: string, items: Item[]): Menu {
  const at = here(menu), start = items.map((i, n) => !i || 'entry' in i && !i.entry ? stop(`The menu ${id} leads to a page that isn’t written yet, in place ${n + 1}.`, "write the page above the menu, or give its ID: { label: 'Home', entry: 'home' }.", at) : i instanceof Page ? { label: i.title, entry: i.id } : 'entry' in i ? { label: i.label, entry: typeof i.entry === 'string' ? i.entry : i.entry.id } : { label: i.label, href: i.href });
  return new Menu(id, label, start, at, links_);
}
const links_ = (links: MenuLink[]): Content => links.map(l => html`<a href="${l.href}"${l.here && raw(' aria-current="page"')}>${l.label}</a>`);

// ---- Pages

/** `head` is what the page has in its <head>, such as a description: html`<meta name="description" content="${text('description', '…')}">`. */
export interface MorePage { help?: string; head?: Content }
export class Template {
  readonly id: string; readonly label: string; readonly body: Content; readonly more: MorePage; readonly at: Error;
  constructor(id: string, label: string, body: Content, more: MorePage, at: Error) { this.id = id; this.label = label; this.body = body; this.more = more; this.at = at; }
  /** A page there is from the start. `values` are its words, by the ID of the field. */
  page(id: string, path: string, name: string, values: { [fieldId: string]: unknown } = {}): Page { return new Page(id, path, name, this, values, here(this.page)); }
}
export class Page {
  readonly id: string; readonly path: string; readonly title: string; readonly template: Template; readonly values: { [fieldId: string]: unknown }; readonly at: Error;
  constructor(id: string, path: string, name: string, template: Template, values: { [fieldId: string]: unknown }, at: Error) { this.id = id; this.path = path; this.title = name; this.template = template; this.values = values; this.at = at; }
}
/** A design that several pages can have, and that people can choose for a new one. */
export function template(id: string, label: string, body: Content, more: MorePage = {}): Template { return new Template(id, label, body, more, here(template)); }
/** A page with a design of its own. `more` names that design, for whoever makes a page like it. Left out, it is called what the page is. */
export function page(id: string, path: string, name: string, body: Content, more: MorePage & { label?: string; template?: string } = {}): Page {
  const at = here(page);
  return new Page(id, path, name, new Template(more.template ?? id, more.label ?? name, body, more, at), {}, at);
}

// ---- What Wiblet reads

/** Words that couldn’t stand where they were, so the page went on without them. With the content the project came with, that is a mistake in its code. */
interface LeftOut { says: string; fix: string; stack: string | undefined }
interface PartFields { fields: object[]; start: Body }
/** What wiblet.json could say under "parts". Two more aren’t part of it, and only for messages: `where` each ID was written, and what a page `leftOut`. */
export interface Parts { pages?: { fields: object[]; templates: object[]; start: object[] }; menus?: object[]; details?: PartFields; design?: PartFields; collections?: object[] }
export interface Site {
  parts: Parts;
  /** Prints a page that is kept in Wiblet, or anything else that was given to declare(). With 'head', what that page has in its <head>. */
  show(now: Request, occurrences: Occurrence[]): (what: Content | KeptPage | Page | Entry, part?: 'head') => string;
}

/** Everything of the site that people edit: its pages, and what is on every page. Export its `parts` from the template, and Wiblet finds the fields in them. */
export function declare(...things: (Page | Template | EntryPages | Content)[]): Site {
  const at = here(declare), fields = new Map<string, AnyField>(), menus = new Map<string, Menu>(), templates = new Map<Template, { fields: string[]; always: Set<string>; start: { [id: string]: AnyField } }>(), pages: Page[] = [], where: { id: string; stack: string | undefined }[] = [], homes = new Map<string, { home: Home; pages?: EntryPages; fields: Map<string, AnyField>; always: Set<string>; /** Where one links to the page of an entry. */ linked?: Error }>();
  const known = (f: AnyField) => {
    const had = fields.get(f.id);
    where.push({ id: f.id, stack: f.at.stack }); literal(f.id, f.start, f.at);
    if (!had) { fields.set(f.id, f); return; }
    const what = (x: AnyField) => JSON.stringify([x.part, x.kind, x.home?.id]);
    if (what(had) !== what(f)) stop(`${f.id} is ${f.part === had.part ? 'a field of two kinds' : `in ${placeOf(had)} and in ${placeOf(f)}`}.`, 'give one of them another ID. Two pages can have the same field, and it is of one kind.', f.at, had.at);
    for (const more of ['label', 'help'] as const) if (f.more[more] !== undefined && had.more[more] !== undefined && f.more[more] !== had.more[more]) stop(`${f.id} has two different ${more === 'label' ? 'labels' : 'texts as help'}: ${had.more[more]}, and ${f.more[more]}.`, 'give both the same, or write it in one place and leave it out in the other.', f.at, had.at);
    // What was said in one place holds for the other.
    fields.set(f.id, new Field<any>(had.part, f.id, had.kind, had.start ?? f.start, { ...f.more, ...had.more }, had.at, undefined, had.home));
    if (f.part !== 'pages' && f.part !== 'entries' && f.start !== undefined && had.start !== undefined && JSON.stringify(f.start) !== JSON.stringify(had.start)) stop(`${f.id} starts as two different things, and the whole site has it once.`, 'write what it starts with in one place, or use one of them in both.', f.at, had.at);
  };
  const homeOf = (home: Home) => {
    const had = homes.get(home.id) ?? { home, fields: new Map<string, AnyField>(), always: new Set<string>() };
    if (!homes.has(home.id)) { homes.set(home.id, had); where.push({ id: home.id, stack: home.at.stack }); }
    if (had.home.label !== home.label || had.home.plural !== home.plural) stop(`The collection ${home.id} has two different names: ${had.home.plural}, and ${home.plural}.`, 'write collection(…) once, and use that everywhere.', home.at, had.home.at);
    return had;
  };
  /** Every field in there, whether it would be drawn now or not. `into` is the design or the collection it belongs to. */
  const walk = (c: unknown, into: Template | Home | undefined, sometimes = false): void => {
    if (Array.isArray(c)) for (const x of c) walk(x, into, sometimes);
    else if (c instanceof Html) { if (c.broken) stop(c.broken.says, c.broken.fix, c.at); c.holes.forEach((x, n) => { const no = unfit(x, c.places[n]!, before(c.strings[n]!), c.at); if (no) stop(no.says, no.fix, no.at); if (x === address && into && !(into instanceof Template)) homeOf(into).linked ??= c.at; walk(x, into, sometimes); }); }
    else if (c instanceof When) { if (c.test instanceof Is) walk(c.test.field, into, sometimes || c.test.field.part === 'entries'); walk(c.then, into, true); walk(c.otherwise, into, true); }
    else if (c instanceof Filled) { walk(c.field, into, sometimes); walk(c.inside, into, sometimes); }
    else if (c instanceof Each) { homeOf(c.home); walk(c.inside, c.home, sometimes || !!c.more.only); walk(c.more.none, into, true); }
    else if (c instanceof Menu) {
      const had = menus.get(c.id);
      if (had && JSON.stringify([had.label, had.start]) !== JSON.stringify([c.label, c.start])) stop(`There are two menus with the ID ${c.id}.`, 'give one of them another ID, or use one menu in both places.', c.at, had.at);
      if (!had) { menus.set(c.id, c); where.push({ id: c.id, stack: c.at.stack }); for (const { label } of c.start) literal(`A link of the menu ${c.id}`, label, c.at); }
    } else if (c instanceof Field && c.at !== title.at) {
      known(c);
      if (c.part === 'entries') {
        const its = homeOf(c.home!);
        where.push({ id: `${c.home!.id} ${c.id}`, stack: c.at.stack });
        if (into === undefined || into instanceof Template || into.id !== c.home!.id) stop(`${c.id} is a field of ${c.home!.plural}, and nothing here says of which one.`, `write it in the pages of ${c.home!.plural}, or in what each(…) prints for them.`, c.at);
        its.fields.set(c.id, fields.get(c.id)!);
        if (!sometimes) its.always.add(c.id);
        return;
      }
      if (c.part !== 'pages') return;
      if (into && !(into instanceof Template)) stop(`${c.id} is a field of pages, and this is what one of ${into.plural} looks like.`, `write what the entry has with the collection: ${into.id.replace(/-(.)/g, (_, x: string) => x.toUpperCase())}.${c.kind.type === 'long-text' ? 'longText' : 'text'}('${c.id}').`, c.at);
      if (!into) stop(`${c.id} is a field of pages, and this isn’t on one.`, `write it in a page. What the whole site has once is details.${c.kind.type === 'long-text' ? 'longText' : 'text'}('${c.id}', …).`, c.at);
      const t = templates.get(into)!, had = t.start[c.id];
      if (!t.fields.includes(c.id)) t.fields.push(c.id);
      if (!sometimes) t.always.add(c.id);
      if (c.start === undefined) return;
      if (had && JSON.stringify(had.start) !== JSON.stringify(c.start)) stop(`${c.id} starts as two different things on one page.`, 'give one of them another ID, or write what it starts with once.', c.at, had.at);
      t.start[c.id] ??= c;
    }
  };
  const design_ = (t: Template) => { if (templates.has(t)) return; templates.set(t, { fields: [], always: new Set(), start: Object.create(null) }); where.push({ id: t.id, stack: t.at.stack }); walk(t.body, t); walk(t.more.head, t); };
  for (const thing of things) if (thing instanceof Page) { design_(thing.template); pages.push(thing); where.push({ id: thing.id, stack: thing.at.stack }); literal(`The name of ${thing.id}`, thing.title, thing.at);
    // Each value of a page by both IDs, so that a message finds the line it was written on.
    for (const [id, f] of Object.entries(templates.get(thing.template)!.start)) where.push({ id: `${thing.id} ${id}`, stack: f.at.stack });
    for (const [id, value] of Object.entries(thing.values)) { where.push({ id: `${thing.id} ${id}`, stack: thing.at.stack }); literal(id, value, thing.at); }
  } else if (thing instanceof Template) design_(thing); else if (thing instanceof EntryPages) {
    const its = homeOf(thing.home);
    if (its.pages) stop(`${thing.home.plural} have two pages each.`, 'write pages(…) once for a collection.', thing.at, its.pages.at);
    its.pages = thing; where.push({ id: thing.home.id, stack: thing.at.stack });
    if (thing.more.address !== undefined && !((thing.more.address as unknown) instanceof Field)) stop(`The addresses of ${thing.home.plural} are to be made from ${JSON.stringify(thing.more.address)}, which isn’t a field.`, `write the field: { address: ….text('${String(thing.more.address)}') }.`, thing.at);
    walk(thing.body, thing.home); walk(thing.more.head, thing.home); walk(thing.more.address, thing.home);
  } else if (thing instanceof Field && thing.part === 'entries') walk(thing, thing.home, true); // Asked for, and printed nowhere.
  else walk(thing, undefined);
  for (const { home, pages: own, linked } of homes.values()) if (linked && !own) stop(`An address of ${home.plural} stands here, and they have no pages of their own.`, 'write pages(…) for them and give that to declare() too, or take the link out.', linked);

  const of = (part: Part): AnyField[] => [...fields.values()].filter(f => f.part === part), named = ({ label, help }: More, or: string) => ({ label: label ?? or, ...(help === undefined ? {} : { help }) });
  const field = ({ id, kind, more }: AnyField) => ({ id, ...named(more, labelOf(id)), ...kind });
  const parts: Parts = {}, both = (part: 'details' | 'design') => { const own = of(part); if (own.length) parts[part] = { fields: own.map(field), start: Object.fromEntries(own.filter(f => f.start !== undefined).map(f => [f.id, f.start])) }; };
  if (templates.size) parts.pages = {
    fields: of('pages').map(field),
    // One that is only drawn under some condition can’t be missed on a page where the condition doesn’t hold.
    templates: [...templates].map(([t, has]) => { const sometimes = has.fields.filter(f => !has.always.has(f)); return { id: t.id, ...named({ ...t.more, label: t.label }, t.id), fields: has.fields, ...(sometimes.length ? { sometimes } : {}) }; }),
    start: pages.map(p => ({ id: p.id, path: p.path, title: p.title, template: p.template.id, values: { ...Object.fromEntries(Object.entries(templates.get(p.template)!.start).map(([id, f]) => [id, f.start])), ...p.values } })),
  };
  if (menus.size) parts.menus = [...menus.values()].map(({ id, label, start }) => ({ id, label, start }));
  both('details'); both('design');
  if (homes.size) parts.collections = [...homes.values()].map(({ home: { id, label, plural }, pages: own, fields: has, always }) => { const sometimes = [...has.keys()].filter(f => !always.has(f)); return { id, label, plural, ...(own ? { path: own.path, ...(own.more.address ? { address: own.more.address.id } : {}) } : {}),
    fields: [...has.values()].map(f => ({ id: f.id, label: f.more.label ?? labelOf(f.id), type: f.kind.type, ...(f.kind.target === undefined ? {} : { target: f.kind.target }), ...(f.start === undefined ? {} : { sample: f.start }) })), ...(sometimes.length ? { sometimes } : {}) }; });
  const leftOut: LeftOut[] = [];
  Object.defineProperties(parts, { where: { value: where }, leftOut: { value: leftOut } });

  const bodies = new Map([...templates.keys()].map(t => [t.id, t]));
  return { parts, show: (request, occurrences) => {
    if (!request.site) stop('Wiblet doesn’t know what people edit here, so it gave the page nothing of it.', 'export it from the template’s own file: export const { parts } = declare(…).', at);
    const d: Drawing = { leftOut, now: { ...request, occurrences }, at, asks: id => { const its = homes.get(id); return its && [...its.fields.keys()]; }, knows: c => c instanceof Menu ? menus.has(c.id) : c.at === title.at || fields.get(c.id)?.part === c.part, label: f => fields.get(f.id)?.more.label ?? f.more.label ?? labelOf(f.id) };
    if (request.entry) d.now.entry = readable(request.entry, request.entry.collection, d);
    const entered = (c: unknown): c is Entry & { collection: string } => typeof c === 'object' && c !== null && 'collection' in c && 'titleField' in c && 'values' in c;
    const kept = (c: unknown): c is KeptPage => typeof c === 'object' && c !== null && !(c instanceof Page) && 'template' in c && 'values' in c;
    return (c, part) => {
      if (entered(c)) { const own = homes.get(c.collection)?.pages; return print(part ? own?.more.head : own?.body, d, { is: 'text' }); }
      const t = c instanceof Page ? c.template : kept(c) ? bodies.get(c.template) : undefined;
      return c instanceof Page || kept(c) ? print(part ? t?.more.head : t?.body, d, { is: 'text' }) : print(c as Content, d, { is: c instanceof Html && c.style ? 'style' : 'text' });
    };
  } };
}
/** Words that a field starts with are letters, so HTML in them would be read as it is written. */
function literal(id: string, value: unknown, at: Error): void {
  if (value && typeof value === 'object' && 'alt' in value) literal(`The description of ${id}`, value.alt, at);
  const found = typeof value === 'string' ? /&(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos|nbsp|[mn]dash|hellip|copy|reg|trade|[lrsb][sad]quo|bull|middot|sbquo|shy|sect|para|minus|check|e[nm]sp|thinsp|zwn?j|[lrudh]arr|times|deg|euro|pound|cent|yen|frac\d\d|[a-z](acute|grave|circ|uml|tilde|cedil|ring|slash)|(ae|sz|oe)lig);|<\/?(a|b|br|em|i|p|small|span|strong|sup|u)(\s[^>]*)?\/?>/i.exec(value)?.[0] : undefined;
  if (found) stop(`${id} starts with ${found}, and visitors would read those letters.`, found.startsWith('&') ? 'write the character itself: & for &amp;, — for &mdash;, and \\u00a0 for &nbsp;.' : 'a field holds plain words. Leave bold words and links in the code, with a field for the words before, in and after them, or use longText for new lines.', at);
}

// ---- Drawing

/**
 * Where a hole is. `alone` when it is all that its element holds, which can then be the part that people press. Of an attribute with
 * several, `lead` is how much is before the first, and `tail` how much is after the last, so that it can be looked at as a whole.
 */
type Place = { is: 'text'; alone?: boolean } | { is: 'tag' } | { is: 'value'; link: boolean; style: boolean; lead?: number; tail?: number } | { is: 'words' } | { is: 'style' };
interface Drawing { now: Now; /** The html`…` that is being printed, for a message about what is in it. */ at: Error; /** Whether a style left out something, so that what the site came with stands there. */ dropped?: boolean; leftOut: LeftOut[]; knows(c: AnyField | Menu): boolean; /** The fields of a collection that the code asks for. */ asks(collection: string): string[] | undefined; label(f: AnyField): string }

export class Html extends Piece {
  readonly strings: readonly string[]; readonly holes: Content[]; readonly places: Place[]; readonly style: boolean;
  /** Why it can’t be read. When the template loads that stops it, and one that a function makes while a page is drawn is left out. */
  readonly broken: Unfit | undefined;
  constructor(strings: readonly string[], holes: Content[], style: boolean, at: Error) { super(at); this.strings = strings; this.holes = holes; this.style = style; let broken: Unfit | undefined, places: Place[] = [];
    try { places = placed(strings, style, at); } catch (error) { const { message, fix } = error as Error & { fix?: string }; if (!fix) throw error; broken = { says: message, fix, at }; }
    this.places = places; this.broken = broken;
  }
}
/** The end of what stands before a hole, for a message. */
const ending = (s: string) => s.replace(/\s+/g, ' ').trimStart().slice(-40), before = (s: string) => `${ending(s)}${'${…}'}`;
/** HTML with what people can edit in it. Quotes round every attribute that holds something. */
export function html(strings: TemplateStringsArray, ...holes: Content[]): Html { return new Html(strings, holes, false, here(html)); }
/** The same for styles, which have no marks and take only plain values: css`:root{--accent:${design.colour('accent', '#7a3b1d')}}`. */
export function css(strings: TemplateStringsArray, ...holes: Content[]): Html { return new Html(strings, holes, true, here(css)); }

interface Unfit { says: string; fix: string; at: Error }
/** What can’t stand in a place, also in the part of a when() that isn’t drawn now. When the template loads that stops it. A page that is drawn goes on without. */
function unfit(c: unknown, place: Place, near: string, at: Error): Unfit | undefined {
  const no = (says: string, fix: string, where = at): Unfit => ({ says, fix, at: where }), first = (...all: unknown[]) => { for (const x of all) { const found = unfit(x, place, near, at); if (found) return found; } return undefined; };
  if (Array.isArray(c)) return first(...c);
  if (c instanceof When) return first(c.then, c.otherwise);
  if (c instanceof Filled) return first(c.field, c.inside);
  if (c instanceof Each) return first(c.inside, c.more.none);
  if (typeof c === 'string') return !c ? undefined : place.is === 'tag' ? no(`“${c.trim().slice(0, 40)}” stands between the attributes of a tag, at ${near}.`, 'write raw(…) round it, if you wrote it yourself.') : inStyle(place) && !styled(c) ? no(`“${c.trim().slice(0, 40)}” has more in it than a value of a style, at ${near}.`, 'write raw(…) round styles of your own.') : undefined;
  if (c instanceof Menu) return c.draw === links_ && place.is !== 'text' ? no(`The menu ${c.id} stands in a tag, a title or a style, at ${near}.`, 'its links are HTML. Put it between tags, or say with as(links => …) which words to print.') : undefined;
  if (c instanceof Field) return place.is === 'tag' ? no(`${c.id} stands between the attributes of a tag, at ${near}.`, 'put it in one, with quotes: class="${…}". For an attribute that is there only sometimes, use when(…, raw(\' hidden\')).')
    : inStyle(place) && !c.draw && c.kind.type !== 'image' && typeof c.start === 'string' && c.start && !styled(c.start) ? no(`${c.id} starts with “${c.start.slice(0, 40)}”, which has more in it than a value of a style.`, 'a style takes letters, numbers and # % . , + - from a field. Make it an option, and print what each means with as(value => raw(…)).', c.at) : undefined;
  if (c instanceof Html && c.broken) return c.broken;
  if (!(c instanceof Html) || c.style && place.is === 'style' || !c.style && place.is === 'text') return undefined;
  if (c.style) return no(`css\`…\` stands outside a style, at ${near}.`, 'put it between <style> and </style>.');
  return place.is === 'style' ? no(`html\`…\` stands in a style, at ${near}.`, 'use css`…` there.') : no(`html\`…\` stands in an attribute or a title, at ${near}.`, 'only words can stand there. Write several one after the other, or in a list: [title, \' | \', name].');
}

const inStyle = (place: Place) => place.is === 'style' || place.is === 'value' && place.style;
/** What a hole brings to the name of an attribute, such as data-${raw('x')}="…". */
const UNKNOWN = '\0';
const VOID = /^(area|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
/** Reads the HTML round the holes once, when the template loads. */
function placed(strings: readonly string[], style: boolean, at: Error): Place[] {
  if (style) return strings.slice(1).map(() => ({ is: 'style' }));
  const places: Place[] = [];
  let inside: 'text' | 'tag' | 'value' | 'words' | 'comment' = 'text', name = '', closing = false, naming = false, quote = '', until = '', attribute = '', from = 0, last: { tail?: number } | undefined, opened = false;
  strings.forEach((s, n) => {
    let edge = false; // Whether it ends in the name of a tag.
    for (let i = 0; i < s.length;) {
      if (inside === 'text') {
        const tag = /<(?:!--|(\/?)([a-z!][^\s/>]*)|\/[^a-z]|\?)/iy, next = s.indexOf('<', i);
        if (s.slice(i, next < 0 ? undefined : next).trim()) opened = false;
        if (next < 0) break;
        tag.lastIndex = next; opened = false;
        const found = tag.exec(s);
        i = !found ? next + 1 : found[2] || found[0] === '<!--' ? tag.lastIndex : next + 2; edge = i === s.length;
        if (found) { inside = found[2] === undefined || found[2].startsWith('!') ? 'comment' : 'tag'; until = found[0] === '<!--' ? '-->' : '>'; closing = found[1] === '/'; name = found[2]?.toLowerCase() ?? ''; attribute = ''; }
      } else if (inside === 'comment') { const end = s.indexOf(until, i); if (end < 0) break; i = end + until.length; inside = 'text'; }
      else if (inside === 'words') { const end = new RegExp(`</${name}(?=[\\s/>])`, 'i').exec(s.slice(i)); if (!end) break; i += end.index + end[0].length; inside = 'tag'; closing = true; }
      else if (inside === 'value') { const end = s.indexOf(quote, i); if (end < 0) break; if (last) last.tail = end; last = undefined; i = end + 1; inside = 'tag'; attribute = ''; }
      else { // In a tag.
        const c = s[i++]!;
        if (naming && /[\s/>]/.test(c)) { naming = false; attribute = ''; } // A hole right after the name of a tag can be more of that name, as in <h${raw('2')}>.
        if (c === '>') { inside = !closing && /^(style|title|textarea|script)$/.test(name) ? 'words' : 'text'; opened = !closing && !VOID.test(name) && !attribute.endsWith('/'); }
        else if (naming && /[="']/.test(c) || c === '=' && (/^\/*$/.test(attribute) || attribute.includes(UNKNOWN) && !/^\/*(data|aria)-/i.test(attribute))) stop(`An attribute of <${name}> has no name that can be read before the page is drawn: ${ending(s.slice(0, i))}.`, 'write name="…". Only the end of a data- or aria- name can come from raw(…).', at);
        else if ((c === '"' || c === "'") && /^[^=]+=$/.test(attribute)) { inside = 'value'; quote = c; from = i; }
        else if (/\s/.test(c)) { if (/=./.test(attribute) || attribute.endsWith(UNKNOWN) || /\S/.test(s.slice(i).charAt(0)) && !/^\s*=/.test(s.slice(i)) && !attribute.endsWith('=')) attribute = ''; }
        else if (naming) continue;
        else if (c !== '/' || attribute.includes('=')) attribute += c;
        else attribute = '/';
      }
    }
    if (inside === 'text' && /<\/?$/.test(s)) stop(`A < stands right before something else: ${before(s)}.`, 'write &lt; where people read a <. A tag’s name is written out, or its first letter is: <h${raw(\'2\')}>.', at);
    if (n === strings.length - 1) return inside === 'text' ? undefined : stop(`An html\`…\` ends in the middle of ${inside === 'comment' ? 'a comment' : inside === 'words' ? `<${name}>` : 'a tag'}: ${ending(s)}.`, 'close it in the same html`…`.', at);
    const attr = attribute.replace(/=.*$/s, '').replace(/^\/+/, '').toLowerCase(), near = before(s);
    if (inside === 'text') { places.push({ is: 'text', alone: opened && /^\s*<\//.test(strings[n + 1]!) }); opened = false; }
    else if (inside === 'comment') stop(`Something stands in a comment of the page, where nobody would see it: ${near}.`, 'take it out of the comment.', at);
    else if (inside === 'words') { if (name === 'script') stop(`Something stands in a script, and pages can’t have any: ${near}.`, 'take the script out.', at); places.push({ is: name === 'style' ? 'style' : 'words' }); }
    else if (inside === 'value') {
      if (attr.startsWith('on') || attr === 'srcdoc') stop(`Something stands in ${attr}, which is ${attr === 'srcdoc' ? 'a page' : 'a script'}: ${near}.`, 'take it out. Pages can’t have scripts or frames.', at);
      const place: Place = { is: 'value', style: attr === 'style', link: /^(set|animate)/.test(name) && /^(to|from|by|values)$/.test(attr) || /^(href|src|action|formaction|xlink:href|poster|srcset|data|ping|background)$/.test(attr), ...(last ? {} : { lead: s.length - from }) };
      places.push(place); last = place;
    } else { if (attribute.includes('=')) stop(`${attr.replaceAll(UNKNOWN, '…')} has no quotes round what stands in it: ${near}.`, `write ${attr.replaceAll(UNKNOWN, '…')}="\${…}".`, at); places.push({ is: 'tag' }); naming ||= edge; attribute += UNKNOWN; }
  });
  return places;
}

/** What a value may bring into a style: a colour, a number, a word or two. Nothing that could end it, begin another or fetch something, whatever stands beside it. */
const styled = (value: unknown) => { const s = String(value ?? ''); return /^[\w\s#%.,+-]*$/.test(s) ? s : ''; };
/** Whether a whole address, as a browser reads it, would run something. */
const runs = (address: string) => /^(javascript:|vbscript:|data:(?!image\/|font\/|,))/i.test(address.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|colon|tab|newline));?/gi, (_, ten, six, named) => ten ? String.fromCodePoint(Math.min(+ten, 0x10ffff)) : six ? String.fromCodePoint(Math.min(parseInt(six, 16), 0x10ffff)) : { amp: '&', colon: ':' }[String(named).toLowerCase()] ?? '').replace(/[\s\p{C}]/gu, ''));

const linksOf = (m: Menu, { site }: Request) => Object.hasOwn(site.menus, m.id) ? site.menus[m.id] : undefined;
/** Of a field: whether this person may see it, what is in it and whose it is. */
function valueOf(f: AnyField, { page: own, site, entry }: Request): { has: boolean; value: unknown; entry: string } {
  if (f.part === 'entries') { const its = entry?.collection === f.home!.id ? entry : undefined, real = its && (REAL.get(its.values) ?? its.values), has = !!real && Object.hasOwn(real, f.id); return { has, value: has ? real[f.id] : undefined, entry: its?.id ?? '' }; }
  if (entry && f.at === title.at) return { has: true, value: entry.title, entry: entry.id };
  const body: Body = f.part !== 'pages' ? site[f.part] : !own ? {} : f.at === title.at ? { [title.id]: own.title } : own.values;
  const has = Object.hasOwn(body, f.id);
  return { has, value: has ? body[f.id] : undefined, entry: f.part === 'pages' ? own?.id ?? '' : `site_${f.part}` };
}
/** One that is made while a page is drawn, or never declared, is refused wherever it stands. Wiblet has no words for it. */
function known(c: AnyField | Menu, d: Drawing): void {
  if (!d.knows(c)) stop(`${c.id} is ${c instanceof Menu ? 'a menu' : 'a field'} that Wiblet doesn’t know of, because it is made while a page is drawn, or never given to declare().`, 'write it in the html`…` of the page itself, or in its head: page(…, { head: html`…` }). For one that shows only sometimes, use when(…). Then give the page to declare().', c.at);
}
/** What each of these values is really of: what this person may see. */
const REAL = new WeakMap<Body, Body>();
/** An entry as the project’s own functions read it. A field that nobody filled in is null, as in a release, and so is one that this person can’t see. */
function readable<E extends Entry>(entry: E, collection: string, d: Drawing): E {
  // What isn’t here goes on to the entry itself, where `wiblet check` tells of a field that the code never asks for.
  const values = Object.assign(Object.create(entry.values) as Body, Object.fromEntries((d.asks(collection) ?? []).map(id => [id, null])), entry.values);
  REAL.set(values, entry.values);
  return { ...entry, values };
}
function print(c: Content, d: Drawing, place: Place): string {
  const { now } = d, preview = now.purpose === 'preview';
  if (c === null || c === undefined || typeof c === 'boolean') return '';
  if (Array.isArray(c)) return c.map(x => print(x, d, place.is === 'text' ? { is: 'text' } : place)).join('');
  if (typeof c === 'function') return print(c(now), d, place);
  if (c instanceof Raw) return c.markup;
  if (c instanceof When) { if (c.test instanceof Is) known(c.test.field, d); return print((c.test instanceof Is ? valueOf(c.test.field, now).value === c.test.value : c.test(now)) ? c.then : c.otherwise, d, place); }
  if (c instanceof Filled) {
    known(c.field, d);
    if (c.field instanceof Menu) return isEmpty(linksOf(c.field, now)) ? '' : print(c.inside, d, place);
    const { has, value } = valueOf(c.field, now);
    return has && (preview || !isEmpty(value)) ? print(c.inside, d, place) : '';
  }
  if (c instanceof Each) {
    const those = (now.site.collections?.[c.home.id]?.entries ?? []).map(e => readable(e, c.home.id, d)).filter(e => !c.more.only || c.more.only({ ...e }, now));
    if (c.more.sort) those.sort(c.more.sort);
    if (c.more.first !== undefined) those.splice(c.more.first);
    if (!those.length) return print(c.more.none, d, place);
    const out = those.map(e => { d.now = { ...now, entry: { ...e, collection: c.home.id } }; return print(c.inside, d, place); }).join('');
    d.now = now;
    return out;
  }
  if (c instanceof Html) {
    const no = unfit(c, place, 'a function', d.at); // One that a function gave wasn’t there to look at before.
    if (no) return leave(d, no);
    const { at } = d; d.at = c.at;
    let out = c.strings[0]!, from = 0;
    c.holes.forEach((hole, n) => {
      const p = c.places[n]!, next = c.strings[n + 1]!;
      if (p.is === 'value' && p.lead !== undefined) from = out.length - p.lead;
      if (p.is === 'text' && p.alone) out = marked(out, hole, d); else out += print(hole, d, p);
      // Several pieces can make one address, so it is looked at whole.
      if (p.is === 'value' && p.link && p.tail !== undefined && runs(out.slice(from) + next.slice(0, p.tail))) out = out.slice(0, from) + next.slice(p.tail);
      else out += next;
    });
    d.at = at;
    return out;
  }
  if (c instanceof Field || c instanceof Menu) {
    // Between other words it gets an element of its own, for visitors too, so that a page is the same for both. A picture is one already.
    if (place.is === 'text') {
      const { words, mark } = field(c, d, place), picture = c instanceof Field && (c.kind.type === 'image' || c.kind.type === 'document') && !c.draw;
      if (words === undefined || picture && !words) return '';
      if (picture && /^<(img|a) /.test(words)) return words.replace(/ /, () => `${mark} `);
      // A film is a block, and a <span> by itself isn’t one.
      return c instanceof Field && c.kind.type === 'video' && !c.draw ? `<span${mark} style="display:block">${words}</span>` : `<span${mark}>${words}</span>`;
    }
    const no = unfit(c, place, 'a function', d.at);
    return no ? leave(d, no) : field(c, d, place).words ?? '';
  }
  if (typeof c === 'object') return stop(`${Object.prototype.toString.call(c).slice(8, -1)} isn’t something a page can hold.`, 'give it html`…`, a field or words.', d.at);
  const words = String(c);
  const no = unfit(words, place, 'a function', d.at);
  return no ? leave(d, no) : text_(words);
}
/** It can be what someone typed, or come of it, and that never stops a page. `wiblet check` tells the project of its own. */
function leave(d: Drawing, { says, fix, at }: Unfit): string { d.dropped = true; if (d.leftOut.length < 20) d.leftOut.push({ says, fix, stack: at.stack }); return ''; }
/** One that is all its element holds is marked on that element, so the page needs nothing more. */
function marked(out: string, hole: Content, d: Drawing): string {
  if (!(hole instanceof Field || hole instanceof Menu)) return out + print(hole, d, { is: 'text' });
  const { words, mark } = field(hole, d, { is: 'text' }), end = out.lastIndexOf('>');
  return words === undefined ? out : out.slice(0, end) + mark + out.slice(end) + words;
}
/** What a field or a menu prints here, and the mark for the element round it. No words at all for one that this person can’t see. */
function field(c: AnyField | Menu, d: Drawing, place: Place): { words: string | undefined; mark: string } {
  known(c, d);
  const { now } = d, preview = now.purpose === 'preview', nothing = { words: undefined, mark: '' };
  const mark = (slot: string, entry: string, fieldId: string) => {
    if (!preview || place.is !== 'text') return '';
    let id = `${slot}:${entry}`;
    for (let n = 2; now.occurrences.some(o => o.id === id); n++) id = `${slot}-${n}:${entry}`;
    now.occurrences.push({ id, fieldIds: [fieldId] });
    return ` data-wb-occurrence="${text_(id)}"`;
  };
  if (c instanceof Menu) {
    const links = linksOf(c, now);
    return links ? { mark: mark('menu', `menu_${c.id}`, 'menu_items'), words: print(c.draw(links, now), d, place.is === 'text' ? { is: 'text' } : place) } : nothing;
  }
  const { has, value, entry } = valueOf(c, now);
  // A style has to say something, so it goes on as the site came until someone sets it.
  if (place.is === 'style') {
    const start = c.part === 'entries' ? undefined : c.start, said = (v: unknown) => isEmpty(v) ? '' : print(c.draw ? c.draw(v, now) : c.kind.type === 'image' ? raw(usual(c, v, now, place)) : String(v), d, place);
    const before = d.dropped; d.dropped = false; // One can be printed inside another.
    let words = said(value);
    if (isEmpty(value) || d.dropped || !words && !c.draw) words = said(start) || (c.draw ? '' : 'inherit');
    d.dropped = before ?? false;
    return { words, mark: '' };
  }
  if (!has) return nothing;
  const tag = mark(c.at === title.at ? 'page-title' : c.id, entry, c.at === title.at && now.entry ? now.entry.titleField : c.id);
  if (isEmpty(value)) { const label = d.label(c); return { words: preview && place.is === 'text' ? `No ${text_(/^.[A-Z]/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1))} yet` : '', mark: tag }; }
  return { words: c.draw ? print(c.draw(value, now), d, place) : usual(c, value, now, place), mark: tag };
}
/** How each kind is printed where the page doesn’t say. */
function usual(c: AnyField, value: unknown, { look, purpose }: Now, place: Place): string {
  const missing = (words: string) => purpose === 'preview' && place.is === 'text' ? text_(words) : '', put = (words: string) => text_(place.is === 'value' && place.style ? styled(words) : words);
  if (c.kind.type === 'image') {
    const { asset, alt, crop } = value as Picture, found = asset ? look(c.id, asset) : 'No picture yet', point = crop && `${Number(crop.x)}% ${Number(crop.y)}%`;
    if (typeof found === 'string' || !found.src) return missing(typeof found === 'string' ? found : 'Can’t show this picture');
    return place.is === 'text' ? `<img src="${text_(found.src)}" alt="${text_(alt)}"${c.more.attributes ? ` ${c.more.attributes}` : ''}${crop ? ` style="object-position:${point};transform-origin:${point};transform:scale(${Number(crop.zoom) / 100})"` : ''}>` : text_(found.src);
  }
  if (c.kind.type === 'document') {
    const { file, words } = value as Document, found = file ? look(c.id, file) : 'No document yet';
    if (typeof found === 'string' || !found.src) return missing(typeof found === 'string' ? found : 'Can’t show this document');
    return place.is !== 'text' ? place.is === 'value' && place.link ? text_(found.src) : put(words || found.label) : `<a href="${text_(found.src)}"${c.more.attributes ? ` ${c.more.attributes}` : ''}>${text_(words || found.label)}${found.about ? ` (${text_(found.about)})` : ''}</a>`;
  }
  if (c.kind.type === 'video') return place.is === 'text' ? look.film?.(value) ?? '' : put((value as Film).title);
  if (c.kind.type === 'choice') { const found = look(c.id, String(value)); return typeof found === 'string' ? missing(found) : put(found.label); }
  if (c.kind.type === 'option' && (place.is === 'text' || place.is === 'words')) return text_(c.kind.of?.find(o => o.value === value)?.label ?? value);
  const words = put(String(value));
  return c.kind.type === 'long-text' && place.is === 'text' ? words.replace(/\r?\n/g, '<br>') : words;
}
