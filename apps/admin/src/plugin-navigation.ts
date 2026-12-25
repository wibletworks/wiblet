import type { IconName } from './ui/icons.tsx';
import type { Tone } from './ui/parts.tsx';

// What the server says a plugin has for this person on this stage, and the addresses of it. The one place that reads that answer, so that no
// screen has to. docs/architecture/02b-plugin-navigation.md says where it comes from. Nothing here is a right: the server checks each page,
// each record and each operation again when it is asked for.

/** In the order of a menu. The first a person has is where they begin. */
export const STAGES = ['production', 'test', 'dev'] as const;
export type Stage = typeof STAGES[number];
/** One of the plugin’s operations, whole, as every request for it names it. */
export interface Operation { id: string; right: string; version: number }
/** One that is offered, for whoever draws a button for it. `why` is there when it can’t be used now. */
export interface Offer extends Operation { label: string; why?: string }
/** One way to see less of a page. No `count` isn’t the same as 0: this person may not know. */
export interface Tab { id: string; label: string; tone: Tone; count?: number }
/** A page, or one page of many when it is about a `thing`, such as one form. */
export interface Place { page: string; thing: string | null; label: string; count?: number; word?: string; read: Operation; tabs: Tab[]; actions: Offer[]; under?: { page: string; thing: string | null }; settings: boolean }
export interface Navigation {
  plugin: string; name: string; icon: IconName; place: 'visitors' | 'content' | 'site'; stage: Stage; stages: Stage[];
  /** What it has several of, such as form and Forms. */
  things: { one: string; many: string } | null;
  groups: { label?: string; items: Place[] }[]; /** This person may change what counts for all of it. */ settings: boolean;
}
/** Where someone is. With `settings` and no page, it is the settings of all. */
export interface Route { plugin: string; page: string | null; thing: string | null; settings: boolean; stage: Stage; tab: string | null; open: string | null }

const SEGMENT = /^[a-z][a-z0-9-]{0,60}$/, KEPT = ['settings', 'site', 'plugins', 'admin', 'project'], MOST = 128, BYTES = 128 * 1024;
/** Any ID: of a plugin, an operation, a right or a state. `../../../docs/plugins/declarations.md` */
const isId = (x: unknown): x is string => typeof x === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(x) && x !== 'prototype' && x !== 'constructor';
/** The part of an address that a page or a thing has: shorter than an ID, and never a name that Wiblet keeps. */
const isSegment = (x: unknown): x is string => isId(x) && SEGMENT.test(x) && !KEPT.includes(x);
/** A page of the plugin itself, or one that the site’s own project adds to it, such as `site.forms.questions`. */
const isPage = (plugin: string, x: unknown): x is string => isSegment(x) || typeof x === 'string' && x.startsWith(`site.${plugin}.`) && isSegment(x.slice(plugin.length + 6));
/**
 * A label: any words, in any script, that are only ever drawn as text. Something of it can be seen. What can’t be there turns the words beside it around, or isn’t
 * text at all. Marks that join letters or pictures stay. The server has the same rule.
 */
const isText = (x: unknown, most: number): x is string => typeof x === 'string' && x.length <= most && /[\p{L}\p{N}\p{P}\p{S}]/u.test(x) && !/[\p{Cs}\p{Cc}\u2028\u2029\u061C\u200E\u200F\u202A-\u202E\u2066-\u206F]/u.test(x);
type Fields = { [key: string]: unknown };

/** Stops at the first thing that isn’t as agreed. A menu is whole or it isn’t there: one with a page missing would say that there is none. */
const need = (ok: unknown): asserts ok => { if (!ok) throw new Error('Not as agreed'); };
/** Exactly these, and perhaps those. Anything else is from another version, or was never meant to be here. */
const fields = (x: unknown, always: string[], perhaps: string[] = []): Fields => {
  need(x && typeof x === 'object' && !Array.isArray(x)); const has = Object.keys(x);
  need(always.every(k => has.includes(k)) && has.every(k => always.includes(k) || perhaps.includes(k))); return x as Fields;
};
const list = (x: unknown, most: number, least = 0): unknown[] => { need(Array.isArray(x) && x.length >= least && x.length <= most); return x; };
const once = (x: string[]) => need(new Set(x).size === x.length);
const said = (id: string) => { const text = id.replaceAll('-', ' ').trim(); return text[0]!.toUpperCase() + text.slice(1); };
/** A name, or the ID made readable where whoever wrote it gave no name, which can be longer than a name. */
const called = (x: unknown, id: string, most: number) => { if (x === id) return said(id); need(isText(x, most)); return x; };
const count = (x: Fields): { count?: number } => { if (!('count' in x)) return {}; need(Number.isSafeInteger(x.count) && (x.count as number) >= 0); return { count: x.count as number }; };
const TONES: Tone[] = ['ok', 'draft', 'busy', 'stop', 'none'];
/** The icons a plugin may name that have a drawing here. Any other is the general one, so that a newer server doesn’t cost someone the menu. */
const ICONS: { [name: string]: IconName } = { entries: 'entries', form: 'form', structure: 'structure', person: 'person', agent: 'agent', details: 'details', document: 'document', film: 'film', calendar: 'calendar', text: 'text', lines: 'lines' };
/** Fixed words for the server’s two reasons. What went wrong there is never shown. */
const WHY: { [reason: string]: string } = { not_registered: 'Not available yet', not_ready: 'Not available just now' };

