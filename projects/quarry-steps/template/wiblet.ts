/**
 * Fields written where a page uses them. One line names a field, prints what people wrote in it and lets them press it on the page:
 *
 *     html`<h1>${text('lead', 'Mind the last step.')}</h1>`
 *
 * There is no published package to import this from yet, so the project keeps its own copy, like contract.ts. Copy both, and don’t
 * change them. Everything a page can hold is made once, when the template loads, so Wiblet finds a field that isn’t drawn today too.
 * docs/editable-pages.md in Wiblet’s repository has the steps, and docs/architecture/01c-fields-in-code.md the reasons.
 */
import type { Body, KeptPage, MenuLink, Occurrence, Request } from './contract.ts';

/** What a function in a page gets: the request, and the marks of this drawing, for what the project marks itself. */
export interface Now extends Request { occurrences: Occurrence[] }
/** What can stand in html`…`. Words are made safe. HTML from elsewhere has to say so, with raw(). */
export type Content = string | number | boolean | null | undefined | Html | Raw | Field | Menu | Filled | When | Content[] | ((now: Now) => Content);
export interface More { label?: string; help?: string }
export interface Picture { asset: string; alt?: string; crop?: { x: number; y: number; zoom: number } }
type Part = 'pages' | 'details' | 'design';
interface Kind { type: string; of?: { value: string; label: string }[]; records?: string }

const text_ = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || Array.isArray(value) && !value.length;
/** Where something was written, for a message about it. */
function here(made: Function): Error { const at = new Error('here'); (Error as { captureStackTrace?: (at: Error, made: Function) => void }).captureStackTrace?.(at, made); return at; }
/** Stops with a message that leads to where it was written. `cause` is another place that it is about. */
function stop(says: string, fix: string, at: Error, cause?: Error): never { throw Object.assign(new Error(says, cause && { cause }), { fix, stack: at.stack }); }

/** HTML of the project’s own, taken as it is. Never give it what someone typed. */
export class Raw { readonly markup: string; constructor(markup: string) { this.markup = markup; } }
export const raw = (markup: string): Raw => new Raw(markup);

/** One field. What is under `part`, `id` and `kind` is what Wiblet keeps, and the rest is how this place prints it. */
export class Field {
  readonly part: Part; readonly id: string; readonly kind: Kind; readonly start: unknown; readonly more: More; readonly at: Error;
  readonly draw: ((value: any, now: Now) => Content) | undefined;
  constructor(part: Part, id: string, kind: Kind, start: unknown, more: More, at: Error, draw?: (value: any, now: Now) => Content) { this.part = part; this.id = id; this.kind = kind; this.start = start; this.more = more; this.at = at; this.draw = draw; }
  /** The same field, printed by you. It is asked only when there is something in it. */
  as(draw: (value: any, now: Now) => Content): Field { return new Field(this.part, this.id, this.kind, this.start, this.more, this.at, draw); }
  /** Something round it that visitors get only when there is something in it. An editor always gets it, to fill it in. */
  unlessEmpty(round: (field: Field) => Content): Filled { return new Filled(this, round(this)); }
  /** For when(): whether this is what people chose. */
  is(value: string): Is { return new Is(this, value); }
}
export class Is { readonly field: Field; readonly value: string; constructor(field: Field, value: string) { this.field = field; this.value = value; } }
export class Filled { readonly field: Field | Menu; readonly inside: Content; constructor(field: Field | Menu, inside: Content) { this.field = field; this.inside = inside; } }
export class When {
  readonly test: Is | ((now: Now) => unknown); readonly then: Content; readonly otherwise: Content;
  constructor(test: Is | ((now: Now) => unknown), then: Content, otherwise: Content) { this.test = test; this.then = then; this.otherwise = otherwise; }
}
/** One or the other. Both are read when the template loads, so the fields in the one that isn’t drawn today are known too. */
export const when = (test: Is | ((now: Now) => unknown), then: Content, otherwise?: Content): When => new When(test, then, otherwise);

