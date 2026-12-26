import { useEffect, useMemo, useState } from 'react';
import type { Connection } from '../connection.ts';
import { peopleAccess } from '../people-access.ts';

/**
 * Whether publishing is on, asked only for an owner who takes part in no stage. Mostly nobody has turned it on yet, but someone may have taken
 * them out of every one. Undefined until the server says. Someone who isn’t an owner any more reads nothing of it.
 */
export function usePublished(link: Pick<Connection, 'request'>, asks: boolean): boolean | undefined {
  const access = useMemo(() => peopleAccess(link), [link]), [on, setOn] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    if (!asks) return;
    let turn = 0, known = false, wait = 1000, timer: ReturnType<typeof setTimeout>;
    const look = () => {
      clearTimeout(timer); const mine = ++turn;
      access.settings().then(at => { if (mine === turn) { known = true; setOn(!at || at.length > 0); } }, () => { if (mine === turn && !known) timer = setTimeout(look, wait = Math.min(wait * 2, 15_000)); });
    };
    look(); addEventListener('focus', look);
    return () => { turn++; clearTimeout(timer); removeEventListener('focus', look); setOn(undefined); };
  }, [access, asks]);
  return on;
}
