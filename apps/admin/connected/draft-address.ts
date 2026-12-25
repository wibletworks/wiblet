/** Where the draft is shown full screen, at one address of the site. */
const DRAFT = '#/draft';
/** Where the draft of a page is shown full screen. `at` is a part of that page. It is written as the browser gives it back. */
export const draftAt = (path: string, at: string | null = null) => `${DRAFT}${encodeURI(path)}${at === null ? '' : `#${encodeURIComponent(at)}`}`;
/** The same for an entry’s own page, wherever that is by then, and also while it is off the site. */
export const draftOf = (entry: string) => `${DRAFT}-of/${entry}`;

export type DraftRoute = { path: string; at: string | null } | { entry: string };
const read = (text: string, how = decodeURIComponent) => { try { return how(text); } catch { return text; } };
/** Null for an address that belongs to the rest of the admin. */
export function draftRoute(hash: string): DraftRoute | null {
  const [, entry] = /^#\/draft-of\/([\w-]{1,100})$/.exec(hash) ?? [];
  if (entry !== undefined) return { entry };
  const [, path, at] = /^#\/draft(\/[^?#]*)(?:\?[^#]*)?(?:#(.*))?$/s.exec(hash) ?? [];
  return path === undefined ? null : { path: read(path, decodeURI), at: at === undefined ? null : read(at) };
}

/** Where a link on the page at `path` leads: to a page or a part of one on this site, out of it, or nowhere that a preview can go. */
export function leads(href: string, path: string): { path: string; at: string | null } | { out: string } | null {
  const here = 'https://site.invalid';
  let to: URL;
  try { to = new URL(href, `${here}${path}`); } catch { return null; }
  // What follows a “?” changes nothing on a site of files.
  if (to.origin === here) return { path: read(to.pathname, decodeURI), at: to.href.includes('#') ? read(to.hash.slice(1)) : null };
  return ['http:', 'https:', 'mailto:', 'tel:'].includes(to.protocol) ? { out: to.href } : null;
}
