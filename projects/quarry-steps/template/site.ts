import type { Body, Occurrence, Page, Records, Rendered, Request } from './contract.ts';

const text = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const pathOf = (id: string) => `/exhibitions/${id}`;
const long = (iso: unknown) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

/** Every page these records make. A record’s own page comes before the site’s. */
export const pages = (records: Records): Page[] => [
  ...Object.keys(records).map(id => ({ path: pathOf(id), label: 'Its own page' })), { path: '/', label: 'Exhibitions' },
];

export function render({ path, records, purpose, look }: Request): Rendered {
  const occurrences: Occurrence[] = [], preview = purpose === 'preview';
  /** One part of the page. An editor can choose it, and is told what is missing. Visitors get neither, and no empty part. */
  const part = (tag: string, slot: string, id: string, body: Body, fieldId: string, empty: string, draw: (value: unknown) => string = text, inside = '') => {
    const value = body[fieldId], words = value === undefined ? 'Not shown to you' : value === null || value === '' ? empty : draw(value);
    if (!preview) return value === undefined || value === null || value === '' || !words ? '' : `<${tag}${inside}>${words}</${tag}>`;
    occurrences.push({ id: `${slot}:${id}`, fieldIds: [fieldId] });
    return `<${tag}${inside} data-wb-occurrence="${text(`${slot}:${id}`)}">${words}</${tag}>`;
  };
  const named = (fieldId: string) => (value: unknown) => { const found = look(fieldId, String(value)); return typeof found !== 'string' ? text(found.label) : preview ? text(found) : ''; };
  const picture = (value: unknown) => {
    const cover = value as { asset?: string; alt?: string; crop?: { x: number; y: number; zoom: number } }, found = cover.asset ? look('cover', cover.asset) : 'No cover yet', c = cover.crop;
    if (typeof found === 'string' || !found.src) return preview ? text(typeof found === 'string' ? found : 'Can’t show this cover') : '';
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
  let title = 'Page not found', main = '<h1>Page not found</h1>';
  if (own) {
    const [id, body] = own;
    title = String(body.title || 'Exhibition');
    main = `<article>${part('div', 'cover', id, body, 'cover', 'No cover yet', picture, ' class="cover"')}${part('h1', 'title', id, body, 'title', 'No title yet')}${artist('artist', id, body)}`
      + `${dates('page', id, body)}${part('p', 'summary', id, body, 'summary', 'No description yet', text, ' class="words"')}</article>`;
  } else if (path === '/') {
    title = 'Quarry Steps';
    main = `<h1>Down the steps, mind the last one.</h1><ul>${shown.map(([id, body]) => `<li><a href="${pathOf(id)}">${part('h2', 'card-title', id, body, 'title', 'No title yet')}</a>${artist('card-artist', id, body)}${dates('card', id, body)}</li>`).join('')}</ul>`;
  }
  return { html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${text(title)}</title><style>${style}</style></head>`
    + `<body><header><a href="/">Quarry Steps</a></header><main>${main}</main><footer>Quarry Steps is invented. So is everyone in it.</footer></body></html>`, occurrences };
}

const style = `*{box-sizing:border-box}body{margin:0;font:18px/1.6 Georgia,serif;color:#1d2526;background:#eef0ec}a{color:inherit}header,main,footer{max-width:820px;margin:0 auto;padding:20px 5vw}
header{font-weight:700}footer{border-top:1px solid #1d2526;font-size:15px}h1{font-size:clamp(32px,5vw,54px);line-height:1.08;margin:.4em 0;overflow-wrap:anywhere}h2{margin:0;font-size:26px;overflow-wrap:anywhere}
p{margin:.2em 0}.by{font-size:22px;font-style:italic}.words{margin-top:1em;white-space:pre-wrap}.cover{overflow:hidden;aspect-ratio:3/2;background:#cdd2cc}.cover img{display:block;width:100%;height:100%;object-fit:cover}
ul{list-style:none;margin:32px 0;padding:0;display:grid;gap:28px}`;
