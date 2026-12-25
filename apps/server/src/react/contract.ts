// SPDX-License-Identifier: MIT
/** What Wiblet gives a template, and what it expects back. The same as a project’s own contract.ts. */
export type Body = { [fieldId: string]: unknown };
export type Records = { [id: string]: Body };
export interface Look {
  (fieldId: string, value: string): { label: string; src?: string; about?: string } | string;
  film?(value: unknown): string;
}
export interface KeptPage { id: string; path: string; title: string; template: string; values: Body }
export interface MenuLink { label: string; href: string; here: boolean }
export interface Site { pages: { [id: string]: KeptPage }; menus: { [id: string]: MenuLink[] }; details: Body; design: Body; collections?: { [id: string]: { titleField: string; entries: DrawnEntry[] } } }
/** One of a collection that an owner made in the admin. `values` has the fields that the site’s code asks for, and lacks what this person may not see. */
export interface DrawnEntry { id: string; path: string | null; title: string; titleField: string; values: Body }
export interface Request { path: string; records: Records; purpose: 'preview' | 'public'; look: Look; site: Site; page: KeptPage | null; /** Whose own page it is. */ entry?: DrawnEntry & { collection: string } | null }
export interface Occurrence { id: string; fieldIds: string[] }
export interface Rendered { html: string; occurrences: Occurrence[] }