/** `Opening hours` for `opening-hours` and `openingHours`. */
const labelOf = (id: string) => { const words = id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim().toLowerCase(); return words.charAt(0).toUpperCase() + words.slice(1); };
function kinds(part: Part) {
  const make = (made: Function, id: string, kind: Kind, start: unknown, more: More = {}) => new Field(part, id, kind, start, more, here(made));
  return {
    /** One line. */
    text: function text(id: string, start?: string, more?: More): Field { return make(text, id, { type: 'text' }, start, more); },
    /** Several lines. Each new line is a <br>, unless `as` prints it otherwise. */
    longText: function longText(id: string, start?: string, more?: More): Field { return make(longText, id, { type: 'long-text' }, start, more); },
    /** As 2027-03-06, unless `as` prints it otherwise. */
    date: function date(id: string, start?: string, more?: More): Field { return make(date, id, { type: 'date' }, start, more); },
    /** `asset` is the ID of one under "pictures" in wiblet.json. */
    picture: function picture(id: string, start?: Picture, more?: More): Field { return make(picture, id, { type: 'image' }, start, more); },
    colour: function colour(id: string, start?: string, more?: More): Field { return make(colour, id, { type: 'colour' }, start, more); },
    /** One of a few, each with what to call it: { round: 'Round corners', square: 'Square corners' }. */
    option: function option(id: string, of: { [value: string]: string }, start?: string, more?: More): Field { return make(option, id, { type: 'option', of: Object.entries(of).map(([value, label]) => ({ value, label })) }, start, more); },
    /** One of a list under "records" in wiblet.json. */
    choice: function choice(id: string, records: string, start?: string, more?: More): Field { return make(choice, id, { type: 'choice', records }, start, more); },
  };
}
/** Fields of a page. Each page has its own words under the same ID. */
export const { text, longText, date, picture, colour, option, choice } = kinds('pages');
/** Kept once for the whole site, such as a phone number: details.text('phone', '01632 960 077'). */
export const details = kinds('details');
/** Settings of the site’s styles: design.colour('accent', '#7a3b1d'). */
export const design = kinds('design');
/** The page’s own title. Every page has one. */
export const title: Field = new Field('pages', 'page_title', { type: 'text' }, undefined, { label: 'Title' }, new Error('here'));

/** A link of a menu: a page of page(), or a label with an address. */
export type Item = Page | { label: string; entry: Page | string } | { label: string; href: string };
export class Menu {
  readonly id: string; readonly label: string; readonly start: ({ label: string; entry: string } | { label: string; href: string })[]; readonly at: Error;
  readonly draw: (links: MenuLink[], now: Now) => Content;
  constructor(id: string, label: string, start: Menu['start'], at: Error, draw: Menu['draw']) { this.id = id; this.label = label; this.start = start; this.at = at; this.draw = draw; }
  /** The same menu, printed by you. */
  as(draw: (links: MenuLink[], now: Now) => Content): Menu { return new Menu(this.id, this.label, this.start, this.at, draw); }
  /** Something round it that is there only when the menu has anything in it. */
  unlessEmpty(round: (menu: Menu) => Content): Filled { return new Filled(this, round(this)); }
}
/** A menu that people change. It prints a link for each item, and marks the page that is open with aria-current. */
export function menu(id: string, label: string, items: Item[]): Menu {
  const start = items.map(i => i instanceof Page ? { label: i.title, entry: i.id } : 'entry' in i ? { label: i.label, entry: typeof i.entry === 'string' ? i.entry : i.entry.id } : { label: i.label, href: i.href });
  return new Menu(id, label, start, here(menu), links => links.map(l => html`<a href="${l.href}"${l.here && raw(' aria-current="page"')}>${l.label}</a>`));
}

// ---- Pages

