import type { IconName } from './ui/icons.tsx';

// What the server says a plugin has for this person on this stage, and the addresses of it. The one place that reads that answer, so that no
// screen has to. docs/architecture/02b-plugin-navigation.md says where it comes from. Nothing here is a right: the server checks each page,
// each record and each operation again when it is asked for.

/** In the order of a menu. The first a person has is where they begin. */
export const STAGES = ['production', 'test', 'dev'] as const;
export type Stage = typeof STAGES[number];
/** One of the plugin’s operations, for whoever draws a button for it. `why` is there when it can’t be used now. */
export interface Offer { id: string; right: string; version: number; label: string; why?: string }
export interface Tab { id: string; label: string }
/** A page, or one page of many when it is about a `thing`, such as one form. */
export interface Place { page: string; thing: string | null; label: string; count?: number; word?: string; read: string; tabs: Tab[]; actions: Offer[]; under?: { page: string; thing: string | null }; settings: boolean }
export interface Navigation {
  plugin: string; name: string; icon: IconName; place: 'visitors' | 'content' | 'site'; stage: Stage; stages: Stage[];
  /** What it has several of, such as form and Forms. */
  things: { one: string; many: string } | null;
  groups: { label?: string; items: Place[] }[]; /** This person may change what counts for all of it. */ settings: boolean;
}
/** Where someone is. With `settings` and no page, it is the settings of all. */
export interface Route { plugin: string; page: string | null; thing: string | null; settings: boolean; stage: Stage; tab: string | null; open: string | null }

const SEGMENT = /^[a-z][a-z0-9-]{0,60}$/, KEPT = ['settings', 'site', 'plugins', 'admin', 'project'], MOST = 128;
const plain = (x: unknown): x is { [key: string]: unknown } => !!x && typeof x === 'object' && !Array.isArray(x);
/** Stops at the first thing that isn’t as agreed. A menu is whole or it isn’t there: one with a page missing would say that there is none. */
class Not extends Error {}
const need = (ok: unknown): asserts ok => { if (!ok) throw new Not(); };
const words = (x: unknown, most: number): string => { need(typeof x === 'string' && x.trim() && x.length <= most); return x; };
const segment = (x: unknown): string => { need(typeof x === 'string' && SEGMENT.test(x) && !KEPT.includes(x)); return x; };
const list = (x: unknown, most: number): unknown[] => { need(Array.isArray(x) && x.length <= most); return x; };
const said = (id: string) => { const last = id.split('.').at(-1)!.replaceAll('-', ' '); return last[0]!.toUpperCase() + last.slice(1); };
/** Names a server may leave out until it has them. */
const or = <T>(x: unknown, read: (x: unknown) => T, otherwise: T): T => x === undefined ? otherwise : read(x);
/** The icons a plugin may name. Any other is the general one, so that a newer server doesn’t cost someone the menu. */
const ICONS: { [name: string]: IconName } = { entries: 'entries', structure: 'structure', person: 'person', agent: 'agent', details: 'details', document: 'document', film: 'film', calendar: 'calendar', text: 'text', lines: 'lines' };
const WHY: { [why: string]: string } = { unbuilt: 'Not available yet', away: 'Not available just now' };

function offer(x: unknown): Offer {
  need(plain(x) && typeof x.available === 'boolean' && Number.isSafeInteger(x.version));
  const id = words(x.id, 200);
  return { id, right: words(x.right, 80), version: x.version as number, label: or(x.label, l => words(l, 40), said(id)), ...(x.available ? {} : { why: WHY[String(x.why)] ?? WHY.unbuilt! }) };
}
const spot = (x: unknown) => { need(plain(x)); return { page: segment(x.page), thing: x.thing === undefined || x.thing === null ? null : segment(x.thing) }; };
function place(x: unknown): Place {
  const at = spot(x); need(plain(x) && plain(x.read)); const count = x.count;
  need(count === undefined || Number.isSafeInteger(count) && (count as number) >= 0);
  return {
    ...at, label: words(x.label, 40), read: offer(x.read).id, settings: x.settings === true, ...(count === undefined ? {} : { count: count as number }), ...(x.word === undefined ? {} : { word: words(x.word, 24) }), ...(x.under === undefined ? {} : { under: spot(x.under) }),
    tabs: list(x.tabs, 6).map(t => plain(t) ? { id: segment(t.id), label: words(t.label, 24) } : { id: segment(t), label: t === 'aside' ? 'Set aside' : said(segment(t)) }), actions: list(x.actions, 2).map(offer),
  };
}
const byName = (a: Place, b: Place) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }) || (a.thing! < b.thing! ? -1 : 1);

