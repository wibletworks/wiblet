import type { Collection } from './connection.ts';
import type { Body, IconName, Json } from '../src/index.ts';
import type { WaitingCopy } from '../src/release-contracts.ts';
import { PAGE, pageFields } from '../src/site.ts';
import { listed, titleOf, type Everything } from './site-preview.ts';
import type { Place } from './release-connection.ts';

/** One thing that waits for this person, with the place where it is put right. */
export interface Need { title: string; detail: string; href: string; icon: IconName; tone: 'stop' | 'draft'; /** What kind of thing it is, in a few words. */ status: 'Stops publishing' | 'Waiting' | 'To begin' }

/** A copy, with the place that it is for. */
export type Copy = WaitingCopy & { place: Place };
/** What waits for this person: copies first, because others wait for those, and then what can’t go out as it is. `all` is null while the template stops. */
export function needsOf({ all, content, collections, copies, several, owns, address }: {
  all: Everything | null; content: { entries: { [id: string]: { collection: string; body: Body } } }; collections: Collection[];
  copies: Copy[]; /** They take part in several places, so each copy says which it is for. */ several: boolean; /** Site details and the design are changed by owners only. */ owns: boolean; address(id: string): string;
}): Need[] {
  const named = { entries: content.entries, collections }, edits = collections.some(c => c.mayAdd), name = (id: string) => titleOf(named, id);
  const waits = copies.flatMap((c): Need[] => {
    const by = `${c.preparedBy} made it${several ? ` for ${c.place.label}` : ''}, with ${c.changes === 1 ? '1 change' : `${c.changes} changes`}.`, href = `#/releases/${c.candidateId}`;
    return c.approved ? c.place.may.includes('publish') ? [{ title: `Copy ${c.candidateId} can be published`, detail: by, href, icon: 'publish', tone: 'draft', status: 'Waiting' }] : []
      // Whoever worked on it may have to leave it to someone else. The server knows.
      : c.mayApprove ? [{ title: `Copy ${c.candidateId} waits for your approval`, detail: by, href, icon: 'publish', tone: 'draft', status: 'Waiting' }] : [];
  });
  if (!edits) return waits; // Someone who only reads can’t put the rest right.
  const pages = all ? listed(all) : { site: [], records: [], off: [] }, lost = new Map<string, string[]>();
  // One that no page shows any more stops nothing.
  const shown = collections.find(c => c.part === 'menus')?.menus;
  for (const l of all?.lost ?? []) if (!shown || shown.includes(l.menu)) lost.set(l.menu, [...lost.get(l.menu) ?? [], l.label]);
  const main = collections.find(c => c.main), empty = main?.mayAdd && !Object.values(content.entries).some(e => e.collection === main.id);
  return [...waits,
    ...(empty ? [{ title: main.plural, detail: 'There are none yet. Open the list to make the first.', href: '#/exhibitions', icon: 'entries', tone: 'draft', status: 'To begin' } satisfies Need] : []),
    ...pages.site.filter(p => p.entry !== undefined && p.twice).map((p): Need => ({ title: name(p.entry!), detail: `Another page has the address ${p.path} too.`, href: address(p.entry!), icon: 'page', tone: 'stop', status: 'Stops publishing' })),
    ...pages.off.filter(p => p.entry !== undefined && p.path && !p.template).map((p): Need => ({ title: name(p.entry!), detail: 'It needs a template.', href: address(p.entry!), icon: 'page', tone: 'stop', status: 'Stops publishing' })),
    ...[...lost].map(([menu, items]): Need => ({ title: name(menu), detail: `${items.join(' and ')} ${items.length === 1 ? 'goes' : 'go'} nowhere.`, href: address(menu), icon: 'menu', tone: 'stop', status: 'Stops publishing' })),
    ...undescribed(content.entries, collections.filter(c => owns || c.part !== 'details' && c.part !== 'design')).map(({ id, fields }): Need => ({ title: name(id), detail: `${fields.join(' and ')} ${fields.length === 1 ? 'has' : 'have'} no description.`, href: address(id), icon: 'picture', tone: 'stop', status: 'Stops publishing' })),
  ];
}

/** Entries that show a picture without words for people who can’t see it. A page’s picture that its template doesn’t show is left alone, and so is a page off the site. */
function undescribed(entries: { [id: string]: { collection: string; body: Body } }, collections: Collection[]): { id: string; fields: string[] }[] {
  const templates = collections.find(c => c.part === 'pages')?.templates ?? [];
  return Object.entries(entries).flatMap(([id, { collection, body }]) => {
    const c = collections.find(c => c.id === collection);
    if (c?.part === 'pages' && !body[PAGE.path]) return []; // It is off the site, so nothing of it goes out.
    const shown = c?.part === 'pages' ? pageFields(c.fields as never, templates, body[PAGE.template]).map(f => f.id) : undefined;
    const fields = (c?.fields ?? []).filter(f => f.type === 'image' && (!shown || shown.includes(f.id)) && bare(body[f.id])).map(f => f.label);
    return fields.length ? [{ id, fields }] : [];
  });
}
const bare = (v: Json | undefined) => { const { asset, alt } = Object(v) as { asset?: unknown; alt?: unknown }; return typeof asset === 'string' && !!asset && !(typeof alt === 'string' && alt.trim()); };

/** What someone opened last on this computer: only the IDs of entries, under their own, so that nothing can be read from it. It goes when they sign out. */
const RECENT = 'wiblet:recent:', MOST = 5;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function recentOf(person: string, storage?: Store): string[] {
  try { const v: unknown = JSON.parse((storage ?? localStorage).getItem(RECENT + person) ?? '[]'); return Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string').slice(0, MOST) : []; } catch { return []; }
}
export function opened(person: string, id: string, storage?: Store): void { try { (storage ?? localStorage).setItem(RECENT + person, JSON.stringify([id, ...recentOf(person, storage).filter(x => x !== id)].slice(0, MOST))); } catch { /* It is only a help. */ } }
export function forgetRecent(person: string, storage?: Store): void { try { (storage ?? localStorage).removeItem(RECENT + person); } catch { /* Then there is nothing to forget. */ } }
