import { useEffect, useMemo, useState } from 'react';
import type { Connection } from '../connection.ts';
import { peopleAccess } from '../people-access.ts';
import { askPlaces } from '../release-area.tsx';
import type { Releases } from '../release-connection.ts';

/**
 * Whether publishing is on, asked only for an owner who takes part in no stage. Mostly nobody has turned it on yet, but someone may have taken
 * them out of every one. Undefined until the server says. Someone who isn’t an owner any more reads nothing of it. The server names no stage
 * that is private to them, so if all are, it says that none is on.
 */
export function usePublished(link: Pick<Connection, 'request'>, releases: Releases, asks: boolean): boolean | undefined {
  const access = useMemo(() => peopleAccess(link), [link]), [on, setOn] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    if (!asks) return;
    let turn = 0, wait = 1000, timer: ReturnType<typeof setTimeout>;
    const look = () => {
      clearTimeout(timer); const mine = ++turn;
      access.settings().then(async at => {
        if (at && !at.length) return false;
        // They may just have turned it on, and take part. Then that is for the list of their stages to say.
        return !at || !(await releases.places()).length || undefined;
      }).then(is => { if (mine !== turn) return; wait = 1000; if (is !== undefined) setOn(is); else askPlaces(releases); }, () => { if (mine === turn) timer = setTimeout(look, wait = Math.min(wait * 2, 15_000)); });
    };
    look(); addEventListener('focus', look);
    return () => { turn++; clearTimeout(timer); removeEventListener('focus', look); setOn(undefined); };
  }, [access, releases, asks]);
  return on;
}
