import type { Collection } from './connection.ts';
import { pagesByEntry, type OnSite } from './on-site.ts';
import type { Everything } from './site-preview.ts';
import { lower } from './words.ts';

/**
 * Which template draws the pages of this collection, in the same words wherever that is said. `place` is what `onSite` said. Empty
 * while it isn’t known, and for someone who may not see all that it depends on.
 */
export function templateOf(c: Pick<Collection, 'plural' | 'main' | 'drawn'>, place: Pick<OnSite, 'own' | 'problem'> | undefined, owns: boolean): string {
  if (!place || place.own === 'unknown' && !place.problem) return '';
  if (place.problem?.why === 'stopped') return 'Can’t be shown';
  if (place.own === 'none' && place.problem?.why !== 'unfilled') return c.main && !owns ? '' : 'None';
  return `The site’s own, for ${lower(c.plural)}`;
}

/** What the addresses of its entries look like, with … for the entry’s own part. Empty when there is no page, or not one shape for all. */
export function addressesOf(c: Pick<Collection, 'id' | 'drawn'>, all: Everything | null | undefined): string {
  const like = new Set([...all ? pagesByEntry(all) : []].filter(([id]) => all!.entries[id]?.collection === c.id).map(([id, path]) => c.drawn ? path.replace(/[^/]+$/, '…') : path.split('/').map(part => part === id ? '…' : part).join('/')));
  return like.size === 1 ? [...like][0]! : '';
}
