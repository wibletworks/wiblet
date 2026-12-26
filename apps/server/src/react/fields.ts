// SPDX-License-Identifier: MIT
import { cloneElement, createContext, createElement as h, isValidElement, useContext, type CSSProperties, type ReactNode } from 'react';
import type { Body, MenuLink } from './contract.ts';
import { current, here, stop, use, type Now } from './now.ts';

export interface More { label?: string; help?: string }
export interface DocumentLink { file: string; words?: string }
export interface Film { from: 'youtube' | 'vimeo'; id: string; key?: string; title: string }
export interface Picture { asset: string; alt?: string; crop?: { x: number; y: number; zoom: number } }
export type Part = 'pages' | 'details' | 'design' | 'entries';
export interface Kind { type: string; of?: { value: string; label: string }[]; records?: string; target?: string }

const ELEMENT = (h('i') as unknown as { $$typeof: symbol }).$$typeof;
const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || Array.isArray(value) && !value.length;
/** `Opening hours` for `opening-hours` and `openingHours`, and `Person 1 name` for `person1Name`. */
export const labelOf = (id: string) => { const words = id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim().toLowerCase(); return words.charAt(0).toUpperCase() + words.slice(1); };
/** What a value may bring into a style. Nothing that could end it, begin another or fetch something. */
export const styled = (value: unknown) => { const s = String(value ?? ''); return /^[\w\s#%.,+-]*$/.test(s) ? s : ''; };

/** Something that people edit, and React can draw. It is a React element, so it can stand wherever one can. */
export abstract class Editable {
  readonly $$typeof = ELEMENT; readonly key = null; readonly ref = null;
  readonly type = Alone; readonly props: { of: Editable };
  readonly id: string; readonly at: Error;
  constructor(id: string, at: Error) { this.id = id; this.at = at; this.props = { of: this }; }
  /** Whether this person can see it at all, whether there is anything in it, and whose it is. */
  abstract seen(now: Now): { has: boolean; empty: boolean; entry: string; slot: string; fieldId: string };
  abstract drawn(now: Now): ReactNode;
  abstract missing(): string;
  protected now(used = true): Now { const now = current(); use(now, this, used); return now ?? stop(`${this.id} is read while the template loads, and nobody has written anything in it yet.`, 'read it inside a component.', this.at); }
  /** Whether to draw what goes round it. Visitors get nothing round an empty one, and an editor always does, to fill it in. */
  get filled(): boolean { const now = this.now(false); now.used.add(this.id); const { has, empty } = this.seen(now); return has && (now.purpose === 'preview' || !empty); }
}

/** One field: what Wiblet keeps of it, and what it starts with. */
export class Field<V = string> extends Editable {
  readonly part: Part; readonly kind: Kind; readonly start: unknown; readonly more: More;
  constructor(part: Part, id: string, kind: Kind, start: unknown, more: More, at: Error) { super(id, at); this.part = part; this.kind = kind; this.start = start; this.more = more; }
  protected body(now: Now): Body {
    if (!now.knows(this)) return { [this.id]: this.start };
    const { page, site } = now;
    return this.part === 'details' || this.part === 'design' ? site[this.part] : this.kind.type === 'page-title' ? page ? { [this.id]: page.title } : now.own ? { [this.id]: now.own.title } : {} : page?.values ?? {};
  }
  protected entry({ page, own }: Now): string { return this.part === 'pages' ? page?.id ?? own?.id ?? '' : `site_${this.part}`; }
  /** The same field, printed by you: day.as(d => inWords(d)). It is asked only when there is something in it, and can still be pressed. */
  as(print: (value: V extends Picture ? Shown : V) => ReactNode): Field<V> { const f = Object.create(this) as Field<V> & { print: typeof print; props: { of: Editable } }; Object.defineProperties(f, { print: { value: print }, props: { value: { of: f }, enumerable: true } }); return f; }
  protected print: ((value: never) => ReactNode) | undefined = undefined;
  get printed(): boolean { return !!this.print; }
  /** What `as` made of it. */
  protected own(now: Now): ReactNode { const p = this.kind.type === 'image' ? pictureOf(this as unknown as Field<Picture>, now) : undefined; return p && 'says' in p ? now.purpose === 'preview' ? p.says : null : this.print!((p ?? this.value) as never); }
  /** What is in it, to decide something with. Printed like this it is only words: nobody can press it on the page. */
  get value(): V | null {
    const now = this.now(), v = this.body(now)[this.id];
    // What it starts with is the project’s own, and can be anything. What came later can’t.
    if (this.part === 'design' && this.kind.type !== 'video' && this.kind.type !== 'document') return (this.kind.type === 'image' ? v ?? this.start : v === this.start ? v : styled(v) || this.start) as V;
    // One of a few is always chosen. A page from before the option was there has none written.
    if (this.kind.type === 'option' && isEmpty(v)) return (this.start ?? null) as V | null;
    return (isEmpty(v) ? null : v) as V | null;
  }
  seen(now: Now) { const body = this.body(now), v = body[this.id]; return { has: Object.hasOwn(body, this.id), empty: isEmpty(v), entry: this.entry(now), slot: this.kind.type === 'page-title' ? 'page-title' : this.id, fieldId: this.kind.type === 'page-title' && !now.page && now.own ? now.own.field : this.id }; }
  missing(): string { const label = this.more.label ?? labelOf(this.id); return `No ${/^.[A-Z]/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1)} yet`; }
  drawn(now: Now): ReactNode {
    if (this.print) return this.own(now);
    const v = this.body(now)[this.id], { type } = this.kind, preview = now.purpose === 'preview';
    if (type === 'image') return h(Img, { of: this as unknown as Field<Picture> });
    if (type === 'document') {
      const { file, words } = v as DocumentLink, found = now.look(this.id, file);
      if (typeof found === 'string' || !found.src) return preview ? typeof found === 'string' ? found : 'Can’t show this document' : null;
      return h('a', { href: found.src }, (words || found.label) + (found.about ? ` (${found.about})` : ''));
    }
    if (type === 'video') {
      // Only the host supplies the player markup. Never treat a field value as HTML.
      if (now.reading) return (v as Film).title;
      if (!now.look.film) throw new Error('The page renderer has no film player.');
      const frame = now.look.film(v);
      return frame ? h('span', { style: { display: 'block' }, dangerouslySetInnerHTML: { __html: frame } }) : null;
    }
    if (type === 'choice') { const found = now.look(this.id, String(v)); return typeof found === 'string' ? preview && found : found.label; }
    if (type === 'option') return this.kind.of?.find(o => o.value === v)?.label ?? String(v);
    if (type === 'long-text') return String(v).split(/\r?\n/).flatMap((line, n) => n ? [h('br', { key: n }), line] : [line]);
    return String(v);
  }
  /** Its words, where React wants a string: an attribute, a title or `…`. */
  toString(): string {
    const v = this.value;
    if (this.print && v !== null) { const made = this.own(this.now()); if (typeof made !== 'string' && typeof made !== 'number') stop(`${this.id} is printed as an element, and only words can stand here.`, 'give as(…) something that makes words, or print it between tags.', this.at); return String(made); }
    if (this.kind.type === 'video' && v !== null) return (v as Film).title;
    if (this.kind.type === 'document' && v !== null) {
      const link = v as DocumentLink, found = this.now().look(this.id, link.file);
      return typeof found === 'string' ? '' : link.words || found.label;
    }
    if (this.kind.type === 'choice' && v !== null) { const found = this.now().look(this.id, String(v)); return typeof found === 'string' ? '' : found.label; }
    if (this.kind.type === 'image') { const p = pictureOf(this as unknown as Field<Picture>, this.now()); return p && 'src' in p ? p.src : ''; }
    return v === null ? '' : String(v);
  }
}

/** A field of an entry. The collection has it already. */
export class EntryField<V = string> extends Field<V> {
  readonly of: string; readonly values: Body;
  /** Whether it is the name of an entry whose collection Wiblet doesn’t know the fields of. */
  readonly name: boolean;
  constructor(of: string, values: Body, id: string, kind: Kind, label: string, at = NOWHERE, name = false) { super('entries', id, kind, undefined, { label }, at); this.of = of; this.values = values; this.name = name; }
  protected override body(_now?: Now): Body { return this.values; }
  protected override entry(): string { return this.of; }
}
/** A field of an entry in a collection that an owner made. Wiblet knows of it only from the code. */
export class DrawnField<V = string> extends EntryField<V> {
  readonly home: string; readonly sample: string | undefined;
  constructor(home: string, of: string, values: Body, id: string, kind: Kind, more: { label?: string; sample?: string }, at?: Error) { super(of, values, id, kind, more.label ?? labelOf(id), at); this.home = home; this.sample = more.sample; }
  protected override body(now: Now = current()!): Body { return now.knows(this) ? this.values : {}; }
}
const NOWHERE = new Error('here');

/** What `as` gets for a picture. `style` has the crop that someone chose, if any. */
export interface Shown { src: string; alt: string; style?: { objectPosition: string; transformOrigin: string; transform: string } }
const pictureOf = (f: Field<Picture>, now: Now): Shown | { says: string } | undefined => {
  const v = f.value; if (!v?.asset) return undefined;
  const found = now.look(f.id, v.asset), c = v.crop, at = c && `${Number(c.x)}% ${Number(c.y)}%`;
  if (typeof found === 'string' || !found.src) return { says: typeof found === 'string' ? found : 'Can’t show this picture' };
  return { src: found.src, alt: v.alt ?? '', ...(at ? { style: { objectPosition: at, transformOrigin: at, transform: `scale(${Number(c!.zoom) / 100})` } } : {}) };
};
function Img({ of, mark }: { of: Field<Picture>; mark?: object }): ReactNode {
  const now = current()!, p = pictureOf(of, now);
  return !p ? null : 'says' in p ? now.purpose === 'preview' ? h('span', mark, p.says) : null : h('img', { ...p, ...mark });
}

/** A menu that people change. */
export class Menu extends Editable {
  readonly label: string; readonly start: ({ label: string; entry: string } | { label: string; href: string })[];
  constructor(id: string, label: string, start: Menu['start'], at: Error) { super(id, at); this.label = label; this.start = start; }
  /** The same menu, printed by you. It can still be pressed. */
  get printed(): boolean { return !!this.#print; }
  as(print: (links: MenuLink[]) => ReactNode): Menu { const m = new Menu(this.id, this.label, this.start, this.at); m.#print = print; return m; }
  #print: ((links: MenuLink[]) => ReactNode) | undefined;
  /** Each link: `label`, `href`, and `here` on the page that is open. */
  get links(): MenuLink[] { return this.#links(this.now()); }
  #links({ site: { menus } }: Now): MenuLink[] { return Object.hasOwn(menus, this.id) ? menus[this.id]! : []; }
  seen(now: Now) { return { has: Object.hasOwn(now.site.menus, this.id), empty: !this.#links(now).length, entry: `menu_${this.id}`, slot: 'menu', fieldId: 'menu_items' }; }
  missing(): string { return ''; }
  drawn(): ReactNode { return this.#print ? this.#print(this.links) : this.links.map((l, n) => h('a', { key: n, href: l.href, ...(l.here ? { 'aria-current': 'page' } : {}) }, l.label)); }
}

/** Whether it stands in a drawing. A browser ends an <svg> at a <span> or an <img>. */
export const InDrawing = createContext(false);
/** A field’s words where a style has them. */
export const forStyle = (of: Editable): string => of instanceof Field && of.part === 'design' ? String(of) : styled(of);
/** The mark that lets an editor press it. Visitors get none. */
export function marked(of: Editable, now: Now): { [name: string]: string } {
  if (now.purpose !== 'preview' || !now.knows(of)) return {};
  const { entry, slot, fieldId } = of.seen(now);
  let id = `${slot}:${entry}`;
  for (let n = 2; now.occurrences.some(o => o.id === id); n++) id = `${slot}-${n}:${entry}`;
  now.occurrences.push({ id, fieldIds: [fieldId] });
  return { 'data-wb-occurrence': id };
}
/** What it prints, or nothing at all for one that this person can’t see. */
export function words(of: Editable, now: Now): { shown: boolean; words?: ReactNode } {
  const { has, empty } = of.seen(now);
  return !has ? { shown: false } : { shown: true, words: empty ? now.purpose === 'preview' ? of.missing() : null : of.drawn(now) };
}
/** Between other words it gets an element of its own, for visitors too, so that a page is the same for both. */
function Alone({ of }: { of: Editable }): ReactNode {
  const now = current(); if (!now) return null;
  use(now, of, true);
  const { shown, words: inside } = words(of, now);
  if (!shown) return null;
  const drawing = useContext(InDrawing), { empty } = of.seen(now), picture = of instanceof Field && of.kind.type === 'image', printed = (of instanceof Menu || of instanceof Field) && of.printed;
  // One element of the project’s own takes the mark itself, so there is nothing round it that the page didn’t have.
  if (printed && !empty && isValidElement(inside) && typeof inside.type === 'string') return cloneElement(inside, marked(of, now));
  if (picture && !printed && drawing && now.reading) stop(`${of.id} is a picture inside an <svg>, and a page can’t have an <img> there.`, `print it as the drawing has it: ${of.id}.as(p => <image href={p.src} … />).`, of.at);
  if (picture && !printed && !empty) return h(Img, { of, mark: marked(of, now) });
  if (picture && inside === null) return null;
  return h(drawing ? 'tspan' : 'span', marked(of, now), inside);
}

function kinds(part: Part) {
  const make = <V = string>(made: Function, id: string, kind: Kind, start: unknown, more: More = {}) => { const f = new Field<V>(part, id, kind, start, more, here(made)); use(current(), f, false); return f; };
  return {
    /** One line. */
    text: function text(id: string, start?: string, more?: More): Field { return make(text, id, { type: 'text' }, start, more); },
    /** Several lines. */
    longText: function longText(id: string, start?: string, more?: More): Field { return make(longText, id, { type: 'long-text' }, start, more); },
    /** As 2027-03-06. */
    date: function date(id: string, start?: string, more?: More): Field { return make(date, id, { type: 'date' }, start, more); },
    /** `asset` is the ID of one under "pictures" in wiblet.json. */
    picture: function picture(id: string, start?: Picture, more?: More): Field<Picture> { return make(picture, id, { type: 'image' }, start, more); },
    document: function document(id: string, more?: More): Field<DocumentLink> { return make(document, id, { type: 'document' }, undefined, more); },
    video: function video(id: string, start?: Film, more?: More): Field<Film> { return make(video, id, { type: 'video' }, start, more); },
    colour: function colour(id: string, start?: string, more?: More): Field { return make(colour, id, { type: 'colour' }, start, more); },
    /** One of a few, each with what to call it: { round: 'Round corners', square: 'Square corners' }. */
    option: function option<const O extends { [value: string]: string }>(id: string, of: O, start?: keyof O & string, more?: More): Field<keyof O & string> { return make(option, id, { type: 'option', of: Object.entries(of).map(([value, label]) => ({ value, label })) }, start, more); },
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
/** The page’s own title. Every page has one, and on the page of an entry it is the entry’s name. */
export const title: Field = new Field<string>('pages', 'page_title', { type: 'page-title' }, undefined, { label: 'Title' }, new Error('here'));

type Setting = More & { id: string; css: string } & (
  | { type: 'px'; choices: readonly number[]; start: number }
  | { type: 'colour'; start: string }
  | { type: 'alias'; target: string }
);
type Changes = Readonly<Record<string, number | string>>;
interface StyledPlacement {
  component: string;
  variant: string;
  style: CSSProperties & Record<`--${string}`, string>;
  sources: Record<string, Origin>;
}
type Placement = {
  id: string; component: string; variant: string; shell?: Changes; placement?: Changes;
} & ({ region: 'shell' } | { region: 'body'; template?: Changes; page?: Changes; edit?: Readonly<Record<string, string>> });
type Origin = 'site' | 'shell' | 'template' | 'page' | 'placement';

/** Declare once per site. The returned function reads only the fields of the placement being drawn. */
export function componentDesign(
  settings: readonly Setting[],
  components: readonly { id: string; variants: Readonly<Record<string, readonly string[]>> }[],
  placements: readonly Placement[],
) {
  const at = here(componentDesign);
  const fail = (why: string): never => stop(why, 'check the settings, variants and placements in componentDesign.', at);
  const valid = (id: string) => typeof id === 'string' && /^[a-z][a-z0-9-]*$/.test(id);
  const unique = (ids: Set<string>, id: string, kind: string) => {
    if (!valid(id) || ids.has(id)) fail('Invalid or repeated ' + kind + ' ID: ' + id);
    ids.add(id);
  };
  const ids = new Set<string>(), names = new Set<string>();
  const catalogue: string[] = [], aliases = new Map<string, { css: string; target: string }>();
  const tokens = new Map<string, { css: string; read: () => string; format: (v: unknown) => string; override?: (id: string) => string | undefined }>();
  for (const s of settings) {
    unique(ids, s.id, 'field');
    const { css, id, label, help } = s;
    if (typeof css !== 'string' || !/^--[a-z][a-z0-9-]*$/.test(css) || names.has(css)) fail('Invalid or repeated CSS name: ' + css);
    names.add(css);
    if (s.type === 'alias') {
      aliases.set(id, { css, target: s.target });
      catalogue.push('Alias ' + id + ' uses ' + s.target);
      continue;
    }
    const { start } = s;
    const more = { ...(label && { label }), ...(help && { help }) };
    const bad = () => fail('Invalid value for ' + id);
    if (s.type === 'colour') {
      const format = (v: unknown) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : bad();
      const field = design.colour(id, format(start), more);
      tokens.set(id, { css, format, read: () => format(field.value) });
    } else if (s.type === 'px') {
      const widths = new Set(s.choices);
      if (!widths.size || widths.size > 16 || widths.size !== s.choices.length || !widths.has(s.start)
        || [...widths].some(n => !Number.isInteger(n) || n < 0 || n > 1024)) bad();
      const format = (v: unknown) => typeof v === 'number' && widths.has(v) ? v + 'px' : bad();
      const options: Record<string, string> = Object.fromEntries([...widths].map(n => ['px' + n, format(n)]));
      const decode = (v: string | null) => v && Object.hasOwn(options, v) ? options[v]! : bad();
      const field = design.option(id, options, 'px' + start, more);
      tokens.set(id, { css, format, read: () => decode(field.value), override(key) {
        const selected = option(key, { inherit: 'Use inherited value', ...options }, 'inherit').value;
        return selected === 'inherit' ? undefined : decode(selected);
      } });
    } else bad();
  }

  // Resolve forward references once. Every alias shares its terminal field's kind and permitted values.
  for (const id of aliases.keys()) {
    const path = new Set<string>();
    let key = id;
    while (!tokens.has(key)) {
      if (path.has(key)) fail('Design alias cycle at ' + key);
      path.add(key);
      key = (aliases.get(key) ?? fail('Unknown design setting: ' + key)).target;
    }
    const token = tokens.get(key)!;
    for (const name of path) tokens.set(name, { ...token, css: aliases.get(name)!.css });
  }
  const variants = new Map<string, string[]>(), kinds = new Set<string>();
  for (const c of components) {
    unique(kinds, c.id, 'component');
    for (const [variant, uses] of Object.entries(c.variants)) {
      if (!valid(variant)) fail('Invalid variant ID: ' + variant);
      if (!Array.isArray(uses) || new Set(uses).size !== uses.length || uses.some(id => !tokens.has(id))) fail('Check settings for ' + c.id + '/' + variant);
      catalogue.push('Variant ' + c.id + '/' + variant + (uses.length ? ' uses ' + uses.join(', ') : ''));
      variants.set(c.id + '/' + variant, [...uses]);
    }
  }
  const places = new Set<string>();
  const draws = new Map<string, () => StyledPlacement>();
  for (const p of placements) {
    const { component, variant, id } = p;
    unique(places, id, 'placement');
    if (!valid(component) || !valid(variant)) fail('Check the component and variant at ' + id);
    const uses = variants.get(component + '/' + variant) ?? fail('Unknown component or variant at ' + id);
    if (p.region !== 'body' && (p.region !== 'shell' || 'template' in p || 'page' in p || 'edit' in p)) fail('Check the region and page settings at ' + id);
    const dependencies = new Set<string>();
    for (let key of uses) {
      while (!dependencies.has(key)) {
        dependencies.add(key);
        const next = aliases.get(key);
        if (!next) break;
        key = next.target;
      }
    }
    const fixed = new Map<string, { value: string; source: Origin }>();
    const apply = (source: Origin, changes?: Changes) => {
      for (const [key, v] of Object.entries(changes ?? {})) {
        if (!dependencies.has(key)) fail('Unused setting at ' + id + ': ' + key);
        fixed.set(key, { value: tokens.get(key)!.format(v), source });
      }
    };
    apply('shell', p.shell);
    if (p.region === 'body') {
      apply('template', p.template);
      apply('page', p.page);
    }
    apply('placement', p.placement);
    const edits = new Map(Object.entries(p.region === 'body' ? p.edit ?? {} : {}));
    for (const [key, field] of edits) {
      unique(ids, field, 'field');
      if (!uses.includes(key) || !tokens.get(key)?.override || fixed.get(key)?.source === 'placement') fail('Cannot edit ' + key + ' at ' + id);
    }
    const controls = [...edits].map(([key, field]) => key + '=' + field);
    catalogue.push('Placement ' + id + ' in ' + p.region + ' uses ' + component + '/' + variant + (controls.length ? ' edits ' + controls.join(', ') : ''));
    draws.set(id, () => {
      current()?.reading?.component(catalogue, id);
      const style: Record<string, string> = {}, sources: Record<string, Origin> = {};
      // Read every declared dependency even if a local value wins today. Reset must still work.
      const values = new Map(fixed);
      for (const key of dependencies) {
        const token = tokens.get(key)!, field = edits.get(key);
        if (!aliases.has(key)) {
          const site = token.read();
          if (!values.has(key)) values.set(key, { value: site, source: 'site' });
        }
        const chosen = field && token.override!(field);
        if (chosen !== undefined) values.set(key, { value: chosen, source: 'placement' });
      }
      for (const key of uses) {
        let target = key;
        const chain: string[] = [];
        while (!values.has(target)) {
          chain.push(target);
          target = aliases.get(target)!.target;
        }
        const resolved = values.get(target)!;
        for (const alias of chain) values.set(alias, resolved);
        style[tokens.get(key)!.css] = resolved.value;
        sources[key] = resolved.source;
      }
      return { component, variant, style, sources };
    });
  }
  return (id: string) => (draws.get(id) ?? fail('Unknown placement: ' + id))();
}