export class Template {
  readonly id: string; readonly label: string; readonly body: Content; readonly more: More; readonly at: Error;
  constructor(id: string, label: string, body: Content, more: More, at: Error) { this.id = id; this.label = label; this.body = body; this.more = more; this.at = at; }
  /** A page there is from the start. `values` are its words, by the ID of the field. */
  page(id: string, path: string, name: string, values: { [fieldId: string]: unknown } = {}): Page { return new Page(id, path, name, this, values, here(this.page)); }
}
export class Page {
  readonly id: string; readonly path: string; readonly title: string; readonly template: Template; readonly values: { [fieldId: string]: unknown }; readonly at: Error;
  constructor(id: string, path: string, name: string, template: Template, values: { [fieldId: string]: unknown }, at: Error) { this.id = id; this.path = path; this.title = name; this.template = template; this.values = values; this.at = at; }
}
/** A design that several pages can have, and that people can choose for a new one. */
export function template(id: string, label: string, body: Content, more: More = {}): Template { return new Template(id, label, body, more, here(template)); }
/** A page with a design of its own. `more` names that design, for whoever makes a page like it. Left out, it is called what the page is. */
export function page(id: string, path: string, name: string, body: Content, more: More & { template?: string } = {}): Page {
  const at = here(page);
  return new Page(id, path, name, new Template(more.template ?? id, more.label ?? name, body, more, at), {}, at);
}

// ---- What Wiblet reads

interface PartFields { fields: object[]; start: Body }
/** What wiblet.json could say under "parts". `where` isn’t part of it: it tells a message which line each ID was written on. */
export interface Parts { pages?: { fields: object[]; templates: object[]; start: object[] }; menus?: object[]; details?: PartFields; design?: PartFields }
export interface Site { parts: Parts; /** Prints a page that is kept in Wiblet, or anything else that was given to declare(). */ show(now: Request, occurrences: Occurrence[]): (content: Content | KeptPage) => string }

