import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// A small invented site whose project keeps pages, menus, details and design settings, written to a folder of its own.
const text = (id: string, label: string, more = {}) => ({ id, label, type: 'text', ...more });
export const manifest = () => ({
  format: 1, id: 'lantern-walk', name: 'Lantern Walk', template: 'site.ts', fixtures: 'fixtures.json',
  schema: { label: 'Walk', plural: 'Walks', titleField: 'title', fields: [text('title', 'Title', { display: 'title' }), { id: 'starts', label: 'Starts', type: 'date' }, { id: 'cover', label: 'Cover', type: 'image' }] },
  parts: {
    pages: {
      fields: [text('lead', 'Opening line'), { id: 'words', label: 'Words', type: 'long-text' }, { id: 'poster', label: 'Poster', type: 'image' }] as { [part: string]: unknown }[],
      templates: [{ id: 'front', label: 'Front page', fields: ['lead', 'poster'] }, { id: 'plain', label: 'Words', help: 'A heading and text.', fields: ['lead', 'words'] }] as { id: string; label: string; help?: string; fields: string[] }[],
      start: [{ id: 'home', path: '/', title: 'Tonight', template: 'front', values: { lead: 'Bring a coat.', poster: { asset: 'lamp', alt: 'A paper lamp' } } }, { id: 'about', path: '/about', title: 'About', template: 'plain' }] as { [part: string]: unknown }[],
    },
    menus: [{ id: 'main', label: 'Main menu', start: [{ label: 'Tonight', entry: 'home' }, { label: 'About', entry: 'about' }, { label: 'Write', href: 'mailto:hello@example.test' }] }, { id: 'foot', label: 'Foot of the page' }] as { [part: string]: unknown }[],
    details: { fields: [text('phone', 'Phone')] as { [part: string]: unknown }[], start: { phone: '01 234' } as { [field: string]: unknown } },
    design: { fields: [{ id: 'accent', label: 'Accent', type: 'colour' }, { id: 'corners', label: 'Corners', type: 'option', of: [{ value: 'round', label: 'Round' }, { value: 'square', label: 'Square' }] }] as { [part: string]: unknown }[], start: { accent: '#1d2526', corners: 'square' } as { [field: string]: unknown } },
  },
  records: {}, pictures: [{ id: 'lamp', label: 'Lamp', file: 'lamp.svg' }],
});
export type Manifest = ReturnType<typeof manifest>;
export const TEMPLATE = `
const esc = (v: any) => String(v ?? '').replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
export const pages = (records: any) => Object.entries<any>(records).map(([id, r]) => ({ path: '/walks/' + id, label: r.title || 'A walk' }));
export function render({ path, records, purpose, look, site, page }: any) {
  const occurrences: any[] = [];
  const mark = (id: string, entry: string, ...fieldIds: string[]) => { if (purpose !== 'preview') return ''; occurrences.push({ id: 'part:' + id, entry, fieldIds }); return ' data-wb-occurrence="part:' + id + '"'; };
  const { menus = {}, details = {}, design = {} } = site ?? {};
  const menu = (id: string) => (menus[id] ?? []).map((l: any) => '<a href="' + esc(l.href) + '"' + (l.here ? ' aria-current="page"' : '') + '>' + esc(l.label) + '</a>').join('');
  const picture = (field: string, v: any) => { const t = v?.asset ? look(field, v.asset) : null; return t?.src ? '<img src="' + t.src + '" alt="' + esc(v.alt) + '">' : ''; };
  const [, , id] = path.split('/'), walk = path.startsWith('/walks/') ? records[id] : undefined, text = (id: string, field: string, v: any) => v ? '<p' + mark(field, id, field) + '>' + esc(v) + '</p>' : '';
  const main = page ? '<h1' + mark('title', page.id, 'page_title') + '>' + esc(page.title) + '</h1>' + text(page.id, 'lead', page.values.lead) + text(page.id, 'words', page.values.words) + picture('poster', page.values.poster)
    + (page.template === 'front' ? '<ul>' + pages(records).map(p => '<li><a href="' + p.path + '">' + esc(p.label) + '</a>').join('') + '</ul>' : '')
    : walk ? '<h1' + mark('title', id, 'title') + '>' + esc(walk.title) + '</h1>' + text(id, 'starts', walk.starts) + picture('cover', walk.cover) : '<h1>There is nothing here</h1>';
  return { occurrences, html: '<!doctype html><html lang="en"><head><title>' + esc(page?.title ?? walk?.title) + '</title><style>:root{--accent:' + (design.accent ?? '#333333') + ';--corners:' + (design.corners === 'round' ? '9px' : '0') + '}</style></head><body><nav' + (menus.main ? mark('main', 'menu_main', 'menu_items') : '') + '>' + menu('main') + '</nav><main>' + main + '</main><footer>' + menu('foot') + text('site_details', 'phone', details.phone) + '</footer></body></html>' };
}
`;
const LAMP = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path d="M1 1h2v2H1z"/></svg>';
const FIXTURES = { dusk: { title: 'Dusk', starts: '2027-02-01', cover: { asset: 'lamp', alt: '' } }, dawn: { title: 'Dawn', starts: null, cover: null } };

/** Writes it, with what `change` makes of its manifest and of its template, and gives the folder. */
export function project({ change = () => {}, template = TEMPLATE, fixtures = FIXTURES }: { change?: (m: Manifest) => void; template?: string; fixtures?: object } = {}): string {
  const at = join(mkdtempSync(join(tmpdir(), 'wiblet-parts-')), 'site'), m = manifest();
  change(m); mkdirSync(at);
  for (const [name, holds] of Object.entries({ 'wiblet.json': JSON.stringify(m, null, 2), 'site.ts': template, 'fixtures.json': JSON.stringify(fixtures, null, 2), 'lamp.svg': LAMP })) writeFileSync(join(at, name), holds);
  return at;
}
export const remove = (at: string) => rmSync(dirname(at), { recursive: true, force: true });