/** The answer to `menu`, or null where there is nothing for this person or it isn’t as agreed. What was asked for has to be what it is about, so that a late answer for another stage is never shown under this one. */
export function readNavigation(x: unknown, asked: { plugin: string; stage: Stage }): Navigation | null {
  try {
    need(plain(x) && x.v === 1 && x.status === 'ok' && x.plugin === asked.plugin && plain(x.stage) && x.stage.at === asked.stage);
    const stages = list(x.stage.of, STAGES.length); need(stages.includes(asked.stage) && stages.every(s => STAGES.includes(s as Stage)));
    need(x.place === 'visitors' || x.place === 'content' || x.place === 'site');
    const groups = list(x.groups, 4).map(g => { need(plain(g)); const items = list(g.items, 12 * MOST).map(place); need(items.length); return { ...(g.label === undefined ? {} : { label: words(g.label, 80) }), items: items.every(i => i.thing) ? [...items].sort(byName) : items }; });
    const all = groups.flatMap(g => g.items); need(all.length && new Set(all.map(i => `${i.page} ${i.thing}`)).size === all.length && new Set(all.flatMap(i => i.thing ?? [])).size <= MOST);
    const things = x.things; need(things === undefined || plain(things));
    const many = groups.find(g => g.label && g.items.every(i => i.thing))?.label;
    return {
      plugin: asked.plugin, name: or(x.name, n => words(n, 40), said(asked.plugin)), icon: ICONS[String(x.icon)] ?? 'extension', place: x.place, stage: asked.stage, stages: STAGES.filter(s => stages.includes(s)),
      things: things ? { one: words(things.one, 24), many: words(things.many, 24) } : many ? { one: 'one', many } : null, groups, settings: x.settings === true,
    };
  } catch (e) { if (e instanceof Not) return null; throw e; }
}

const every = (nav: Navigation) => nav.groups.flatMap(g => g.items);
/** Where someone is in it, or null when there is nothing for them there: it is gone, was never there or isn’t theirs, and nobody is told which. */
export const placeOf = (nav: Navigation, at: Pick<Route, 'page' | 'thing'>): Place | null => every(nav).find(i => i.page === at.page && i.thing === at.thing) ?? null;
/** One page about one thing, or about nothing in particular, needs no menu. What the menu has besides stands in the head of that page then. */
export const hasMenu = (nav: Navigation) => { const all = every(nav); return all.length > 2 || new Set(all.flatMap(i => i.thing ?? [])).size > 1 || all.filter(i => !i.thing).length > 1; };
/** Where one begins: the first page, or the thing itself where there is only one of it, which has the same in it and a name. */
export const firstOf = (nav: Navigation): Place => { const all = every(nav); return (hasMenu(nav) ? undefined : all.find(i => i.thing)) ?? all[0]!; };

/** What an address comes to for this person: where it is and the page there, or null when they have nothing at it. An address of the plugin alone is where one begins. */
export function viewOf(nav: Navigation, at: Route): { at: Route; place: Place | null } | null {
  if (!at.page) { if (at.settings) return nav.settings ? { at, place: null } : null; const first = firstOf(nav); return { at: { ...at, page: first.page, thing: first.thing }, place: first }; }
  const place = placeOf(nav, at);
  return place && (!at.settings || place.settings) ? { at, place } : null;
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
  if (!plugin || parts.length > 3 || !parts.every(p => SEGMENT.test(p) && !KEPT.includes(p)) || settings && !!page !== !!thing || !STAGES.includes(stage as Stage) || tab !== null && !SEGMENT.test(tab) || open !== null && !(open && open.length <= 128)) return null;
  return { plugin, page, thing, settings, stage: stage as Stage, tab: settings ? null : tab, open: settings ? null : open };
}
/** The same place on another stage. What was open belongs to the stage it was sent on. */
export const onStage = (at: Route, stage: Stage): string => addressOf({ ...at, stage, open: null });
