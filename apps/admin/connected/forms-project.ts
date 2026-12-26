// A host-owned profile of extendPages. Project data never supplies a request, link or renderer.
import { addressOf, asksMenu, readNavigation, routeOf, type Route } from '../src/plugin-navigation.ts';
import { resolvePage, type Access, type Catalogue } from '../src/plugin-pages.ts';
import { installedFormsReader, type InstalledFormsHost } from './installed-forms-reader.ts';

export interface FormsProject {
  catalogue: Catalogue;
  access: Access;
  siteName: string;
  // The central host binds this immutable snapshot to one authenticated inventory.
  revision: string;
  forms: readonly string[];
}

export function profiles(source: FormsProject | undefined, revision: string) {
  if (!source || !revision || source.revision !== revision) return [];
  const { catalogue, access, forms } = source;
  if (catalogue.reg.plugin !== 'forms' || catalogue.reg.stage !== 'test' || catalogue.reg.table !== 'enquiry'
    || !forms.length || forms.length > 8 || new Set(forms).size !== forms.length) return [];
  return (catalogue.project?.pages ?? []).flatMap(page => {
    const view = resolvePage(catalogue, access, page.id);
    const block = page.blocks.at(-1);
    if (view?.page !== page || page.move || page.read !== 'read' || block?.kind !== 'table'
      || block.columns.length !== 1 || block.columns[0]?.field !== 'form') return [];
    return [{ page, size: block.size, column: block.columns[0].label }];
  });
}
export type Profile = ReturnType<typeof profiles>[number];

export function projectRoute(hash: string, source: FormsProject | undefined, revision: string) {
  const at = routeOf(hash);
  return at && at.stage === 'test' && at.plugin === 'forms' && !at.thing && !at.open && !at.settings
    && addressOf(at) === hash && profiles(source, revision).some(p => p.page.id === at.page) ? at : null;
}

// Derive tabs and labels from the current native menu. Never copy its counts into another view.
export function projectMenu(raw: unknown, source: FormsProject, revision: string) {
  const nav = readNavigation(raw, { stage: 'test', plugin: 'forms' });
  if (!nav) return raw;
  const permitted = nav.groups.flatMap(g => g.items).filter(p => p.page === 'one' && p.thing && source.forms.includes(p.thing));
  const tabs = [...new Map(permitted.flatMap(p => p.tabs.map(({ id, label, tone }) => [id, { id, label, tone }] as const))).values()];
  if (!tabs.length) return raw;
  const items = profiles(source, revision).map(({ page }) => ({
    page: page.id, label: page.title, tabs: tabs.map(t => t.id), tabDetails: tabs, actions: [],
    read: { id: 'forms.read', right: 'read', version: 1, available: true }
  }));
  if (!items.length) return raw;
  const original = raw as { groups: unknown[] };
  const combined = { ...original, groups: [...original.groups, { label: source.siteName, items }] };
  return readNavigation(combined, nav) ? combined : raw;
}

export interface SummaryLine { id: string; name: string; form: string; version: number; href: string }
export function matches(line: SummaryLine, query: string) {
  return [line.name, line.form, 'Version ' + line.version].some(s => s.toLowerCase().includes(query.trim().toLowerCase()));
}

export async function projectRows(at: Route, source: FormsProject, host: InstalledFormsHost & { revision: string }, signal: AbortSignal) {
  const live = () => !signal.aborted && host.current() && !!projectRoute(addressOf(at), source, host.revision);
  const requireLive = () => { if (!live()) throw Error('Unavailable'); };
  requireLive();
  const scoped = { current: live, read: (wire: string, stop: AbortSignal) => host.read(wire, AbortSignal.any([signal, stop])) };
  const root = installedFormsReader('#/plugins/forms?stage=test', scoped)!;
  const raw = await root.ask(asksMenu('test'));
  root.close();
  const menu = readNavigation(projectMenu(raw, source, host.revision), at);
  const items = menu?.groups.flatMap(g => g.items) ?? [];
  const view = items.find(p => p.page === at.page);
  const tab = at.tab ?? view?.tabs[0]?.id;
  if (!view || !tab || !view.tabs.some(t => t.id === tab)) throw Error('Unavailable');
  // Replay only this validated, revision-local menu for the native decoders. Each records
  // request still goes to the host for a separate form and permission check.
  const request = JSON.stringify(asksMenu('test')), snapshot = JSON.stringify(raw);
  const bound = {
    current: live,
    read: (wire: string, stop: AbortSignal) => wire === request ? Promise.resolve(snapshot) : scoped.read(wire, stop)
  };
  const result: SummaryLine[] = [];
  for (const place of items) {
    if (!place.thing || !source.forms.includes(place.thing) || !place.tabs.some(t => t.id === tab)) continue;
    requireLive();
    const target = { ...at, page: place.page, thing: place.thing, tab, open: null };
    const reader = installedFormsReader(addressOf(target, place.tabs[0]?.id), bound)!;
    try {
      await reader.ask(asksMenu('test'));
      const rows = await reader.submissions();
      rows.forEach((row, index) => result.push({
        id: place.thing + '-' + row.ref, name: 'Submission ' + (index + 1), form: place.label,
        version: row.version, href: addressOf({ ...target, open: row.ref }, place.tabs[0]?.id)
      }));
    } finally { reader.close(); }
  }
  requireLive();
  return result;
}
