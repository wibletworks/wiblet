import type { Body, Occurrence } from '../src/contracts.ts';
import { schema } from './fixture.ts';

/** The customer’s site: one coded template, rendered the same way for preview and for visitors. */
export type Records = { [recordId: string]: Body };
export type SiteOccurrence = Occurrence & { recordId: string };

export const pages = [
  { path: '/', label: 'Home' },
  { path: '/exhibitions', label: 'Exhibitions' },
  { path: '/exhibitions/tides', label: 'Tides' },
  { path: '/exhibitions/banks', label: 'Banks' },
];

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const long = (iso: unknown, year = true) => {
  const d = new Date(`${String(iso)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' as const } : {}), timeZone: 'UTC' }).format(d);
};
/** How one use frames its picture, as CSS. Null shows the whole picture: when nothing was chosen, or it isn’t three whole numbers in range. */
const framing = (crop: unknown) => {
  const { x, y, zoom } = (crop ?? {}) as { [part: string]: unknown };
  const within = (n: unknown, least: number, most: number) => Number.isInteger(n) && Number(n) >= least && Number(n) <= most;
  return within(x, 0, 100) && within(y, 0, 100) && within(zoom, 100, 400) ? `object-position:${x}% ${y}%;transform:scale(${Number(zoom) / 100});transform-origin:${x}% ${y}%` : null;
};
/** Finds what a field names: something to draw, or words to show an editor in its place. */
export type Look = (fieldId: string, value: string) => { label: string; src?: string } | string;
const builtIn: Look = (fieldId, value) => {
  const f = schema.fields.find(x => x.id === fieldId);
  return (f && 'options' in f && f.options.find(o => o.value === value)) || '';
};

export function renderSite(path: string, records: Records, purpose: 'preview' | 'public', look: Look = builtIn): { html: string; occurrences: SiteOccurrence[] } {
  const occurrences: SiteOccurrence[] = [];
  const at = (recordId: string, slot: string, ...fieldIds: string[]) => {
    const id = `${slot}:${recordId}`; // Never its position: that changes when something above it comes or goes.
    occurrences.push({ id, recordId, fieldIds });
    return purpose === 'preview' ? ` data-wb-occurrence="${esc(id)}"` : '';
  };
  const part = (fieldId: string, text: string) =>
    `<time${purpose === 'preview' ? ` data-wb-part="${fieldId}"` : ''}>${esc(text)}</time>`;
  /** A field left out of a draft isn’t empty. Say so instead of printing nothing, or worse, a value from elsewhere. */
  const seen = (r: Body, f: string, text: () => string) => purpose === 'public' || Object.hasOwn(r, f) ? text() : 'Not shown to you';
  const artist = (id: unknown) => {
    const found = typeof id === 'string' && id ? look('artist', id) : '';
    return typeof found !== 'string' ? found.label : purpose === 'preview' ? found : '';
  };
  const image = (recordId: string, slot: string) => {
    const cover = records[recordId]!.cover as { asset?: string; alt?: string; crop?: unknown } | undefined;
    if (!cover?.asset) return '';
    const found = look('cover', cover.asset);
    if (typeof found === 'string') return found && purpose === 'preview' ? `<p${at(recordId, slot, 'cover')}>${esc(found)}</p>` : '';
    if (!found.src) return '';
    const style = framing(cover.crop), mark = at(recordId, slot, 'cover'), picture = (more: string) => `<img${more} src="${esc(found.src)}" alt="${esc(cover.alt)}" width="400" height="500">`;
    // The mark goes on the frame, which stays put. The picture inside is cut off by it, and so would its outline be.
    return style ? `<span class="frame"${mark}>${picture(` style="${style}"`)}</span>` : picture(mark);
  };
  const shows = Object.keys(records);
  const card = (id: string) => {
    const r = records[id]!;
    return `<li><a href="/exhibitions/${id}">${image(id, 'card-cover')}<h2${at(id, 'card-title', 'title')}>${seen(r, 'title', () => esc(r.title))}</h2></a>`
      // This list leads with the closing date. The detail page leads with the opening date.
      + `<p${at(id, 'card-dates', 'opens', 'closes')}>Until ${part('closes', seen(r, 'closes', () => long(r.closes)))}, from ${part('opens', seen(r, 'opens', () => long(r.opens, false)))}</p></li>`;
  };

  let title = 'Page not found', main = '<h1>Page not found</h1>';
  const record = /^\/exhibitions\/([\w-]+)$/.exec(path)?.[1];
  if (record && records[record]) {
    const r = records[record]!;
    title = seen(r, 'title', () => String(r.title));
    main = `<article>${image(record, 'cover')}<div><p class="kind">Exhibition</p><h1${at(record, 'title', 'title')}>${seen(r, 'title', () => esc(r.title))}</h1>`
      + `<p class="by"${at(record, 'artist', 'artist')}>${seen(r, 'artist', () => esc(artist(r.artist)))}</p>`
      + `<p class="when"${at(record, 'dates', 'opens', 'closes')}>${part('opens', seen(r, 'opens', () => long(r.opens, String(r.opens).slice(0, 4) !== String(r.closes).slice(0, 4))))} – ${part('closes', seen(r, 'closes', () => long(r.closes)))}</p>`
      + `<p class="text"${at(record, 'summary', 'summary')}>${seen(r, 'summary', () => esc(r.summary))}</p></div></article>`;
  } else if (path === '/exhibitions') {
    title = 'Exhibitions';
    main = `<h1>Exhibitions</h1><ul class="list">${shows.map(card).join('')}</ul>`;
  } else if (path === '/') {
    const r = records.tides!;
    title = 'Alder Street Rooms';
    main = `<h1>Two rooms and a yard.</h1><p class="next">Next: <a href="/exhibitions/tides"${at('tides', 'next-title', 'title')}>${seen(r, 'title', () => esc(r.title))}</a>, `
      + `<span${at('tides', 'next-opens', 'opens')}>${part('opens', seen(r, 'opens', () => long(r.opens)))}</span></p>`;
  }
  const nav = [['/', 'Home'], ['/exhibitions', 'Exhibitions']].map(([href, label]) =>
    `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return {
    occurrences,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>${css}</style></head>`
      + `<body><header><a class="name" href="/">Alder Street Rooms</a><nav>${nav}</nav></header><main>${main}</main></body></html>`,
  };
}

const css = `*{box-sizing:border-box}body{margin:0;font:17px/1.6 Georgia,serif;color:#1d2422;background:#fff}
header{display:flex;flex-wrap:wrap;gap:8px 32px;align-items:baseline;padding:24px 5vw;border-bottom:1px solid #1d2422}.name{font-size:20px}nav{display:flex;gap:20px;margin-left:auto}
a{color:inherit}header a{text-decoration:none}nav [aria-current]{text-decoration:underline;text-underline-offset:5px}
main{padding:5vw;max-width:1200px}h1{font-weight:400;font-size:clamp(38px,6vw,76px);line-height:1.05;margin:0 0 .4em}h2{font-weight:400;margin:.5em 0 0}
img{display:block;width:100%;height:auto}.frame{display:block;width:100%;aspect-ratio:4/5;align-self:start;overflow:hidden}.frame img{height:100%;object-fit:cover}article{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:6vw}
.kind{margin:0;font-size:14px}.by{font-size:22px;margin:0}.when{margin:.2em 0 1.6em;width:fit-content}.text{max-width:36em;white-space:pre-wrap}
.list{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:5vw}.list a{text-decoration:none}.list p{margin:.2em 0;width:fit-content}.next{font-size:24px}`;
