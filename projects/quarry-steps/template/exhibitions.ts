import type { Body } from './contract.ts';
import type { Now } from './wiblet.ts';

export const text = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const pathOf = (id: string) => `/exhibitions/${id}`;
// One for all dates: making it takes longer than using it, and a list can have hundreds.
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const long = (iso: unknown) => DAY.format(new Date(`${iso}T00:00:00Z`));

/** What is drawn of the exhibitions. Their fields are the same on each, so wiblet.json names them once, and this marks each where it is. */
export function exhibitions({ records, purpose, look, occurrences }: Pick<Now, 'records' | 'purpose' | 'look' | 'occurrences'>) {
  const preview = purpose === 'preview';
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
  const list = () => `<ul>${shown.map(([id, body]) => `<li><a href="${pathOf(id)}">${part('h2', 'card-title', id, body, 'title', 'No title yet')}</a>${artist('card-artist', id, body)}${dates('card', id, body)}</li>`).join('')}</ul>`;
  return { part, named, picture, artist, dates, shown, list };
}
