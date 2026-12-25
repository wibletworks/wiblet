// SPDX-License-Identifier: MIT
// What Wiblet writes into a site’s page for a film. It is the site’s own from then on, so nothing under Wiblet’s licence may be used here. players.ts has the rest.

/** The only places a page may show something from. */
export const PLAYERS = { youtube: { called: 'YouTube', host: 'https://www.youtube-nocookie.com' }, vimeo: { called: 'Vimeo', host: 'https://player.vimeo.com' } } as const;
export type Player = keyof typeof PLAYERS;
/** `key` opens a film on Vimeo that isn’t listed there. */
export interface Film { from: Player; id: string; key?: string; title: string }

/** Where its player is. */
export const playerOf = ({ from, id, key }: Omit<Film, 'title'>): string => from === 'youtube' ? `${PLAYERS.youtube.host}/embed/${id}?autoplay=1&rel=0` : `${PLAYERS.vimeo.host}/video/${id}?${key ? `h=${key}&` : ''}autoplay=1&dnt=1`;

const text = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/**
 * What a page shows in the place of a film: a frame with a link in it, which works by keyboard and without any program. YouTube only plays for a site
 * that says who it is, so the link says that, and nothing else about the page.
 */
export function filmFrame(film: Film, { words = 'Play the film', note }: { words?: string; note?: string } = {}): string {
  const { called } = PLAYERS[film.from], title = film.title || `A film on ${called}`, referrer = 'referrerpolicy="strict-origin-when-cross-origin"';
  const inside = `<!doctype html><meta name="viewport" content="width=device-width"><style>html{height:100%;color-scheme:dark;background:#16161a;color:#fff;font:16px/1.4 system-ui,sans-serif}body{height:100%;margin:0}a{box-sizing:border-box;display:grid;place-content:center;gap:6px;height:100%;padding:16px;color:inherit;text-align:center;text-decoration:none}a:focus-visible{outline:3px solid #fff;outline-offset:-6px}b{font-size:18px}span::before{content:"\\25B6\\FE0E\\00a0"}span{text-decoration:underline}small{opacity:.8}</style>`
    + `<a href="${text(playerOf(film))}" ${referrer}><b>${text(title)}</b><span>${text(words)}</span><small>${text(note ?? `It comes from ${called}, which then learns of your visit.`)}</small></a>`;
  return `<iframe title="${text(title)}" ${referrer} allow="autoplay; fullscreen; picture-in-picture; encrypted-media" style="display:block;width:100%;aspect-ratio:16/9;border:0" srcdoc="${text(inside)}"></iframe>`;
}