/** Everything of the site that people edit: its pages, and what is on every page. Export its `parts` from the template, and Wiblet finds the fields in them. */
export function declare(...things: (Page | Template | Content)[]): Site {
  const fields = new Map<string, Field>(), menus = new Map<string, Menu>(), templates = new Map<Template, { fields: string[]; always: Set<string>; start: { [id: string]: Field } }>(), pages: Page[] = [], where: { id: string; stack: string | undefined }[] = [];
  const known = (f: Field) => {
    const had = fields.get(f.id);
    if (!had) { fields.set(f.id, f); where.push({ id: f.id, stack: f.at.stack }); return; }
    const what = (x: Field) => JSON.stringify([x.part, x.kind]);
    if (what(had) !== what(f)) stop(`${f.id} is ${f.part === had.part ? 'a field of two kinds' : `in the ${had.part} and in the ${f.part}`}.`, 'give one of them another ID. Two pages can have the same field, and it is of one kind.', f.at, had.at);
    for (const more of ['label', 'help'] as const) if (f.more[more] !== undefined && had.more[more] !== undefined && f.more[more] !== had.more[more]) stop(`${f.id} has two different ${more === 'label' ? 'labels' : 'texts as help'}: ${had.more[more]}, and ${f.more[more]}.`, 'give both the same, or write it in one place and leave it out in the other.', f.at, had.at);
    // What was said in one place holds for the other.
    fields.set(f.id, new Field(had.part, f.id, had.kind, had.start ?? f.start, { ...f.more, ...had.more }, had.at));
    if (f.part !== 'pages' && f.start !== undefined && had.start !== undefined && JSON.stringify(f.start) !== JSON.stringify(had.start)) stop(`${f.id} starts as two different things, and the whole site has it once.`, 'write what it starts with in one place, or use one of them in both.', f.at, had.at);
  };
  /** Every field in there, whether it would be drawn now or not. `into` is the design it belongs to. */
  const walk = (c: unknown, into: Template | undefined, sometimes = false): void => {
    if (Array.isArray(c)) for (const x of c) walk(x, into, sometimes);
    else if (c instanceof Html) for (const x of c.holes) walk(x, into, sometimes);
    else if (c instanceof When) { if (c.test instanceof Is) walk(c.test.field, into, sometimes); walk(c.then, into, true); walk(c.otherwise, into, true); }
    else if (c instanceof Filled) { walk(c.field, into, sometimes); walk(c.inside, into, sometimes); }
    else if (c instanceof Menu) {
      const had = menus.get(c.id);
      if (had && JSON.stringify([had.label, had.start]) !== JSON.stringify([c.label, c.start])) stop(`There are two menus with the ID ${c.id}.`, 'give one of them another ID, or use one menu in both places.', c.at, had.at);
      if (!had) { menus.set(c.id, c); where.push({ id: c.id, stack: c.at.stack }); }
    } else if (c instanceof Field && c.id !== title.id) {
      known(c);
      if (c.part !== 'pages') return;
      if (!into) stop(`${c.id} is a field of pages, and this isn’t on one.`, `write it in a page. What the whole site has once is details.${c.kind.type === 'long-text' ? 'longText' : 'text'}('${c.id}', …).`, c.at);
      const t = templates.get(into)!, had = t.start[c.id];
      if (!t.fields.includes(c.id)) t.fields.push(c.id);
      if (!sometimes) t.always.add(c.id);
      if (c.start === undefined) return;
      if (had && JSON.stringify(had.start) !== JSON.stringify(c.start)) stop(`${c.id} starts as two different things on one page.`, 'give one of them another ID, or write what it starts with once.', c.at, had.at);
      t.start[c.id] ??= c;
    }
  };
  const design_ = (t: Template) => { if (templates.has(t)) return; templates.set(t, { fields: [], always: new Set(), start: {} }); where.push({ id: t.id, stack: t.at.stack }); walk(t.body, t); };
  for (const thing of things) if (thing instanceof Page) { design_(thing.template); pages.push(thing); where.push({ id: thing.id, stack: thing.at.stack }); } else if (thing instanceof Template) design_(thing); else walk(thing, undefined);

  const of = (part: Part) => [...fields.values()].filter(f => f.part === part), named = ({ label, help }: More, or: string) => ({ label: label ?? or, ...(help === undefined ? {} : { help }) });
  const field = ({ id, kind, more }: Field) => ({ id, ...named(more, labelOf(id)), ...kind });
  const parts: Parts = {}, both = (part: 'details' | 'design') => { const own = of(part); if (own.length) parts[part] = { fields: own.map(field), start: Object.fromEntries(own.filter(f => f.start !== undefined).map(f => [f.id, f.start])) }; };
  if (templates.size) parts.pages = {
    fields: of('pages').map(field),
    // One that is only drawn under some condition can’t be missed on a page where the condition doesn’t hold.
    templates: [...templates].map(([t, has]) => { const sometimes = has.fields.filter(f => !has.always.has(f)); return { id: t.id, ...named({ ...t.more, label: t.label }, t.id), fields: has.fields, ...(sometimes.length ? { sometimes } : {}) }; }),
    start: pages.map(p => ({ id: p.id, path: p.path, title: p.title, template: p.template.id, values: { ...Object.fromEntries(Object.entries(templates.get(p.template)!.start).map(([id, f]) => [id, f.start])), ...p.values } })),
  };
  if (menus.size) parts.menus = [...menus.values()].map(({ id, label, start }) => ({ id, label, start }));
  both('details'); both('design');
  Object.defineProperty(parts, 'where', { value: where, enumerable: false });

  return { parts, show: (request, occurrences) => {
    const now: Now = { ...request, occurrences }, bodies = new Map([...templates.keys()].map(t => [t.id, t.body]));
    const drawing: Drawing = { now, knows: c => c instanceof Menu ? menus.has(c.id) : c.id === title.id || fields.get(c.id)?.part === c.part, label: f => fields.get(f.id)?.more.label ?? f.more.label ?? labelOf(f.id) };
    const kept = (c: Content | KeptPage): c is KeptPage => typeof c === 'object' && c !== null && 'template' in c && 'values' in c;
    return c => kept(c) ? print(bodies.get(c.template), drawing, { is: 'text' }) : print(c, drawing, { is: c instanceof Html && c.style ? 'style' : 'text' });
  } };
}

// ---- Drawing

