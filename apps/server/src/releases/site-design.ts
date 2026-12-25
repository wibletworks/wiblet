// SPDX-License-Identifier: MIT
// Built into the page design of a site whose project has pages, menus or settings of its own, beside template.ts. A site without
// them never gets this file, so its design stays the very one it was. It only draws: nothing else of the server may be used here.
import type { Body, PageLink, PageTemplate } from '../../../admin/src/contracts.ts';
import { DESIGN, DETAILS, MENU, MENUS, PAGE, wholeSite, type KeptPage, type Site, type WholeSite } from '../../../admin/src/site.ts';
import type { Look, SiteDesign } from './drawing.ts';
import { designOf, type Template } from './template.ts';

type Records = { [id: string]: Body };
type Has = { id: string; type: string };
/** The project’s `parts`, as far as pages are drawn from them. */
export interface DrawnParts { templates: { id: string; fields: string[] }[]; pages: Has[]; menus: string[]; details: Has[]; design: Has[] }
interface SiteTemplate {
  pages(records: Records, site: Site): PageLink[];
  render(request: { path: string; records: Records; purpose: 'public'; look: Look; site: Site; page: KeptPage | null }): { html: string };
}

export function siteDesign(site: string, schema: { titleField: string; fields: Has[] }, parts: DrawnParts, template: SiteTemplate): SiteDesign {
  const plain = designOf(site, schema, template as unknown as Template), templates = parts.templates as PageTemplate[];
  const inOrder = (records: Records): [string, Body][] => Object.entries(structuredClone(records)).sort(([a], [b]) => a < b ? -1 : 1);
  const ordered = (records: Records): Records => Object.fromEntries(inOrder(records).map(([id, body]) => [id, Object.fromEntries(schema.fields.filter(f => Object.hasOwn(body, f.id)).map(f => [f.id, body[f.id]!]))]));
  const full = (fields: string[], body: Body = {}): Body => Object.fromEntries(fields.map(f => [f, body[f] ?? null]));
  // Every declared menu and setting is there, if only empty, so a page is the same whether nobody filled one in or nobody published it yet.
  const kept = (given: Records): Records => {
    const all = inOrder(given), of = (id: string) => given[id] && structuredClone(given[id]);
    return { ...Object.fromEntries(all.filter(([id]) => !id.includes('_')).map(([id, body]) => [id, full([...Object.values(PAGE), ...parts.pages.map(f => f.id)], body)])),
      ...Object.fromEntries(parts.menus.map(id => [MENUS + id, { [MENU.items]: of(MENUS + id)?.[MENU.items] ?? [] }])), [DETAILS]: full(parts.details.map(f => f.id), of(DETAILS)), [DESIGN]: full(parts.design.map(f => f.id), of(DESIGN)) };
  };
  // Every page is asked for by itself, with the same content each time.
  let last: { records: Records; given: Records | undefined; whole: WholeSite } | undefined;
  const whole = (records: Records, given: Records | undefined): WholeSite => {
    if (last?.records !== records || last.given !== given) last = { records, given, whole: wholeSite(template, templates, ordered(records), kept(given ?? {})) };
    return last.whole;
  };
  const draw = (path: string, records: Records, look: Look, given: Records | undefined) => template.render({ path, records: ordered(records), purpose: 'public', look, ...whole(records, given).at(path) }).html;
  const named = (records: Records) => ({ path, label, entry }: { path: string; label: string; entry?: string }): PageLink => {
    const own = entry === undefined ? path.split('/').find(part => Object.hasOwn(records, part)) : undefined;
    return { path, label: own === undefined ? label : String(records[own]![schema.titleField] ?? label) };
  };
  return {
    contract: { ...plain.contract, parts: { templates: Object.fromEntries(templates.map(t => [t.id, t.fields])), fields: Object.fromEntries([...parts.pages, ...parts.details, ...parts.design].map(f => [f.id, { type: f.type }])), menus: parts.menus } },
    pages: (records, given) => whole(records, given).pages.map(named(records)),
    render: (path, records, look, given) => whole(records, given).pages.some(p => p.path === path) ? draw(path, records, look, given) : null,
    missing(records, look, given) {
      const taken = new Set(whole(records, given).pages.map(p => p.path));
      let nowhere = '/not-found';
      while (taken.has(nowhere)) nowhere += '-';
      try { const html = draw(nowhere, records, look, given); if (/^<!doctype html>/i.test(html)) return html; } catch { /* It isn’t asked to draw one. */ }
      return NOT_FOUND;
    },
    lost: (records, given) => whole(records, given).lost,
  };
}
const NOT_FOUND = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page not found</title></head><body><h1>Page not found</h1></body></html>';