/** One of this plugin’s own operations, and of no other’s. Gives back its ID without the plugin’s. */
function operation(plugin: string, x: Fields): string {
  const id = x.id, own = typeof id === 'string' && id.startsWith(`${plugin}.`) ? id.slice(plugin.length + 1) : null;
  need(isId(own) && isId(x.right) && Number.isSafeInteger(x.version) && (x.version as number) > 0 && typeof x.available === 'boolean'); return own;
}
function offer(plugin: string, x: unknown): Offer {
  const o = fields(x, ['id', 'right', 'version', 'available', 'label'], ['reason']), own = operation(plugin, o); need(o.available ? !('reason' in o) : typeof o.reason === 'string' && Object.hasOwn(WHY, o.reason));
  return { id: o.id as string, right: o.right as string, version: o.version as number, label: called(o.label, own, 40), ...(o.available ? {} : { why: WHY[o.reason as string]! }) };
}
function tab(x: unknown): Tab {
  const t = fields(x, ['id', 'label', 'tone'], ['count']); need(isId(t.id) && TONES.includes(t.tone as Tone));
  return { id: t.id, label: t.id === 'aside' && t.label === t.id ? 'Set aside' : called(t.label, t.id, 24), tone: t.tone as Tone, ...count(t) };
}
function place(plugin: string, x: unknown): Place {
  const i = fields(x, ['page', 'label', 'read', 'actions', 'tabs', 'tabDetails'], ['thing', 'under', 'count', 'word', 'settings']), { page, label } = i, thing = 'thing' in i ? i.thing : null;
  need(isPage(plugin, page) && (thing === null ? !('thing' in i) : isSegment(thing) && isSegment(page)) && isText(label, 40));
  const read = fields(i.read, ['id', 'right', 'version', 'available']); operation(plugin, read); need(read.available);
  // Only one thing has settings of its own, and what is closed has the word in place of numbers.
  need((!('settings' in i) || i.settings === true && thing !== null) && (!('word' in i) || i.word === 'Closed' && !('count' in i)));
  const tabs = list(i.tabDetails, 6).map(tab), ids = list(i.tabs, 6), actions = list(i.actions, 2).map(a => offer(plugin, a)); once(tabs.map(t => t.id)); once(actions.map(a => a.id));
  need(ids.length === tabs.length && tabs.every((t, n) => t.id === ids[n]));
  let under: Place['under']; if ('under' in i) { const u = fields(i.under, ['page', 'thing']); need(isSegment(u.page) && u.page !== page && (u.thing === null || u.thing === thing)); under = { page: u.page, thing: u.thing as string | null }; }
  return { page, thing, label, read: { id: read.id as string, right: read.right as string, version: read.version as number }, settings: i.settings === true, ...count(i), ...('word' in i ? { word: 'Closed' } : {}), ...(under ? { under } : {}), tabs, actions };
}
/** Things in the order of their names, as people read numbers. A page about nothing in particular, and the first of each kind, stay where the plugin has them. */
const byName = (a: Place, b: Place) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }) || (a.thing! < b.thing! ? -1 : 1);

const inOrder = (items: Place[]) => { const pages = [...new Set(items.map(i => i.page))]; return pages.flatMap(p => { const its = items.filter(i => i.page === p); return its.length > 1 ? its.sort(byName) : its; }); };
/** All of it as agreed, or null, also for what can’t even be read, such as a thing in a thing twenty thousand deep. */
const whole = <T,>(read: () => T): T | null => { try { return read(); } catch { return null; } };
const HEAD = ['v', 'status', 'stage', 'plugin', 'title', 'icon', 'place'];
/** What both answers begin with. */
function headOf(x: unknown, all: Fields, { plugin, stage: at }: { plugin: string; stage: Stage }): Omit<Navigation, 'groups' | 'settings'> {
  need(all.v === 1 && all.status === 'ok' && isId(plugin) && all.plugin === plugin && new TextEncoder().encode(JSON.stringify(x)).length <= BYTES);
  const stage = fields(all.stage, ['at', 'of']), stages = list(stage.of, STAGES.length, 1) as Stage[]; once(stages); need(stage.at === at && stages.includes(at) && stages.every(s => STAGES.includes(s)));
  need((all.place === 'visitors' || all.place === 'content' || all.place === 'site') && typeof all.icon === 'string');
  let things: Navigation['things'] = null; if ('things' in all) { const t = fields(all.things, ['one', 'many']); need(isText(t.one, 24) && isText(t.many, 24)); things = { one: t.one, many: t.many }; }
  return { plugin, name: called(all.title, plugin, 40), icon: Object.hasOwn(ICONS, all.icon) ? ICONS[all.icon]! : 'extension', place: all.place, stage: at, stages: STAGES.filter(s => stages.includes(s)), things };
}

