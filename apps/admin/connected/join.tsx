import { useEffect, useRef, useState } from 'react';
import { Said, Words } from '../src/index.ts';
import { signIn, whoIsHere, type Person } from './connection.ts';
import { Door } from './door.tsx';
import { named } from './jobs.ts';
import { readLink, useCode, type LinkFor } from './people-access.ts';

/** For whoever opens a link that an owner made. `here` is who this browser is signed in as, if anyone. */
export function Join({ code, here, onIn, onLeave }: { code: string; here: Person | null; onIn(person: Person): void; onLeave(note: string): void }) {
  const [shown, setShown] = useState<LinkFor | 'over' | 'unread' | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  /** The last try had no clear answer, so the link may be spent and the password already theirs. */
  const unsure = useRef(false);
  const read = async () => { setShown(null); setShown(await readLink(code).then(l => l ?? 'over' as const, () => 'unread' as const)); };
  useEffect(() => { void read(); }, [code]);

  if (!shown) return <Door title="Wiblet"><p role="status">Reading what this link is for…</p></Door>;
  if (shown === 'unread') return <Door title="Can’t reach Wiblet"><p role="alert">The server didn’t answer, so we don’t know what this link is for.</p><button type="button" className="wb-button" data-main autoFocus onClick={() => void read()}>Try again</button></Door>;
  if (shown === 'over') return <Door title="This link doesn’t work"><p role="alert">It works once, for 7 days, and whoever made it can take it back. Ask them for a new one. If you chose a password with it already, sign in.</p>
    <button type="button" className="wb-button" data-main autoFocus onClick={() => onLeave('')}>{here ? 'Carry on' : 'Sign in'}</button></Door>;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const password = String(new FormData(e.currentTarget).get('password'));
    setBusy(true); setProblem('');
    const said = await useCode(code, password);
    if (said === 'joined' || said === 'code' && unsure.current) {
      const person = await signIn(shown.email, password) === 'in' ? await whoIsHere().catch(() => null) : null;
      if (person) return onIn(person);
      if (said === 'joined') return onLeave('Your password is set. Sign in with it.');
    }
    setBusy(false); unsure.current ||= said === 'unknown';
    if (said === 'code') return setShown('over');
    setProblem(said === 'password' ? 'Use 16 to 128 characters for the password.' : 'No clear answer, so this may be done. Try the same password again.');
  };
  const invited = shown.kind === 'invitation';
  return <Door title={invited ? `Join ${shown.site}` : 'Choose a new password'}>
    <p>{invited ? <>{shown.by} invited you, {shown.name}, to work on {shown.site} as {named(shown.jobs)}.</> : <>{shown.by} made this link so that you, {shown.name}, can sign in to {shown.site} again. You will be signed out everywhere else.</>}</p>
    {here && <p>This browser is signed in as {here.name || here.email}. Carrying on here signs them out.</p>}
    <form method="post" onSubmit={e => void submit(e)}>
      <label>Email<input name="email" type="email" autoComplete="username" value={shown.email} readOnly /></label>
      <label>Password<input name="password" type="password" autoComplete="new-password" minLength={16} maxLength={128} aria-describedby={problem ? 'wb-length wb-join-said' : 'wb-length'} aria-invalid={problem.startsWith('Use 16') || undefined} required autoFocus /></label>
      <p id="wb-length">At least 16 characters. You sign in with this email address and password from now on.</p>
      <Said id="wb-join-said">{problem}</Said>
      <button className="wb-button" data-main="" aria-disabled={busy}><Words of={[invited ? 'Join' : 'Save it and sign in', 'Signing you in…']} show={busy ? 1 : 0} /></button>
    </form></Door>;
}
