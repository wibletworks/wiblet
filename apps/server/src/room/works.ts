import { drawAll, vanishing, type Content, type Drawn, type SiteDesign } from '../releases/drawing.ts';

// What can be asked of a site’s own code. Each gets the modules that came along and what is given, both as copies.

export type Site = { default?: unknown; [name: string]: unknown };
type Work = (sites: Site[], given: any) => { value: unknown; bytes?: Buffer[] } | Promise<{ value: unknown; bytes?: Buffer[] }>;
const design = (site: Site | undefined) => ({ id: '', design: site!.default as SiteDesign });

/** `Drawn`, with its pages, the “not found” page after them and its files apart. `sizes` says for each page whether there is one. */
export interface DrawnAs { list: Drawn['list']; sizes: boolean[]; shows: Drawn['shows']; own: { path: string; type: string }[]; stopped?: string }
export const works: { [work: string]: Work } = {
  contract: ([site]) => ({ value: design(site).design.contract }),
  pages: ([site], { records, parts }: Content) => ({ value: design(site).design.pages(records, parts).map(({ path, label }) => ({ path, label })) }),
  lost: ([site], { records, parts }: Content) => ({ value: design(site).design.lost?.(records, parts) ?? [] }),
  draw([site], content: Content) {
    const { list, pages, missing, shows, files, stopped } = drawAll(design(site), content), all = stopped ? pages : [...pages, missing];
    return { value: { list, sizes: all.map(p => p !== null), shows, own: files.map(({ path, type }) => ({ path, type })), ...(stopped ? { stopped } : {}) } satisfies DrawnAs, bytes: [...all.filter(p => p !== null), ...files.map(f => f.bytes)] };
  },
  vanishing([before, after], { content, fieldIds, had }: { content: Content; fieldIds: string[]; had: { [fieldId: string]: string[] } }) {
    const has = new Map(Object.entries(had).map(([f, ids]) => [f, new Set(ids)]));
    return { value: vanishing(design(before), design(after), content, fieldIds, (recordId, fieldId) => has.get(fieldId)?.has(recordId) ?? false) };
  },
};
