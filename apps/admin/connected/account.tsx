import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './people.css';
import { accountAccess, deviceOf, type SignedIn } from './account-access.ts';
import type { Connection, Person } from './connection.ts';

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

/** One’s own name, password and sessions, for anyone signed in. */
export function AccountScreen({ person, link, onNamed }: { person: Person; link: Pick<Connection, 'request'>; onNamed(name: string): void }) {
  const access = useMemo(() => accountAccess(link), [link]);
  const [seen, setSeen] = useState<SignedIn[] | null>(null), [unread, setUnread] = useState(false);
  const [name, setName] = useState(person.name), [busy, setBusy] = useState<'name' | 'password' | 'others' | ''>('');
  /** What was said last, and under which heading. */
  const [said, setSaid] = useState<{ under: 'name' | 'password' | 'others'; words: string; wrong?: true } | null>(null);
  const turn = useRef(0), sessions = useRef<HTMLHeadingElement>(null), here = useRef(true);
  const read = useCallback(async () => {
    const mine = ++turn.current, now = await access.sessions().catch(() => null);
    if (mine !== turn.current) return;
    setUnread(!now); if (now) setSeen(now);
  }, [access]);
  useEffect(() => { here.current = true; void read(); addEventListener('focus', read); return () => { here.current = false; turn.current++; removeEventListener('focus', read); }; }, [read]);
  const doing = async (what: 'name' | 'password' | 'others', run: () => Promise<{ words: string; wrong?: true }>) => {
    if (busy) return;
    setBusy(what); setSaid(null);
    const answer = await run();
    if (!here.current) return;
    setBusy(''); setSaid({ under: what, ...answer });
  };
  const unclear = (again: string) => ({ words: `The server didn’t give a clear answer, so this may or may not have been done. ${again}`, wrong: true as const });

  const rename = () => doing('name', async () => {
    const answer = await access.rename(name.trim());
    if (answer.status === 'saved') { setName(answer.name); onNamed(answer.name); return { words: `You are ${answer.name} from now on, also on what you wrote before.` }; }
    return answer.status === 'name' ? { words: 'Type your name on one line, up to 100 characters.', wrong: true } : unclear('Save it again.');
  });
  const change = (form: HTMLFormElement) => doing('password', async () => {
    const given = new FormData(form), answer = await access.changePassword(String(given.get('current')), String(given.get('password')));
    if (answer === 'saved') { form.reset(); void read(); return { words: 'Your password is changed, and you are signed out everywhere else.' }; }
    return answer === 'current' ? { words: 'That isn’t the password you have now. Nothing was changed.', wrong: true } : answer === 'password' ? { words: 'Use 16 to 128 characters for the new password.', wrong: true }
      : answer === 'wait' ? { words: 'Too many wrong tries. Wait 5 minutes, then try again.', wrong: true } : unclear('Try again. If it says that the first one is wrong, the new one is yours already.');
  });
  const leaveOthers = () => doing('others', async () => {
    const answer = await access.signOutOthers();
    await read(); sessions.current?.focus();
    return answer === 'saved' ? { words: 'You are signed out everywhere else.' } : unclear('Try again. It is safe.');
  });
  const note = (under: string) => { const words = said?.under === under ? said : null; return <><p role="status">{!words?.wrong && words?.words}</p><p role="alert" className="wb-problem">{words?.wrong && words.words}</p></>; };
  const others = seen?.filter(s => !s.current) ?? [];

  return <div className="wb-list wb-structure wb-people"><h1>Your account</h1>
    <p>You sign in with {person.email}. That address can’t be changed yet.</p>
    <section aria-labelledby="wb-account-name"><form className="wb-create" onSubmit={e => { e.preventDefault(); void rename(); }}><h2 id="wb-account-name">Your name</h2>
      <label>Name<input value={name} onChange={e => setName(e.currentTarget.value)} autoComplete="name" maxLength={100} aria-describedby="wb-account-who" /><small id="wb-account-who">Everyone who works on the site sees it.</small></label>
      {note('name')}
      <button className="wb-button" data-main aria-disabled={!!busy}>{busy === 'name' ? 'Saving…' : 'Save the name'}</button></form></section>
    <section aria-labelledby="wb-account-password"><form method="post" className="wb-create" onSubmit={e => { e.preventDefault(); void change(e.currentTarget); }}><h2 id="wb-account-password">Your password</h2>
      {/* So that a password manager knows whose it is. */}
      <input type="email" autoComplete="username" value={person.email} readOnly hidden aria-label="Email" />
      <label>Current password<input name="current" type="password" autoComplete="current-password" maxLength={128} required /></label>
      <label>New password<input name="password" type="password" autoComplete="new-password" minLength={16} maxLength={128} aria-describedby="wb-account-length" required /><small id="wb-account-length">At least 16 characters. You are then signed out everywhere but here.</small></label>
      {note('password')}
      <button className="wb-button" data-main aria-disabled={!!busy}>{busy === 'password' ? 'Changing…' : 'Change the password'}</button></form></section>
    <section aria-labelledby="wb-account-where"><h2 id="wb-account-where" ref={sessions} tabIndex={-1}>Where you are signed in</h2>
      {unread && <p role="alert">Can’t read where you are signed in.{seen ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void read()}>Try again</button></p>}
      {!seen ? !unread && <p>Reading…</p> : <ul>{seen.map((s, n) => <li key={`${s.at} ${n}`}><div><strong>{deviceOf(s.agent)}{s.current && ' (this one)'}</strong><span>Since <time dateTime={s.at}>{when(s.at)}</time>. It ends by itself on <time dateTime={s.until}>{when(s.until)}</time></span></div></li>)}</ul>}
      {seen && (others.length ? <><p>If one of these isn’t you, sign it out and change your password. Work that isn’t saved there is lost.</p>
        <p><button type="button" className="wb-button" aria-disabled={!!busy} onClick={() => void leaveOthers()}>{busy === 'others' ? 'Signing out…' : 'Sign out everywhere else'}</button></p></> : <p>You are signed in nowhere else.</p>)}
      {note('others')}</section>
  </div>;
}
