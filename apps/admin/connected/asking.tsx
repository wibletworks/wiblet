import { useEffect, useId, useRef, useState } from 'react';
import type { PeopleAccess, PeopleChange, PeopleSaid } from './people-access.ts';

export type Asking = { access: PeopleAccess; read(): Promise<void> };
/** One change at a time. After no clear answer the same request can be sent again, and only that one. */
export function useAsk({ access, read }: Asking, onSaved: (said: Extract<PeopleSaid, { status: 'saved' }>) => Promise<void>) {
  const [busy, setBusy] = useState(false), [issues, setIssues] = useState<{ [part: string]: string }>({}), [problem, setProblem] = useState('');
  const [open, setOpen] = useState<{ operationId: string; change: PeopleChange } | null>(null);
  const here = useRef(true), noteId = useId(), words = useRef<HTMLParagraphElement>(null);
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
    if (said.status === 'invalid') { setIssues(said.issues); if (!Object.keys(said.issues).length) setProblem('That wasn’t accepted. Check it and try again.'); }
    else if (said.status === 'stale') setProblem('This changed meanwhile, so nothing was done. Look at it again, then repeat what you wanted.');
    else if (said.status === 'repeated') setProblem('A link was made, but its answer was lost and it can’t be shown again. Make another. For an invitation, take that one back first, under Open invitations.');
    else if (said.status === 'denied') setProblem(said.why === 'self' ? 'You can’t change your own access. Another owner can.' : said.why === 'first' ? 'This is whoever claimed the installation. Their access can’t be changed here.' : 'You can’t change this now. Nothing was done.');
    else if (said.status === 'mismatch') setProblem('That wasn’t accepted. Try again.');
  };
  // “Try again” goes once there is an answer, and would take the keyboard with it.
  useEffect(() => { if (problem && document.activeElement === document.body) words.current?.focus(); }, [problem]);
  const note = <><p ref={words} tabIndex={-1} role="alert" id={noteId} className="wb-problem">{problem || Object.values(issues).join(' ')}</p>
    {open && <p role="alert">The server didn’t give a clear answer, so this may or may not have been done. Trying again can’t do it twice.{' '}
      <button type="button" className="wb-button" aria-disabled={busy} onClick={() => void send(open.change)}>{busy ? 'Trying again…' : 'Try again'}</button></p>}</>;
  const wrong = (part: string) => issues[part] ? { 'aria-invalid': true, 'aria-describedby': noteId } : {};
  return { busy, send, note, wrong };
}
