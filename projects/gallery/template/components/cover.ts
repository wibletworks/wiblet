import type { Body, Request } from '../contract.ts';
import { text, type Marks } from './marks.ts';

interface Cover { asset?: string; alt?: string; crop?: { x: number; y: number; zoom: number } }

/**
 * The frame has this site’s shape and the picture fills it. A crop says which point of the picture to keep in view and
 * how close to go. Without one the picture sits where this site puts it: centred, not enlarged.
 */
export function cover(m: Marks, { look, purpose }: Request, slot: string, id: string, body: Body): string {
  const value = body.cover as Cover | null | undefined;
  if (!value?.asset) return purpose === 'preview' ? `<div class="frame none"${m.at(slot, id, 'cover')}><p>${Object.hasOwn(body, 'cover') ? 'No cover yet' : 'Not shown to you'}</p></div>` : '';
  const found = look('cover', value.asset);
  if (typeof found === 'string' || !found.src) return purpose === 'preview' ? `<div class="frame none"${m.at(slot, id, 'cover')}><p>${text(found)}</p></div>` : '';
  const c = value.crop, point = c && `${Number(c.x)}% ${Number(c.y)}%`;
  const style = c ? ` style="object-position:${point};transform-origin:${point};transform:scale(${Number(c.zoom) / 100})"` : '';
  return `<div class="frame"${m.at(slot, id, 'cover')}><img src="${text(found.src)}" alt="${text(value.alt)}"${style}></div>`;
}
