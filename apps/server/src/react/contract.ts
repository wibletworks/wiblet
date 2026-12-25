/** What Wiblet gives a template, and what it expects back. The same as a project’s own contract.ts. */
export type Body = { [fieldId: string]: unknown };
export type Records = { [id: string]: Body };
export type Look = (fieldId: string, value: string) => { label: string; src?: string } | string;
export interface KeptPage { id: string; path: string; title: string; template: string; values: Body }
export interface MenuLink { label: string; href: string; here: boolean }
export interface Site { pages: { [id: string]: KeptPage }; menus: { [id: string]: MenuLink[] }; details: Body; design: Body }
export interface Request { path: string; records: Records; purpose: 'preview' | 'public'; look: Look; site: Site; page: KeptPage | null }
export interface Occurrence { id: string; fieldIds: string[] }
export interface Rendered { html: string; occurrences: Occurrence[] }
