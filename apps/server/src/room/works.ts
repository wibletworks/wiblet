import { check, pagesAs, publicPages, seen, wholeOf, type Drawable, type Template, type View } from '../checking.ts';
import { drawAll, vanishing, type Content, type Drawn, type SiteDesign } from '../releases/drawing.ts';
import { worthALook } from '../worth.ts';

// What can be asked of a site’s own code. Each gets the modules that came along and what is given, both as copies.

export type Site = { default?: unknown; [name: string]: unknown };
type Work = (sites: Site[], given: any) => { value: unknown; bytes?: Buffer[] } | Promise<{ value: unknown; bytes?: Buffer[] }>;
const design = (site: Site | undefined) => ({ id: '', design: site!.default as SiteDesign });

/** `Drawn`, with its pages, the “not found” page after them and its files apart. `sizes` says for each page whether there is one. */
export interface DrawnAs { list: Drawn['list']; sizes: boolean[]; shows: Drawn['shows']; own: { path: string; type: string }[]; stopped?: string }
export const works: { [work: string]: Work } = {
  // ---- Of a project’s template ----
  template([site, again]) {
    const { pages, render, parts } = site as Partial<Template>, where = (Object(parts) as { where?: unknown }).where;
    // Written down, `where` would be left out: it isn’t part of what people edit.
    return { value: { pages: typeof pages === 'function', render: typeof render === 'function', ...(parts === undefined ? {} : { parts: Object(parts) === parts ? { ...JSON.parse(JSON.stringify(parts) ?? 'null'), where } : parts }), again: JSON.stringify(parts) === JSON.stringify(again!.parts) } };
  },
  check: ([site], { p, real }: { p: Drawable; real: boolean }) => ({ value: check({ ...p, template: site as unknown as Template }, real) }),
  public: ([site], { p }: { p: Drawable }) => ({ value: publicPages({ ...p, template: site as unknown as Template }) }),
  view: ([site], { p, as }: { p: Drawable; as: View }) => ({ value: pagesAs({ ...p, template: site as unknown as Template }, as) }),
  worth: ([site], { p, manifest }: { p: Drawable; manifest: string }) => ({ value: worthALook({ ...p, template: site as unknown as Template }, { manifest }) }),
  seen: ([site], given: Parameters<typeof seen>[1]) => ({ value: seen(site as unknown as Template, given) }),
  /** Its pages, without drawing one. Too many or too long to be a site’s would hold up the program that asks. */
  listed: ([site], { parts, records, kept, held }: Pick<Parameters<typeof seen>[1], 'parts' | 'records' | 'kept' | 'held'>) => {
    const template = site as unknown as Template;
    // Which page is whose is for Wiblet to say. What else the code puts on its own pages is left behind, or it could hide one.
    const plainly = { ...template, pages: (...of: Parameters<Template['pages']>) => template.pages(...of).map(({ path, label }) => ({ path, label })) } as Template;
    const { pages } = wholeOf(plainly, parts, records, kept, held);
    if (!Array.isArray(pages) || pages.length > 20_000 || !pages.every(p => typeof p?.path === 'string' && p.path.length <= 1000)) throw new Error('This is no list of pages.');
    return { value: pages.map(({ path, label, entry }) => ({ path, label: typeof label === 'string' ? label.slice(0, 200) : '', theirs: entry !== undefined })) };
  },

  // ---- Of a page design, which is a template built for publishing ----
  contract: ([site]) => ({ value: design(site).design.contract }),
  pages: ([site], { records, parts, entries }: Content) => ({ value: design(site).design.pages(records, parts, entries).map(({ path, label }) => ({ path, label })) }),
  lost: ([site], { records, parts, entries }: Content) => ({ value: design(site).design.lost?.(records, parts, entries) ?? [] }),
  draw([site], content: Content) {
    const { list, pages, missing, shows, files, stopped } = drawAll(design(site), content), all = stopped ? pages : [...pages, missing];
    return { value: { list, sizes: all.map(p => p !== null), shows, own: files.map(({ path, type }) => ({ path, type })), ...(stopped ? { stopped } : {}) } satisfies DrawnAs, bytes: [...all.filter(p => p !== null), ...files.map(f => f.bytes)] };
  },
  vanishing([before, after], { content, fieldIds, had }: { content: Content; fieldIds: string[]; had: { [fieldId: string]: string[] } }) {
    const has = new Map(Object.entries(had).map(([f, ids]) => [f, new Set(ids)]));
    return { value: vanishing(design(before), design(after), content, fieldIds, (recordId, fieldId) => has.get(fieldId)?.has(recordId) ?? false) };
  },
};