/**
 * The answer to `menu`, or null where there is nothing for this person or it isn’t exactly as agreed. What was asked for has to be what it is about, so that a
 * late answer for another stage or another plugin is never shown under this one.
 */
export function readNavigation(x: unknown, asked: { plugin: string; stage: Stage }): Navigation | null {
  return whole(() => {
    const all = fields(x, [...HEAD, 'groups', 'settings'], ['things']), head = headOf(x, all, asked), { plugin } = asked, { things } = head; need(typeof all.settings === 'boolean');
    // Three groups are the plugin’s. A fourth, the last, is what the site’s own project adds.
    const groups = list(all.groups, 4, 1).map((g, n, { length }) => {
      const group = fields(g, ['items'], ['label']), items = list(group.items, 12 * MOST, 1).map(i => place(plugin, i)), own = items.every(i => isSegment(i.page));
      need((!('label' in group) || isText(group.label, 24)) && (own ? n < 3 : n === length - 1 && 'label' in group && items.length <= 8 && !items.some(i => isSegment(i.page))));
      return { ...('label' in group ? { label: group.label as string } : {}), items: inOrder(items) };
    });
    const items = groups.flatMap(g => g.items), names = items.map(i => `${i.page} ${i.thing}`), of = new Set(items.flatMap(i => i.thing ?? [])), about = new Set(items.filter(i => i.thing).map(i => i.page));
    once(names); need(of.size <= MOST && (things || !of.size) && items.every(i => (i.thing !== null) === about.has(i.page) && (!i.under || names.includes(`${i.under.page} ${i.under.thing}`))));
    return { ...head, groups, settings: all.settings };
  });
}
/**
 * The answer to `open`, for a page that isn’t in the menu: one that is under another, such as the bookings of one day. Null as above. A page in the menu needs no asking,
 * because the menu has the same of it.
 */
export function readPage(x: unknown, asked: { plugin: string; stage: Stage; page: string; thing: string | null }): Place | null {
  return whole(() => {
    const all = fields(x, [...HEAD, 'item'], ['things']), { things } = headOf(x, all, asked), item = place(asked.plugin, all.item);
    need(item.page === asked.page && item.thing === asked.thing && (things || !item.thing)); return item;
  });
}

/** What is sent for a menu, or for one page that the menu hasn’t got. The stage is always said. */
export const asksMenu = (stage: Stage) => ({ v: 1, action: 'menu', stage }) as const;
export const asksPage = (stage: Stage, page: string, thing: string | null) => ({ v: 1, action: 'open', stage, page, thing }) as const;
export type Asks = ReturnType<typeof asksMenu> | ReturnType<typeof asksPage>;
/** The names of before, when nobody answers for the numbers any more. */
export const placeWithout = ({ count: _, ...place }: Place): Place => ({ ...place, tabs: place.tabs.map(({ count: _, ...tab }) => tab) });
export const withoutNumbers = (nav: Navigation): Navigation => ({ ...nav, groups: nav.groups.map(g => ({ ...g, items: g.items.map(placeWithout) })) });

const every = (nav: Navigation) => nav.groups.flatMap(g => g.items);
/** Where someone is in it, or null when there is nothing for them there: it is gone, was never there or isn’t theirs, and nobody is told which. */
export const placeOf = (nav: Navigation, at: Pick<Route, 'page' | 'thing'>): Place | null => every(nav).find(i => i.page === at.page && i.thing === at.thing) ?? null;
const alike = (a: Place, b: Place) => a.read.id === b.read.id && [a.tabs, a.actions].every((l, n) => l.map(x => x.id).join() === [b.tabs, b.actions][n]!.map(x => x.id).join());
/**
 * One page needs no menu, and neither does one thing with the page of all beside it, which shows the same then. What the menu has besides stands in the head of that
 * page. Any other page has to be in a menu, or nobody would find it.
 */
