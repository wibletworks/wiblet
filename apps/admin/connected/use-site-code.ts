import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Collection, SiteContent } from './connection.ts';
import type { Around, Everything } from './site-preview.ts';
import type { SiteCode } from './site-code/site-code.ts';

const nothing = () => () => {}, none = () => 0, no = () => false;
/**
 * The whole site as this person may read it: undefined until that is known, and null when the site’s code stopped, which only its developer can mend, or when
 * there is no place for it to run in (`useAway`). What
 * was known stays until as much is known of something newer, so nothing on screen goes and comes back, not even while there is no such place.
 */
export function useWhole(code: SiteCode | undefined, collections: Collection[], content: SiteContent | null | undefined): Everything | null | undefined {
  useSyncExternalStore(code?.subscribe ?? nothing, code?.count ?? none, code?.count ?? none);
  const last = useRef<Everything | null | undefined>(undefined);
  if (!code || !content) return undefined;
  const now = code.whole(collections, content), was = last.current;
  if (now === null && was && code.away()) return was;
  return last.current = now === null || now && (!was || now.facts.knows(was.facts)) ? now : was;
}
/** Whether there is no place now where the site’s code can run. Nobody made a mistake then, and what is drawn from it comes again by itself. So whatever is drawn or worded hangs on this too. */
export function useAway(code: SiteCode | undefined): boolean { return useSyncExternalStore(code?.subscribe ?? nothing, code?.away ?? no, no); }
/** Whether something is awaited for longer than a moment. It stays so while other things are awaited one after the other, and ends with the first that comes. Undefined while nothing is awaited or there. */
export function useOverdue(awaited: boolean | undefined, after = 2000): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => { if (awaited === false) return setOver(false); if (!awaited || over) return; const timer = setTimeout(() => setOver(true), after); return () => clearTimeout(timer); }, [awaited, over, after]);
  return over && awaited !== false;
}
/** The site around one entry, with what it was made from. The same while something newer is worked out. `around` is null when it can’t be. */
export function useAround(code: SiteCode | undefined, collections: Collection[], content: SiteContent, entry: { id: string; collection: string } | null): { content: SiteContent; collections: Collection[]; around: Around | null } | undefined {
  useSyncExternalStore(code?.subscribe ?? nothing, code?.count ?? none, code?.count ?? none);
  const last = useRef<{ key: string; now: ReturnType<typeof useAround> }>(null);
  if (!code || !entry) return undefined;
  const key = `${entry.collection} ${entry.id}`, around = code.around(collections, content, entry), was = last.current?.key === key ? last.current.now : undefined;
  if (around === undefined || around === null && was?.around && code.away() || was && was.around === around && was.content === content && was.collections === collections) return was;
  last.current = { key, now: { content, collections, around } };
  return last.current.now;
}
/** What was worked out last about the same thing, for as long as that is being worked out again. */
export function useKept<T>(now: T | undefined, about = ''): T | undefined {
  const last = useRef<{ about: string; value: T | undefined }>(null);
  if (now !== undefined || last.current?.about !== about) last.current = { about, value: now };
  return last.current.value;
}
