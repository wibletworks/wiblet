import { useEffect, useRef, useState } from 'react';
import type { PeopleAccess, PeopleChange, PeopleSaid } from './people-access.ts';

export type Asking = { access: PeopleAccess; read(): Promise<void> };
const UNCLEAR = 'The server didn’t give a clear answer, so this may or may not have been done. Trying again can’t do it twice.';
/**
 * One change at a time. `issues` belong to parts of it, and `problem` to all of it. After no clear answer, sending the same
 * change again is the same request, so `unclear` says that the button now means Try again.
 */
export function useAsk({ access, read }: Asking, onSaved: (said: Extract<PeopleSaid, { status: 'saved' }>) => Promise<void> | void) {
  const [busy, setBusy] = useState(false), [issues, setIssues] = useState<{ [part: string]: string }>({}), [problem, setProblem] = useState('');
  const [open, setOpen] = useState<{ operationId: string; change: PeopleChange } | null>(null), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const send = async (change: PeopleChange) => {
    if (busy) return;
    const asked = open && JSON.stringify(open.change) === JSON.stringify(change) ? open : { operationId: crypto.randomUUID(), change };
    setBusy(true); setIssues({}); setProblem('');
    const said = await access.change(asked.operationId, change);
    if (!here.current) return;
    setOpen(said.status === 'unknown' ? asked : null);
    if (said.status === 'saved') { setBusy(false); return onSaved(said); }
    await read();
    if (!here.current) return;
    setBusy(false);
    if (said.status === 'invalid') { setIssues(said.issues); setProblem(Object.keys(said.issues).length ? 'Not done yet. Look at what is marked.' : 'That wasn’t accepted. Check it and try again.'); }
    else if (said.status === 'unknown') setProblem(UNCLEAR);
    else if (said.status === 'stale') setProblem('This changed meanwhile, so nothing was done. Look at it again, then repeat what you wanted.');
    else if (said.status === 'repeated') setProblem('A link was made, but its answer was lost and it can’t be shown again. Make another. For an invitation, take that one back first, under Open invitations.');
    else if (said.status === 'denied') setProblem(said.why === 'self' ? 'You can’t change your own access. Another owner can.' : said.why === 'first' ? 'This is whoever claimed the installation. Their access can’t be changed here.' : 'You can’t change this now. Nothing was done.');
    else setProblem('That wasn’t accepted. Try again.');
  };
  return { busy, send, issues, problem, unclear: !!open, /** The one that had no clear answer. */ asked: open?.change, /** It turned out to be done. */ settled: () => { setOpen(null); setIssues({}); setProblem(''); }, clear: () => { setIssues({}); setProblem(''); } };
}
/** For `Words` on a button that sends one: what it does, what it is doing, and once more. */
export const turn = ({ busy, unclear }: { busy: boolean; unclear: boolean }) => busy ? 1 : unclear ? 2 : 0;
