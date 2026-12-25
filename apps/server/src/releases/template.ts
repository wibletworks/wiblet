// SPDX-License-Identifier: MIT
// Built into the page design of an imported site, together with the site’s own template. It only draws: nothing else of the server may be used here.
import type { Body, PageLink } from '../../../admin/src/contracts.ts';
import type { Look, SiteDesign } from './drawing.ts';

type Records = { [id: string]: Body };
/** What an imported template exports, as `wiblet check` tests it. */
export interface Template {
  pages(records: Records): PageLink[];
  render(request: { path: string; records: Records; purpose: 'public'; look: Look }): { html: string };
}

export const NOT_FOUND = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page not found</title></head><body><h1>Page not found</h1></body></html>';

/** The site’s template as a page design. It needs every field the site was imported with, and a title for each record. */
export function designOf(site: string, schema: { titleField: string; fields: { id: string; type: string }[] }, template: Template): SiteDesign {
  // Records by ID and fields as in the schema, so what the template doesn’t sort never depends on what was added last.
  // It’s a new copy each time: a template that fills a gap in its input must not fill it in what was approved.
  const ordered = (records: Records): Records => Object.fromEntries(Object.entries(structuredClone(records)).sort(([a], [b]) => a < b ? -1 : 1)
    .map(([id, body]) => [id, Object.fromEntries(schema.fields.filter(f => Object.hasOwn(body, f.id)).map(f => [f.id, body[f.id]!]))]));
  const draw = (path: string, records: Records, look: Look) => template.render({ path, records: ordered(records), purpose: 'public', look }).html;
  // Every record’s page can have the same label in the editor, where only one is open. A list of releases shows them side by side.
  const named = (records: Records) => ({ path, label }: PageLink): PageLink => {
    const own = path.split('/').find(part => Object.hasOwn(records, part));
    return { path, label: own === undefined ? label : String(records[own]![schema.titleField] ?? label) };
  };
  const pages = (records: Records) => template.pages(ordered(records)).map(named(records));
  return {
    contract: { id: site, fields: Object.fromEntries(schema.fields.map(f => [f.id, { type: f.type, ...(f.id === schema.titleField ? { required: true as const } : {}) }])) },
    pages,
    render: (path, records, look) => pages(records).some(p => p.path === path) ? draw(path, records, look) : null,
    missing(records, look) {
      // The site’s own page for an address it doesn’t have, if its template draws one. It isn’t asked to, so it may stop.
      const taken = new Set(pages(records).map(p => p.path));
      let nowhere = '/not-found';
      while (taken.has(nowhere)) nowhere += '-';
      try { const html = draw(nowhere, records, look); return /^<!doctype html>/i.test(html) ? html : NOT_FOUND; } catch { return NOT_FOUND; }
    },
  };
}

/** The same design, on a site that may not have these fields yet. */
export function readyFor(design: SiteDesign, fields: string[]): SiteDesign {
  for (const id of fields) design.contract.fields[id]!.ready = true;
  return design;
}
