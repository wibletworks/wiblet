import type { Occurrence, Page, Records, Rendered, Request, Site } from './contract.ts';
// The site's own files. Each import is an address: the file itself while someone edits, and one on the site for visitors.
import letters from '../brand/letters.woff';
import mark from '../brand/mark.svg';
import { exhibitions, pathOf, text } from './exhibitions.ts';
import { contact, kept, name, nav, settings } from './pages.ts';

/** What people edit of the site itself. Wiblet reads it when the project is checked, imported or updated. */
export const parts = kept.parts;

/** Every page these records make. Wiblet lists the pages that are edited there. The front page is one, unless the site has none at that address. */
export const pages = (records: Records, site: Site): Page[] => [
  ...Object.keys(records).map(id => ({ path: pathOf(id), label: 'Its own page' })), ...(Object.values(site.pages).some(p => p.path === '/') ? [] : [{ path: '/', label: 'Exhibitions' }]),
];

export function render(request: Request): Rendered {
  const { path, site, page } = request, occurrences: Occurrence[] = [], show = kept.show(request, occurrences), { part, picture, artist, dates, shown, list } = exhibitions({ ...request, occurrences });
  const own = shown.find(([id]) => path === pathOf(id));

  let title = 'Page not found', main = '<h1>Page not found</h1>';
  if (own) {
    const [id, body] = own;
    title = String(body.title || 'Exhibition');
    main = `<article>${part('div', 'cover', id, body, 'cover', 'No cover yet', picture('cover', 'cover'), ' class="cover"')}${part('h1', 'title', id, body, 'title', 'No title yet')}${artist('artist', id, body)}`
      + `${dates('page', id, body)}${part('p', 'summary', id, body, 'summary', 'No description yet', text, ' class="words"')}</article>`;
  } else if (page) {
    title = page.template === 'front' ? String(site.details.gallery || 'Quarry Steps') : page.title || 'Page';
    main = show(page);
  } else if (path === '/') {
    title = String(site.details.gallery || 'Quarry Steps');
    main = `<h1>Down the steps, mind the last one.</h1>${list()}`;
  }
  const lines = show(contact);
  return { html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${text(title)}</title><link rel="icon" href="${mark}"><style>${style}${show(settings)}</style></head>`
    + `<body><header><a href="/"><img src="${mark}" alt="">${show(name) || 'Quarry Steps'}</a>${show(nav)}</header><main>${main}</main>`
    + `<footer>${lines && `<p>${lines}</p>`}Quarry Steps is invented. So is everyone in it.</footer></body></html>`, occurrences };
}

const style = `@font-face{font-family:"Quarry Steps";src:url("${letters}");font-display:swap}:root{--accent:#1d2526;--paper:#eef0ec;--letters:Georgia,serif}*{box-sizing:border-box}body{margin:0;font:18px/1.6 var(--letters);color:#1d2526;background:var(--paper)}a{color:inherit}header,main,footer{max-width:820px;margin:0 auto;padding:20px 5vw}
header{display:flex;flex-wrap:wrap;gap:8px 28px;align-items:baseline;border-bottom:3px solid var(--accent)}header>a{display:inline-flex;align-items:center;gap:12px;font:27px/1.1 "Quarry Steps",var(--letters);color:var(--accent)}header>a img{width:32px;height:32px}nav ul{display:flex;flex-wrap:wrap;gap:4px 20px;margin:0}nav [aria-current]{color:var(--accent);font-weight:700}
footer{border-top:1px solid #1d2526;font-size:15px}footer span{margin-right:20px}h1{font-size:clamp(32px,5vw,54px);line-height:1.08;margin:.4em 0;overflow-wrap:anywhere}h2{margin:0;font-size:26px;color:var(--accent);overflow-wrap:anywhere}
p{margin:.2em 0}.by{font-size:22px;font-style:italic}.lead{font-size:22px}.hours{margin:1em 0;padding-left:16px;border-left:3px solid var(--accent)}.words{margin-top:1em;white-space:pre-wrap}.cover{overflow:hidden;aspect-ratio:3/2;background:#cdd2cc}.cover img{display:block;width:100%;height:100%;object-fit:cover}
ul{list-style:none;margin:32px 0;padding:0;display:grid;gap:28px}`;
