import type { Body, Occurrence, Page, Records, Rendered, Request, Site } from './contract.ts';
// The site's own files. Each import is an address: the file itself while someone edits, and one on the site for visitors.
import letters from '../brand/letters.woff';
import mark from '../brand/mark.svg';

const text = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const pathOf = (id: string) => `/exhibitions/${id}`;
// One for all dates: making it takes longer than using it, and a list can have hundreds.
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const long = (iso: unknown) => DAY.format(new Date(`${iso}T00:00:00Z`));

/** Every page these records make. Wiblet lists the pages that are edited there. The front page is one, unless the site has none at that address. */
export const pages = (records: Records, site: Site): Page[] => [
  ...Object.keys(records).map(id => ({ path: pathOf(id), label: 'Its own page' })), ...(Object.values(site.pages).some(p => p.path === '/') ? [] : [{ path: '/', label: 'Exhibitions' }]),
];

export function render({ path, records, purpose, look, site, page }: Request): Rendered {
  const occurrences: Occurrence[] = [], preview = purpose === 'preview';
  /** One part of the page. An editor can choose it, and is told what is missing. Visitors get neither, and no empty part. */
  const part = (tag: string, slot: string, id: string, body: Body, fieldId: string, empty: string, draw: (value: unknown) => string = text, inside = '') => {
    const value = body[fieldId], words = value === undefined ? 'Not shown to you' : value === null || value === '' ? empty : draw(value);
    if (!preview) return value === undefined || value === null || value === '' || !words ? '' : `<${tag}${inside}>${words}</${tag}>`;
    occurrences.push({ id: `${slot}:${id}`, fieldIds: [fieldId] });
    return `<${tag}${inside} data-wb-occurrence="${text(`${slot}:${id}`)}">${words}</${tag}>`;
  };
  const named = (fieldId: string) => (value: unknown) => { const found = look(fieldId, String(value)); return typeof found !== 'string' ? text(found.label) : preview ? text(found) : ''; };
  const picture = (fieldId: string, what: string) => (value: unknown) => {
    const cover = value as { asset?: string; alt?: string; crop?: { x: number; y: number; zoom: number } }, found = cover.asset ? look(fieldId, cover.asset) : `No ${what} yet`, c = cover.crop;
    if (typeof found === 'string' || !found.src) return preview ? text(typeof found === 'string' ? found : `Can’t show this ${what}`) : '';
    const point = c && `${Number(c.x)}% ${Number(c.y)}%`;
    return `<img src="${text(found.src)}" alt="${text(cover.alt)}"${c ? ` style="object-position:${point};transform-origin:${point};transform:scale(${Number(c.zoom) / 100})"` : ''}>`;
  };
  /**
   * Who made it. This site came without artists, so its exhibitions have no such field until an owner adds one. Then every
   * record has it, empty or not. Without it nothing is drawn here, for an editor too: there is nothing to fill in.
   */
  const artist = (slot: string, id: string, body: Body) => Object.hasOwn(body, 'artist') ? part('p', slot, id, body, 'artist', 'No artist yet', named('artist'), ' class="by"') : '';
  const dates = (slot: string, id: string, body: Body) => part('p', `${slot}-opens`, id, body, 'opens', 'No opening date yet', v => `From ${long(v)}`) + part('p', `${slot}-closes`, id, body, 'closes', 'No closing date yet', v => `Until ${long(v)}`);

  const shown = Object.entries(records).sort(([a, x], [b, y]) => `${x.opens ?? '9'} ${a}` < `${y.opens ?? '9'} ${b}` ? -1 : 1);
  const own = shown.find(([id]) => path === pathOf(id));
  const list = () => `<ul>${shown.map(([id, body]) => `<li><a href="${pathOf(id)}">${part('h2', 'card-title', id, body, 'title', 'No title yet')}</a>${artist('card-artist', id, body)}${dates('card', id, body)}</li>`).join('')}</ul>`;
  /** A field of the page that is edited in Wiblet, one of its details, or nothing where there is no such field. */
  const words = (tag: string, fieldId: string, empty: string, inside = '') => page && Object.hasOwn(page.values, fieldId) ? part(tag, fieldId, page.id, page.values, fieldId, empty, text, inside) : '';
  const detail = (tag: string, fieldId: string, empty: string, inside = '') => Object.hasOwn(site.details, fieldId) ? part(tag, fieldId, 'site_details', site.details, fieldId, empty, text, inside) : '';
  const heading = () => part('h1', 'page-title', page!.id, { page_title: page!.title }, 'page_title', 'No title yet');

  let title = 'Page not found', main = '<h1>Page not found</h1>';
  if (own) {
    const [id, body] = own;
    title = String(body.title || 'Exhibition');
    main = `<article>${part('div', 'cover', id, body, 'cover', 'No cover yet', picture('cover', 'cover'), ' class="cover"')}${part('h1', 'title', id, body, 'title', 'No title yet')}${artist('artist', id, body)}`
      + `${dates('page', id, body)}${part('p', 'summary', id, body, 'summary', 'No description yet', text, ' class="words"')}</article>`;
  } else if (page && page.template !== 'front') {
    title = page.title || 'Page';
    const photo = Object.hasOwn(page.values, 'photo') ? part('div', 'photo', page.id, page.values, 'photo', 'No picture yet', picture('photo', 'picture'), ' class="cover"') : '';
    main = `<article>${heading()}${words('p', 'lead', 'No opening words yet', ' class="lead"')}${photo}${words('p', 'hours', 'No opening hours yet', ' class="hours"')}${words('p', 'text', 'No text yet', ' class="words"')}</article>`;
  } else if (page || path === '/') {
    title = String(site.details.gallery || 'Quarry Steps');
    main = `${page ? words('h1', 'lead', 'No opening words yet') : ''}${page ? '<p class="lead">' : '<h1>'}Down the steps, mind the last one.${page ? '</p>' : '</h1>'}${list()}`;
  }
  const links = site.menus.main?.map(l => `<li><a href="${text(l.href)}"${l.here ? ' aria-current="page"' : ''}>${text(l.label)}</a></li>`).join('');
  const menu = links === undefined ? '' : part('ul', 'menu', 'menu_main', { menu_items: links }, 'menu_items', '<li>Nothing in the menu yet</li>', String);
  const contact = detail('span', 'place', 'No address yet') + detail('span', 'phone', 'No phone number yet') + detail('span', 'email', 'No email address yet');
  return { html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${text(title)}</title><link rel="icon" href="${mark}"><style>${style}${settings(site.design)}</style></head>`
    + `<body><header><a href="/"><img src="${mark}" alt="">${detail('span', 'gallery', 'No name yet') || 'Quarry Steps'}</a>${menu && `<nav aria-label="Main">${menu}</nav>`}</header><main>${main}</main>`
    + `<footer>${contact && `<p>${contact}</p>`}Quarry Steps is invented. So is everyone in it.</footer></body></html>`, occurrences };
}

/** What the owner chose, as the few names the styles below use. Anything that isn’t a colour is left as the site came. */
const settings = ({ accent, paper, letters }: Body) => {
  const colour = (name: string, value: unknown) => /^#[0-9a-f]{6}$/i.test(String(value)) ? `--${name}:${value};` : '';
  const chosen = colour('accent', accent) + colour('paper', paper) + (letters === 'plain' ? '--letters:system-ui,sans-serif;' : '');
  return chosen && `:root{${chosen}}`;
};

const style = `@font-face{font-family:"Quarry Steps";src:url("${letters}");font-display:swap}:root{--accent:#1d2526;--paper:#eef0ec;--letters:Georgia,serif}*{box-sizing:border-box}body{margin:0;font:18px/1.6 var(--letters);color:#1d2526;background:var(--paper)}a{color:inherit}header,main,footer{max-width:820px;margin:0 auto;padding:20px 5vw}
header{display:flex;flex-wrap:wrap;gap:8px 28px;align-items:baseline;border-bottom:3px solid var(--accent)}header>a{display:inline-flex;align-items:center;gap:12px;font:27px/1.1 "Quarry Steps",var(--letters);color:var(--accent)}header>a img{width:32px;height:32px}nav ul{display:flex;flex-wrap:wrap;gap:4px 20px;margin:0}nav [aria-current]{color:var(--accent);font-weight:700}
footer{border-top:1px solid #1d2526;font-size:15px}footer span{margin-right:20px}h1{font-size:clamp(32px,5vw,54px);line-height:1.08;margin:.4em 0;overflow-wrap:anywhere}h2{margin:0;font-size:26px;color:var(--accent);overflow-wrap:anywhere}
p{margin:.2em 0}.by{font-size:22px;font-style:italic}.lead{font-size:22px}.hours{margin:1em 0;padding-left:16px;border-left:3px solid var(--accent)}.words{margin-top:1em;white-space:pre-wrap}.cover{overflow:hidden;aspect-ratio:3/2;background:#cdd2cc}.cover img{display:block;width:100%;height:100%;object-fit:cover}
ul{list-style:none;margin:32px 0;padding:0;display:grid;gap:28px}`;
