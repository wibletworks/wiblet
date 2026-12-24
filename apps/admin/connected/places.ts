import type { Place } from './release-connection.ts';

/** The order work moves through them. One that isn’t known here comes after these, as the server listed it. */
const ORDER = ['dev', 'test', 'production'];
const rank = ({ id }: Pick<Place, 'id'>) => (ORDER.indexOf(id) + 1) || ORDER.length + 1;
export const inOrder = <P extends Pick<Place, 'id'>>(places: P[]): P[] => [...places].sort((a, b) => rank(a) - rank(b));

export const prepares = (place: Pick<Place, 'may'> | null | undefined): boolean => !!place?.may.includes('prepare');
/** Where someone’s changes go until they say otherwise: where they last chose in this tab, else the test site, else the first where they may prepare. Someone who may prepare nowhere still has a place, so that it can be named. */
export function usual(places: Place[], last: string | null): Place | null {
  const able = places.filter(prepares), from = able.length ? able : places;
  return from.find(p => p.id === last) ?? from.find(p => p.id === 'test') ?? from[0] ?? null;
}

/** Addresses about releases. Null for one that belongs to the rest of the Workbench. `to` is where changes go, for someone who chose. */
export type ReleaseRoute = { at: 'review'; /** Null for all of someone’s changes. */ recordId: string | null; fieldId: string | undefined; to: string | undefined } | { at: 'copy'; candidateId: string } | { at: 'history'; /** One stage. Left out for whatever there is. */ of?: string } | { at: 'bring'; from: string; to: string };
const ID = '([\\w-]{1,100})', CHANGES = new RegExp(`^#/changes(?:/to/${ID})?$`), REVIEW = new RegExp(`^#/review/${ID}(?:/${ID})?$`), COPY = new RegExp(`^#/releases/${ID}$`), OF = new RegExp(`^#/releases/at/${ID}$`), BRING = new RegExp(`^#/bring/${ID}/${ID}$`);
/** An entry could be called “to”. With a place it always has a part more than any address about an entry alone, so neither is taken for the other. */
const REVIEW_TO = new RegExp(`^#/review/to/${ID}/${ID}(?:/${ID})?$`);
export function releaseRoute(hash: string): ReleaseRoute | null {
  const all = CHANGES.exec(hash);
  if (all) return { at: 'review', recordId: null, fieldId: undefined, to: all[1] };
  const placed = REVIEW_TO.exec(hash);
  if (placed) return { at: 'review', recordId: placed[2]!, fieldId: placed[3], to: placed[1] };
  const one = REVIEW.exec(hash);
  if (one) return { at: 'review', recordId: one[1]!, fieldId: one[2], to: undefined };
  const of = OF.exec(hash);
  if (of) return { at: 'history', of: of[1]! };
  const bring = BRING.exec(hash);
  if (bring) return { at: 'bring', from: bring[1]!, to: bring[2]! };
  const copy = COPY.exec(hash);
  return copy ? { at: 'copy', candidateId: copy[1]! } : hash === '#/releases' ? { at: 'history' } : null;
}
export const reviewAt = (recordId: string | null, fieldId?: string, to?: string) => recordId === null ? `#/changes${to ? `/to/${to}` : ''}` : `#/review/${to ? `to/${to}/` : ''}${recordId}${fieldId ? `/${fieldId}` : ''}`;
/** The stage whose copy one approval can cover together with this one’s, if they take part there. The server says whether there is such a copy. */
export const besideOf = (places: Place[], id: string): Place | undefined => places.find(p => p.id === { test: 'production', production: 'test' }[id]);
/** What a copy’s own screen goes by: where they take part among the places that are known here, and where its releases are. A copy for one that isn’t known yet has no place, and nothing about it is guessed from another one. `usual` only names the way back until the copy is there. */
export function homeOf(places: Place[], of: Pick<Place, 'id' | 'label'> | undefined, usual: Pick<Place, 'id' | 'label'>): { place: Place | undefined; /** Left out for someone with one place, whose list has no other name. */ to?: { id: string; label: string; href: string } } {
  const place = places.find(p => p.id === of?.id), { id, label } = of ?? usual;
  return { place, ...(places.length > 1 || of && !place ? { to: { id, label, href: releasesOf(id) } } : {}) };
}
export const RELEASES = '#/releases', releasesOf = (id: string) => `${RELEASES}/at/${id}`;
export const bringAt = (from: string, to: string) => `#/bring/${from}/${to}`;
/** Where a stage is opened. A private one refuses whoever comes straight to its address, so the server lets them in and leads there. */
export const openAt = (p: Pick<Place, 'id' | 'url' | 'private'>) => p.private ? `/open/${p.id}` : p.url;
/** What stays the same while someone only chooses another place, so that the keyboard stays where it is. */
export const screenOf = (hash: string): string => { const r = releaseRoute(hash); return !r ? '' : r.at === 'review' ? reviewAt(r.recordId, r.fieldId) : hash; };
