// What a site’s code says of its components: the variants there are, what each follows, and where each stands. The code writes it as short lines
// (apps/server/src/react/fields.ts and wiblet.ts). Whoever wrote that code may mean harm, so a line counts only if it is one of these four, letter by letter.
// A server and a browser read them here, so an agent and a person are told the same.

export interface ComponentCatalogue {
  aliases: { id: string; target: string }[];
  variants: { component: string; variant: string; uses: string[] }[];
  placements: { id: string; region: 'body' | 'shell'; component: string; variant: string; edits: { setting: string; field: string }[] }[];
  /** Where a placement was drawn while the code was tried. `path` is the page’s own, for one that is in the code. */
  seen: { placement: string; template: string; path?: string }[];
  /** Some of it was left out: there is more than is kept, or a line that isn’t one of these. */
  partial: boolean;
}

/** The code keeps so many lines of each half, what it declares and what was drawn, and one more if there were others. */
const HALF = 200, LETTERS = 400;
/** The lines as they are, bounded, from the parts that a template exports. Null for one that declares no components. It runs beside the site’s code and never calls it. */
export function componentLines(parts: unknown): string[] | null {
  const its = parts === null || typeof parts !== 'object' ? undefined : Object.getOwnPropertyDescriptor(parts, 'componentReport'), given: unknown = its && !its.enumerable ? its.value : undefined;
  if (!Array.isArray(given)) return null;
  return Array.from({ length: Math.min(given.length, 2 * (HALF + 1)) }, (_, n) => { const line: unknown = given[n]; return typeof line === 'string' && line.length <= LETTERS ? line : ''; });
}

const ID = '[a-z][a-z0-9-]*', NAME = '[A-Za-z0-9_-]+', LINE = {
  alias: new RegExp(`^Alias (${ID}) uses (${ID})$`),
  variant: new RegExp(`^Variant (${ID})/(${ID})(?: uses (${ID}(?:, ${ID})*))?$`),
  placement: new RegExp(`^Placement (${ID}) in (body|shell) uses (${ID})/(${ID})(?: edits (${ID}=${ID}(?:, ${ID}=${ID})*))?$`),
  seen: new RegExp(`^Observed (${ID}) on (${NAME})(?: at (/[-A-Za-z0-9_./%~]*))?$`),
};
/** What the lines say, or null if there are none. */
export function catalogueOf(lines: unknown): ComponentCatalogue | null {
  if (!Array.isArray(lines) || !lines.length) return null;
  const all: ComponentCatalogue = { aliases: [], variants: [], placements: [], seen: [], partial: lines.length > 2 * (HALF + 1) };
  for (const line of new Set(lines.slice(0, 2 * (HALF + 1)) as unknown[])) {
    if (typeof line !== 'string' || line.length > LETTERS) { all.partial = true; continue; }
    let m: RegExpExecArray | null;
    if ((m = LINE.alias.exec(line))) all.aliases.push({ id: m[1]!, target: m[2]! });
    else if ((m = LINE.variant.exec(line))) all.variants.push({ component: m[1]!, variant: m[2]!, uses: m[3]?.split(', ') ?? [] });
    else if ((m = LINE.placement.exec(line))) all.placements.push({ id: m[1]!, region: m[2] as 'body' | 'shell', component: m[3]!, variant: m[4]!, edits: m[5]?.split(', ').map(e => { const [setting, field] = e.split('='); return { setting: setting!, field: field! }; }) ?? [] });
    else if ((m = LINE.seen.exec(line))) all.seen.push({ placement: m[1]!, template: m[2]!, ...(m[3] === undefined ? {} : { path: m[3] }) });
    else all.partial = true;
  }
  if (all.seen.length > HALF || all.aliases.length + all.variants.length + all.placements.length > HALF) all.partial = true;
  return all;
}

/** A collection as a person or an agent was told of it. Only what is in here is ever named to them. */
export interface KnownCollection { part?: string | undefined; fields: { id: string; label: string }[]; templates?: { id: string; label: string }[] | undefined }
export interface ComponentSetting { id: string; label: string; /** Names that the site’s code gives it on the way, the component’s own first. */ through?: string[] }
export interface ComponentPlacement { id: string; region: 'body' | 'shell'; /** Page fields that change it only here. */ edits: { field: string; label: string; /** The one of theirs that it changes. Left out if they weren’t told of it. */ setting?: string }[]; seen: { template: string; label: string; path?: string }[] }
export interface ComponentVariant { id: string; settings: ComponentSetting[]; /** It follows a setting that isn’t among theirs, or that no page draws yet. */ more?: true; placements: ComponentPlacement[] }
export interface ComponentEntry { id: string; variants: ComponentVariant[] }
export interface ComponentList { components: ComponentEntry[]; /** There can be more than is listed. */ partial: boolean }

/**
 * The components in words that this person or agent has already been given. `whole` is for someone who may read all of the site. For anyone else a placement
 * counts only if it was drawn on a template that is theirs or if the design is, and a component only if something of it is left.
 */
export function componentsFor(all: ComponentCatalogue, collections: KnownCollection[], whole: boolean): ComponentList {
  const pages = collections.find(c => c.part === 'pages'), design = collections.find(c => c.part === 'design'), templates = new Map(pages?.templates?.map(t => [t.id, t.label])), targets = new Map(all.aliases.map(a => [a.id, a.target]));
  const setting = (id: string): ComponentSetting | undefined => {
    const way = new Set<string>(); let at = id;
    for (let to; (to = targets.get(at)) !== undefined && !way.has(at); at = to) way.add(at);
    const field = design?.fields.find(f => f.id === at);
    return field && { id: at, label: field.label, ...(way.size ? { through: [...way] } : {}) };
  };
  const placement = (p: ComponentCatalogue['placements'][number]): ComponentPlacement[] => {
    const seen = all.seen.flatMap(s => s.placement !== p.id ? [] : templates.has(s.template) || whole ? [{ template: s.template, label: templates.get(s.template) ?? s.template, ...(s.path === undefined || !whole ? {} : { path: s.path }) }] : []);
    if (!whole && !design && !seen.length) return [];
    return [{ id: p.id, region: p.region, seen, edits: p.edits.flatMap(({ setting: id, field }) => { const its = pages?.fields.find(f => f.id === field); return its ? [{ field, label: its.label, ...(setting(id) ? { setting: id } : {}) }] : []; }) }];
  };
  const components = new Map<string, ComponentEntry>();
  for (const { component, variant, uses } of all.variants) {
    const settings = uses.flatMap(id => setting(id) ?? []), placements = all.placements.filter(p => p.component === component && p.variant === variant).flatMap(placement);
    if (!whole && !settings.length && !placements.length) continue;
    const its = components.get(component) ?? { id: component, variants: [] }; components.set(component, its);
    its.variants.push({ id: variant, settings, ...(settings.length < uses.length ? { more: true as const } : {}), placements });
  }
  return { components: [...components.values()], partial: all.partial || !whole };
}
