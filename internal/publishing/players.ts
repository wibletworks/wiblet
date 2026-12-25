// Films that stay with YouTube or Vimeo. A page has a frame that holds nothing but a link of the site’s own. Only following
// it brings the player into the frame, so until then nothing is asked of that company and it hears of no visitor.

import { filmFrame, PLAYERS, type Film, type Player } from './film-frame.ts';
export { filmFrame, playerOf, PLAYERS, type Film, type Player } from './film-frame.ts';

export const isPlayer = (v: unknown): v is Player => typeof v === 'string' && Object.hasOwn(PLAYERS, v);
const ID = { youtube: /^[\w-]{11}$/, vimeo: /^\d{1,20}$/ }, KEY = /^[0-9a-z]{4,40}$/i;
/** Whether this is a film as a draft keeps one. An empty title is one that still has to be written. */
export function isFilm(v: unknown): v is Film {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const { from, id, key, title, ...more } = v as { [part: string]: unknown };
  return isPlayer(from) && typeof id === 'string' && ID[from].test(id) && (key === undefined || from === 'vimeo' && typeof key === 'string' && KEY.test(key)) && typeof title === 'string' && title.length <= 200 && !/[\p{Cc}\p{Zl}\p{Zp}\p{Surrogate}]/u.test(title) && !Object.keys(more).length;
}
/** The ordinary page of it, to copy or to look at. */
export const pageOf = ({ from, id, key }: Omit<Film, 'title'>): string => from === 'youtube' ? `https://www.youtube.com/watch?v=${id}` : `https://vimeo.com/${id}${key ? `/${key}` : ''}`;

type Found = Omit<Film, 'title'>;
const NOT = 'Paste the address of a film on YouTube or Vimeo, such as https://www.youtube.com/watch?v=… or https://vimeo.com/….';
/** Reads the address that someone copies from their browser or from Share. A string says what is wrong with it. */
export function filmAt(text: string): Found | string {
  const said = text.trim();
  if (/^<iframe\b/i.test(said)) return filmAt(/\bsrc\s*=\s*["']([^"']+)/i.exec(said)?.[1]?.replace(/&amp;/g, '&') ?? '');
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(said) ? said : `https://${said.replace(/^\/\//, '')}`); } catch { return NOT; }
  const host = url.hostname.replace(/^(?:www|m|music)\./, ''), parts = url.pathname.split('/').filter(Boolean), found = (from: Player, id: string | undefined, key?: string | null): Found | null => id !== undefined && ID[from].test(id) ? { from, id, ...(key && KEY.test(key) ? { key } : {}) } : null;
  if (!/^https?:$/.test(url.protocol)) return NOT;
  if (host === 'youtu.be') return found('youtube', parts[0]) ?? 'That isn’t the whole address of a film on YouTube. Copy it again.';
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const film = found('youtube', ['shorts', 'live', 'embed', 'v'].includes(parts[0] ?? '') ? parts[1] : parts[0] === 'watch' ? url.searchParams.get('v') ?? undefined : undefined);
    return film ?? (parts[0] === 'playlist' || parts[1] === 'videoseries' ? 'That is a list of films. Open the one you want and copy its address.' : parts[0]?.startsWith('@') || ['channel', 'c', 'user'].includes(parts[0] ?? '') ? 'That is a channel. Open the film you want and copy its address.' : 'That isn’t the whole address of a film on YouTube. Copy it again.');
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    // The number is the last one there. What comes after it opens a film that isn’t listed.
    const at = parts.findLastIndex(p => ID.vimeo.test(p)), film = parts[0] === 'event' ? null : found('vimeo', parts[at], url.searchParams.get('h') ?? parts[at + 1]);
    return (['showcase', 'album'].includes(parts[0] ?? '') && !parts.includes('video') ? null : film) ?? 'That isn’t one film on Vimeo. Open the film you want and copy its address.';
  }
  return NOT;
}

/** Decode only what text() in film-frame.ts writes. A match must round-trip byte for byte,
 * including the wrapper, the entire srcdoc, and the address of the link. */
const plain = (words: string) => words.replace(/&#(34|38|39|60|62);/g, (_, n) => String.fromCharCode(Number(n)));
function readFrames(html: string, seen: Set<Player>): string {
  return html.replace(/<iframe title="[^"]*" referrerpolicy="[^"]*" allow="[^"]*" style="[^"]*" srcdoc="([^"]*)"><\/iframe>/g, (whole, inside: string) => {
    const parts = /<a href="(https:\/\/[^"]+)" referrerpolicy="strict-origin-when-cross-origin"><b>([^<]*)<\/b><span>([^<]*)<\/span><small>([^<]*)<\/small><\/a>$/.exec(plain(inside));
    if (!parts) return whole;
    const film = filmAt(plain(parts[1]!));
    if (typeof film === 'string' || filmFrame({ ...film, title: plain(parts[2]!) }, { words: plain(parts[3]!), note: plain(parts[4]!) }) !== whole) return whole;
    seen.add(film.from);
    return '';
  });
}

export const withoutFilms = (html: string) => readFrames(html, new Set());
export function playersIn(html: string): Player[] {
  const seen = new Set<Player>();
  if (/<iframe\b/i.test(readFrames(html, seen))) return [];
  return (Object.keys(PLAYERS) as Player[]).filter(p => seen.has(p));
}