/** Where a hole is. `alone` when it is all that its element holds, which can then be the part that people press. */
type Place = { is: 'text'; alone?: boolean } | { is: 'tag' } | { is: 'value'; link: boolean; style: boolean } | { is: 'words' } | { is: 'style' };
interface Drawing { now: Now; knows(c: Field | Menu): boolean; label(f: Field): string }

export class Html {
  readonly strings: readonly string[]; readonly holes: Content[]; readonly places: Place[]; readonly style: boolean;
  constructor(strings: readonly string[], holes: Content[], style: boolean, at: Error) { this.strings = strings; this.holes = holes; this.style = style; this.places = placed(strings, style, at); }
}
/** HTML with what people can edit in it. Quotes round every attribute that holds something. */
export function html(strings: TemplateStringsArray, ...holes: Content[]): Html { return new Html(strings, holes, false, here(html)); }
/** The same for styles, which have no marks and take only plain values: css`:root{--accent:${design.colour('accent', '#7a3b1d')}}`. */
export function css(strings: TemplateStringsArray, ...holes: Content[]): Html { return new Html(strings, holes, true, here(css)); }

const VOID = /^(area|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
/** Reads the HTML round the holes once, when the template loads. */
function placed(strings: readonly string[], style: boolean, at: Error): Place[] {
  if (style) return strings.slice(1).map(() => ({ is: 'style' }));
  const places: Place[] = [];
  let inside: 'text' | 'tag' | 'value' | 'words' | 'comment' = 'text', name = '', closing = false, quote = '', attribute = '', begun = false, opened = false;
  strings.forEach((s, n) => {
    for (let i = 0; i < s.length;) {
      if (inside === 'text') {
        const tag = /<(?:!--|(\/?)([a-z!][^\s/>]*))/iy, next = s.indexOf('<', i);
        if (s.slice(i, next < 0 ? undefined : next).trim()) opened = false;
        if (next < 0) break;
        tag.lastIndex = next; opened = false;
        const found = tag.exec(s);
        i = found ? tag.lastIndex : next + 1;
        if (found) { inside = found[2] === undefined ? 'comment' : 'tag'; closing = found[1] === '/'; name = found[2]?.toLowerCase() ?? ''; attribute = ''; }
      } else if (inside === 'comment') { const end = s.indexOf('-->', i); if (end < 0) break; i = end + 3; inside = 'text'; }
      else if (inside === 'words') { const end = new RegExp(`</${name}`, 'i').exec(s.slice(i)); if (!end) break; i += end.index + end[0].length; inside = 'tag'; closing = true; }
      else if (inside === 'value') { const end = s.indexOf(quote, i); if (end < 0) { begun ||= !!s.slice(i).trim(); break; } i = end + 1; inside = 'tag'; attribute = ''; }
      else { // In a tag.
        const c = s[i++]!;
        if (c === '>') { inside = !closing && /^(style|title|textarea|script)$/.test(name) ? 'words' : 'text'; opened = !closing && !VOID.test(name) && !name.startsWith('!') && !attribute.endsWith('/'); }
        else if (c === '"' || c === "'") { inside = 'value'; quote = c; begun = false; }
        else if (/\s/.test(c)) { if (/\S/.test(s.slice(i).charAt(0)) && !/^\s*=/.test(s.slice(i)) && !attribute.endsWith('=')) attribute = ''; }
        else attribute += c;
      }
    }
    if (n === strings.length - 1) return;
    const no = (says: string, fix: string) => stop(says, fix, at), attr = attribute.replace(/=$/, '').toLowerCase();
    if (inside === 'text') { places.push({ is: 'text', alone: opened && /^\s*<\//.test(strings[n + 1]!) }); opened = false; }
    else if (inside === 'comment') no('Something stands in a comment of the page, where nobody would see it.', 'take it out of the comment.');
    else if (inside === 'words') name === 'script' ? no('Something stands in a script, and pages can’t have any.', 'take the script out.') : places.push({ is: name === 'style' ? 'style' : 'words' });
    else if (inside === 'value') {
      if (attr.startsWith('on')) no(`Something stands in ${attr}, which is a script.`, 'take it out. Pages can’t have scripts.');
      places.push({ is: 'value', style: attr === 'style', link: !begun && /^(href|src|action|formaction|xlink:href|poster|srcset)$/.test(attr) }); begun = true;
    } else { if (attribute.endsWith('=')) no(`${attr} has no quotes round what stands in it.`, `write ${attr}="\${…}".`); places.push({ is: 'tag' }); attribute = ''; }
  });
  return places;
}

/** What a value may bring into a style: a colour, a number, a word or two. Nothing that could end it and begin another. */
const styled = (value: unknown) => { const s = String(value ?? ''); return /^[\w\s#%.,()+-]*$/.test(s) && !/url|expression|import/i.test(s) ? s : ''; };
/** An address that would run something is left out. */
const linked = (value: string) => /^(javascript|vbscript|data:text)/i.test(value.replace(/[\s\p{C}]/gu, '')) ? '' : value;
const put = (words: string, place: Place) => place.is === 'style' ? styled(words) : place.is === 'value' ? text_(place.style ? styled(words) : place.link ? linked(words) : words) : text_(words);

function valueOf(f: Field, { page: own, site }: Request): { has: boolean; value: unknown; entry: string } {
  const body: Body = f.part !== 'pages' ? site[f.part] : !own ? {} : f.id === title.id ? { [title.id]: own.title } : own.values;
  return { has: Object.hasOwn(body, f.id), value: body[f.id], entry: f.part === 'pages' ? own?.id ?? '' : `site_${f.part}` };
}
function print(c: Content, d: Drawing, place: Place): string {
  const { now } = d, preview = now.purpose === 'preview';
  if (c === null || c === undefined || typeof c === 'boolean') return '';
  if (Array.isArray(c)) return c.map(x => print(x, d, place.is === 'text' ? { is: 'text' } : place)).join('');
  if (typeof c === 'function') return print(c(now), d, place);
  if (c instanceof Raw) return c.markup;
  if (c instanceof When) return print((c.test instanceof Is ? valueOf(c.test.field, now).value === c.test.value : c.test(now)) ? c.then : c.otherwise, d, place);
  if (c instanceof Filled) {
    if (c.field instanceof Menu) return isEmpty(now.site.menus[c.field.id]) ? '' : print(c.inside, d, place);
    const { has, value } = valueOf(c.field, now);
    return has && (preview || !isEmpty(value)) ? print(c.inside, d, place) : '';
  }
  if (c instanceof Html) {
    if (c.style !== (place.is === 'style')) throw new Error(c.style ? 'css`…` can only stand in a <style>' : `html\`…\` can’t stand in ${place.is === 'style' ? 'a style. Use css`…`' : 'an attribute'}`);
    if (!c.style && place.is !== 'text') throw new Error('html`…` can only stand between tags');
    let out = c.strings[0]!;
    c.holes.forEach((hole, n) => {
      const at = c.places[n]!;
      if (at.is === 'text' && at.alone) out = marked(out, hole, d); else out += print(hole, d, at);
      out += c.strings[n + 1]!;
    });
    return out;
  }
  if (c instanceof Field || c instanceof Menu) {
    // Between other words it gets an element of its own, for visitors too, so that a page is the same for both. A picture is one already.
    if (place.is === 'text') {
      const { words, mark } = field(c, d, place), picture = c instanceof Field && c.kind.type === 'image' && !c.draw;
      if (words === undefined || picture && !words) return '';
      return picture && words.startsWith('<img ') ? `<img${mark}${words.slice(4)}` : `<span${mark}>${words}</span>`;
    }
    return field(c, d, place).words ?? '';
  }
  if (typeof c === 'object') throw new Error('this isn’t something a page can hold. Use html`…`, a field or plain words');
  if (place.is === 'tag') { if (c === '') return ''; throw new Error('words can’t stand between attributes. Use raw(…) for one that you wrote yourself'); }
  return put(String(c), place);
}
/** One that is all its element holds is marked on that element, so the page needs nothing more. */
function marked(out: string, hole: Content, d: Drawing): string {
  if (!(hole instanceof Field || hole instanceof Menu)) return out + print(hole, d, { is: 'text' });
  const { words, mark } = field(hole, d, { is: 'text' }), end = out.lastIndexOf('>');
  return words === undefined ? out : out.slice(0, end) + mark + out.slice(end) + words;
}
/** What a field or a menu prints here, and the mark for the element round it. No words at all for one that this person can’t see. */
function field(c: Field | Menu, d: Drawing, place: Place): { words: string | undefined; mark: string } {
  const { now } = d, preview = now.purpose === 'preview', nothing = { words: undefined, mark: '' };
  if (!d.knows(c)) return stop(`${c.id} is ${c instanceof Menu ? 'a menu' : 'a field'} that Wiblet doesn’t know of, because it is made while a page is drawn, or never given to declare().`, 'write it in the html`…` of the page itself. For one that shows only sometimes, use when(…). Then give the page to declare().', c.at);
  const mark = (slot: string, entry: string, fieldId: string) => {
    if (!preview || place.is !== 'text') return '';
    let id = `${slot}:${entry}`;
    for (let n = 2; now.occurrences.some(o => o.id === id); n++) id = `${slot}-${n}:${entry}`;
    now.occurrences.push({ id, fieldIds: [fieldId] });
    return ` data-wb-occurrence="${text_(id)}"`;
  };
  if (c instanceof Menu) {
    const links = now.site.menus[c.id];
    return links ? { words: print(c.draw(links, now), d, place.is === 'text' ? { is: 'text' } : place), mark: mark('menu', `menu_${c.id}`, 'menu_items') } : nothing;
  }
  const { has, value, entry } = valueOf(c, now), own = c.id === title.id;
  // A style has to say something, so it goes on as the site came until someone sets it.
  if (place.is === 'style') {
    const said = (v: unknown) => isEmpty(v) ? '' : print(c.draw ? c.draw(v, now) : c.kind.type === 'image' ? raw(usual(c, v, now, place)) : String(v), d, place);
    return { words: said(value) || said(c.start) || (c.draw ? '' : 'inherit'), mark: '' };
  }
  if (!has) return nothing;
  const tag = mark(own ? 'page-title' : c.id, entry, c.id);
  if (isEmpty(value)) { const label = d.label(c); return { words: preview && place.is === 'text' ? `No ${text_(/^.[A-Z]/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1))} yet` : '', mark: tag }; }
  if (c.draw) return { words: print(c.draw(value, now), d, place), mark: tag };
  return { words: usual(c, value, now, place), mark: tag };
}
/** How each kind is printed where the page doesn’t say. */
function usual(c: Field, value: unknown, { look, purpose }: Now, place: Place): string {
  const missing = (words: string) => purpose === 'preview' && place.is === 'text' ? text_(words) : '';
  if (c.kind.type === 'image') {
    const { asset, alt, crop } = value as Picture, found = asset ? look(c.id, asset) : 'No picture yet', point = crop && `${Number(crop.x)}% ${Number(crop.y)}%`;
    if (typeof found === 'string' || !found.src) return missing(typeof found === 'string' ? found : 'Can’t show this picture');
    return place.is === 'text' ? `<img src="${text_(found.src)}" alt="${text_(alt)}"${crop ? ` style="object-position:${point};transform-origin:${point};transform:scale(${Number(crop.zoom) / 100})"` : ''}>` : text_(found.src);
  }
  if (c.kind.type === 'choice') { const found = look(c.id, String(value)); return typeof found === 'string' ? missing(found) : put(found.label, place); }
  if (c.kind.type === 'option' && place.is === 'text') return text_(c.kind.of?.find(o => o.value === value)?.label ?? value);
  const words = put(String(value), place);
  return c.kind.type === 'long-text' && place.is === 'text' ? words.replace(/\r?\n/g, '<br>') : words;
}
