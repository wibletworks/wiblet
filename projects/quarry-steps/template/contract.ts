/**
 * What Wiblet gives this template, and what it expects back. There is no published package to import these from yet,
 * so the project keeps its own copy. `wiblet check` tests the behaviour, not these types.
 */
export type Body = { [fieldId: string]: unknown };
/** By ID. A field missing from a body is one this person may not see. `null` and `''` are empty. */
export type Records = { [id: string]: Body };
/** What a field names: something to draw, or words to show an editor in its place. */
export type Look = (fieldId: string, value: string) => { label: string; src?: string } | string;
/** A page that someone edits in Wiblet. `values` has only the fields that its template shows. */
export interface KeptPage { id: string; path: string; title: string; template: string; values: Body }
/** `here` marks the page being drawn. */
export interface MenuLink { label: string; href: string; here: boolean }
/** What the project’s `parts` became on this site, by the IDs they have there. The menus are empty while `pages` runs. */
export interface Site { pages: { [id: string]: KeptPage }; menus: { [id: string]: MenuLink[] }; details: Body; design: Body }
/** `page` is the one kept at this path, if any. */
export interface Request { path: string; records: Records; purpose: 'preview' | 'public'; look: Look; site: Site; page: KeptPage | null }
export interface Page { path: string; label: string }
/** A part of the page an editor can choose, and the fields it leads to. The ID stays the same between drawings, and ends with the ID of whose fields they are. */
export interface Occurrence { id: string; fieldIds: string[] }
export interface Rendered { html: string; occurrences: Occurrence[] }