export const hasMenu = (nav: Navigation) => { const all = every(nav), [one, both] = [all.find(i => i.thing), all.find(i => !i.thing)]; return !(all.length === 1 || all.length === 2 && one && both && isSegment(both.page) && alike(one, both)); };
/** Where one begins: the first page, or the thing itself where there is only one of it, which has the same in it and a name. */
export const firstOf = (nav: Navigation): Place => { const all = every(nav); return (hasMenu(nav) ? undefined : all.find(i => i.thing)) ?? all[0]!; };

/**
 * What an address comes to for this person: where it is and the page there, or null when they have nothing at it, a menu of another plugin or another stage among that.
 * An address of the plugin alone is where one begins. `sub` is the answer of `readPage`, for a page that the menu doesn’t have. One that is only called as the thing it is
 * about, like the page above it, gets the readable ID of the page, so that the two can be told apart.
 */
export function viewOf(nav: Navigation, at: Route, sub?: Place | null): { at: Route; place: Place | null } | null {
  if (nav.plugin !== at.plugin || nav.stage !== at.stage) return null;
  const has = (place: Place) => !at.tab || place.tabs.some(t => t.id === at.tab);
  if (!at.page) { if (at.settings) return nav.settings ? { at, place: null } : null; const first = firstOf(nav); return !has(first) ? null : { at: { ...at, page: first.page, thing: first.thing }, place: first }; }
  const place = placeOf(nav, at) ?? (sub && sub.page === at.page && sub.thing === at.thing && above(nav, sub) ? { ...sub, label: sub.label === above(nav, sub)!.label ? said(sub.page) : sub.label } : null);
  return place && has(place) && (!at.settings || place.settings) ? { at, place } : null;
}
/** The page that this one is under. */
const above = (nav: Navigation, place: Place) => place.under ? placeOf(nav, place.under) : null;
/** The way back that stands before the title: from the settings of one thing to that thing, and from a page to the one it is under. */
export function trailOf(nav: Navigation, at: Route, place: Place | null): { label: string; href: string; place: Place } | null {
  const to = place && (at.settings ? place : above(nav, place)); return to ? { label: to.label, href: addressOf({ plugin: at.plugin, page: to.page, thing: to.thing, stage: at.stage }), place: to } : null;
}

const ROOT = '#/plugins/';
/** The address of a view. The first tab, Production and nothing open are left out, so that each view has one address. */
export function addressOf(at: Partial<Route> & { plugin: string }, first?: string): string {
  const path = [at.plugin, at.page, at.thing, at.settings ? 'settings' : null].filter(p => p).join('/');
  const more = [at.tab && at.tab !== first && `tab=${at.tab}`, at.open && `open=${encodeURIComponent(at.open)}`, at.stage && at.stage !== 'production' && `stage=${at.stage}`].filter(Boolean).join('&');
  return `${ROOT}${path}${more && `?${more}`}`;
}
/** What an address means, or null when it isn’t one of a plugin. It is only read here. Whether there is such a page, and for whom, is the server’s to say. */
export function routeOf(hash: string): Route | null {
  if (!hash.startsWith(ROOT)) return null;
  const [path = '', query = ''] = hash.slice(ROOT.length).split(/\?(.*)/s), parts = path.replace(/\/$/, '').split('/'), settings = parts.length > 1 && parts.at(-1) === 'settings';
  if (settings) parts.pop();
  const [plugin, page = null, thing = null] = parts, asked = new URLSearchParams(query), stage = asked.get('stage') ?? 'production', tab = asked.get('tab'), open = asked.get('open');
  // Settings are of all, or of one thing. An address that says more, or says it otherwise, isn’t one of ours.
  if (!isId(plugin) || parts.length > 3 || page !== null && !isPage(plugin, page) || thing !== null && !(isSegment(thing) && isSegment(page)) || settings && !!page !== !!thing || !STAGES.includes(stage as Stage) || tab !== null && !isId(tab) || open !== null && !(open && open.length <= 128)) return null;
  return { plugin, page, thing, settings, stage: stage as Stage, tab: settings ? null : tab, open: settings ? null : open };
}
/** The same place on another stage. What was open belongs to the stage it was sent on. */
export const onStage = (at: Route, stage: Stage): string => addressOf({ ...at, stage, open: null });
/** Where someone goes who chose another stage and hasn’t got this view there: the same page without its tab, or else where one begins on that stage. For a choice of stage only. An address that leads nowhere is left as it is. */
export const nearest = (nav: Navigation, at: Route, sub?: Place | null): string => addressOf(viewOf(nav, { ...at, tab: null }, sub) ? { ...at, tab: null } : { plugin: at.plugin, stage: at.stage });
