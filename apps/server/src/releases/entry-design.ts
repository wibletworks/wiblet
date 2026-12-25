// SPDX-License-Identifier: MIT
// Built into the page design of a site whose code draws collections made in the admin, round site-design.ts. A site without that never
// gets this file, so its design stays the very one it was. It only draws: nothing else of the server may be used here.
import type { Body, DrawnCollection } from '../../../admin/src/contracts.ts';
import { withEntries, type HeldEntries } from '../../../admin/src/entry-pages.ts';
import type { SiteDesign } from './drawing.ts';

type Drawn = Parameters<typeof withEntries<any, { html: string }>>[0];

/** `make` gives the design for a template. Every field that the code asks for is there, if only empty, so a page is the same whether nobody filled one in or nobody published it yet. */
export function entryDesign(make: (template: Drawn) => SiteDesign, collections: DrawnCollection[], template: Drawn): SiteDesign {
  const full = (held: HeldEntries): HeldEntries => Object.fromEntries(collections.filter(c => Object.hasOwn(held, c.id)).map(c => [c.id, { name: held[c.id]!.name, entries: Object.fromEntries(Object.entries(held[c.id]!.entries)
    .map(([id, body]) => [id, Object.fromEntries([held[c.id]!.name, ...c.fields.map(f => f.id)].map(f => [f, body[f] ?? null]))])) }]));
  const NONE: HeldEntries = {};
  let last: { given: HeldEntries; now: Drawn; records?: { [id: string]: Body }; as?: { [id: string]: Body } } = { given: NONE, now: withEntries(template, collections, {}) };
  const now: Drawn = { pages: (records, site) => last.now.pages(records, site), render: request => last.now.render(request) }, plain = make(now);
  /** The same records with other entries aren’t the same content, and the design inside goes by the records. */
  const as = (records: { [id: string]: Body }, given: HeldEntries = NONE) => {
    if (last.given !== given) last = { given, now: withEntries(template, collections, full(given)) };
    if (last.records !== records) { last.records = records; last.as = { ...records }; }
    return last.as!;
  };
  return {
    contract: { ...plain.contract, entries: Object.fromEntries(collections.map(c => [c.id, { ...(c.path === undefined ? {} : { path: c.path }), fields: Object.fromEntries(c.fields.map(f => [f.id, { type: f.type }])) }])) },
    pages: (records, parts, entries) => plain.pages(as(records, entries), parts),
    render: (path, records, look, parts, entries) => plain.render(path, as(records, entries), look, parts),
    missing: (records, look, parts, entries) => plain.missing(as(records, entries), look, parts),
    ...(plain.lost ? { lost: (records, parts, entries) => plain.lost!(as(records, entries), parts) } : {}),
  };
}
