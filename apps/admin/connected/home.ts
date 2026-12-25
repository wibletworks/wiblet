import type { Collection } from './connection.ts';
import type { Body, IconName } from '../src/index.ts';
import type { WaitingCopy } from '../src/release-contracts.ts';
import { onSite } from './on-site.ts';
import { listed, titleOf, type Everything } from './site-preview.ts';
import type { Place } from './release-connection.ts';
import { troublesOf } from './trouble.ts';
import { lower } from './words.ts';

/** One thing that waits for this person, with the place where it is put right. */
export interface Need { title: string; detail: string; href: string; icon: IconName; tone: 'stop' | 'draft'; /** What kind of thing it is, in a few words. */ status: 'Stops publishing' | 'Waiting' | 'To begin' | 'Not on the site' }

export const ICONS: { [part: string]: IconName } = { pages: 'page', menus: 'menu', details: 'details', design: 'design' };
/** A copy, with the place that it is for. */
export type Copy = WaitingCopy & { place: Place };
/** What waits for this person: copies first, because others wait for those, then what can’t go out as it is, and then what has no page. `all` is null while the template stops. */
export function needsOf({ all, content, collections, copies, several, owns, address }: {
  all: Everything | null; content: { entries: { [id: string]: { collection: string; body: Body } }; mayChange?: string[] | undefined }; collections: Collection[];
  copies: Copy[]; /** They take part in several places, so each copy says which it is for. */ several: boolean; /** Site details and the design are changed by owners only. */ owns: boolean; address(id: string, collection?: string): string;
}): Need[] {
  const named = { entries: content.entries, collections }, edits = collections.some(c => c.mayAdd), name = (id: string) => titleOf(named, id);
  const waits = copies.flatMap((c): Need[] => {
    const by = `${c.preparedBy} made it${several ? ` for ${c.place.label}` : ''}, with ${c.changes === 1 ? '1 change' : `${c.changes} changes`}.`, href = `#/releases/${c.candidateId}`;
    return c.approved ? c.place.may.includes('publish') ? [{ title: `Copy ${c.candidateId} can be published`, detail: by, href, icon: 'publish', tone: 'draft', status: 'Waiting' }] : []
      // Whoever worked on it may have to leave it to someone else. The server knows.
      : c.mayApprove ? [{ title: `Copy ${c.candidateId} waits for your approval`, detail: by, href, icon: 'publish', tone: 'draft', status: 'Waiting' }] : [];
  });
  const may = (id: string) => !content.mayChange || content.mayChange.includes(id), first = (says: string) => /^.*?\.(?=\s|$)/.exec(says)?.[0] ?? says;
  if (!edits) return waits; // Someone who only reads can’t put the rest right.
  const pages = all ? listed(all) : { site: [], records: [], off: [] }, lost = new Map<string, string[]>();
  // One that no page shows any more stops nothing.
  const shown = collections.find(c => c.part === 'menus')?.menus;
  for (const l of all?.lost ?? []) if (!shown || shown.includes(l.menu)) lost.set(l.menu, [...lost.get(l.menu) ?? [], l.label]);
  const main = collections.find(c => c.main), empty = main?.mayAdd && !main.unused && !Object.values(content.entries).some(e => e.collection === main.id);
  return [...waits,
    ...(empty ? [{ title: main.plural, detail: 'There are none yet. Open the list to make the first.', href: '#/exhibitions', icon: 'entries', tone: 'draft', status: 'To begin' } satisfies Need] : []),
    ...pages.site.filter(p => p.entry !== undefined && p.twice).map((p): Need => ({ title: name(p.entry!), detail: `Another page has the address ${p.path} too.`, href: address(p.entry!), icon: 'page', tone: 'stop', status: 'Stops publishing' })),
    ...pages.off.filter(p => p.entry !== undefined && p.path && !p.template).map((p): Need => ({ title: name(p.entry!), detail: 'It needs a template.', href: address(p.entry!), icon: 'page', tone: 'stop', status: 'Stops publishing' })),
    ...[...lost].map(([menu, items]): Need => ({ title: name(menu), detail: `${items.join(' and ')} ${items.length === 1 ? 'goes' : 'go'} nowhere.`, href: address(menu), icon: 'menu', tone: 'stop', status: 'Stops publishing' })),
    ...Object.entries(content.entries).flatMap(([id, e]): Need[] => {
      const c = collections.find(c => c.id === e.collection), its = may(id) && (owns || c?.part !== 'details' && c?.part !== 'design') ? troublesOf(content as never, collections, id, all).filter(t => t.stops) : [];
      return its.length ? [{ title: name(id), detail: its.map(t => t.says).join(' '), href: address(id), icon: c?.part ? ICONS[c.part]! : 'entries', tone: 'stop', status: 'Stops publishing' }] : [];
    }),
    // Only an owner sees all that a page can depend on.
    ...(all && main?.owner !== undefined ? collections.flatMap((c): Need[] => {
      const count = Object.values(content.entries).filter(e => e.collection === c.id).length;
      if (c.part || !count) return [];
      const site = onSite(all, collections, c.id), { without } = site, as = { icon: 'entries', tone: 'draft', status: 'Not on the site' } as const, list = address('', c.id);
      return site.problem && site.problem.why !== 'unfilled' ? [{ ...as, title: c.plural, detail: first(site.problem.says), href: list }]
        : without.length ? [{ ...as, title: without.length === 1 ? name(without[0]!) : c.plural, detail: without.length === 1 ? 'It has no page yet.' : `${without.length} of ${count} ${lower(c.plural)} have no page yet.`, href: without.length === 1 ? address(without[0]!) : `${list}/~attention` }] : [];
    }) : []),
  ];
}

/** What someone opened last on this computer: only the IDs of entries, under their own, so that nothing can be read from it. It goes when they sign out. */
const RECENT = 'wiblet:recent:', MOST = 5;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function recentOf(person: string, storage?: Store): string[] {
  try { const v: unknown = JSON.parse((storage ?? localStorage).getItem(RECENT + person) ?? '[]'); return Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string').slice(0, MOST) : []; } catch { return []; }
}
export function opened(person: string, id: string, storage?: Store): void { try { (storage ?? localStorage).setItem(RECENT + person, JSON.stringify([id, ...recentOf(person, storage).filter(x => x !== id)].slice(0, MOST))); } catch { /* It is only a help. */ } }
export function forgetRecent(person: string, storage?: Store): void { try { (storage ?? localStorage).removeItem(RECENT + person); } catch { /* Then there is nothing to forget. */ } }
