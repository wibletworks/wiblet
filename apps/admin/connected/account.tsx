import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Card, Dialog, Notice, Notices, PageHead, Said, SettingRow, Waiting, Words } from '../src/index.ts';
import { accountAccess, deviceOf, type AccountAccess, type SignedIn } from './account-access.ts';
import type { Connection, Person } from './connection.ts';
import { Failed } from './failed.tsx';
import { when } from './when.ts';

/** One’s own name, password and sessions, for anyone signed in. */
export function AccountScreen({ person, link, onNamed }: { person: Person; link: Pick<Connection, 'request'>; onNamed(name: string): void }) {
  const access = useMemo(() => accountAccess(link), [link]);
  const [seen, setSeen] = useState<SignedIn[] | null>(null), [unread, setUnread] = useState(false), [strict, setStrict] = useState(false);
  const [name, setName] = useState(person.name), [state, setState] = useState<'' | 'Saving' | 'Saved' | 'Not saved'>(''), [wrong, setWrong] = useState(''), [unsure, setUnsure] = useState(false);
  const [asking, setAsking] = useState(false), [leaving, setLeaving] = useState(false), [done, setDone] = useState(''), [unclear, setUnclear] = useState(false);
  const turn = useRef(0), here = useRef(true), sent = useRef(person.name), saving = useRef(false), typed = useRef(name); typed.current = name;
  const read = useCallback(async () => {
    const mine = ++turn.current, now = await access.read().catch(() => null);
    if (mine !== turn.current) return;
    setUnread(!now); if (now) { setSeen(now.sessions); setStrict(now.authenticator); }
  }, [access]);
  useEffect(() => { here.current = true; void read(); addEventListener('focus', read); return () => { here.current = false; turn.current++; removeEventListener('focus', read); }; }, [read]);

  /** Saved on leaving the field, or with Enter. `again` is after no clear answer, when the same name may or may not be stored. */
  const rename = async (again = false) => {
    const wanted = typed.current.trim();
    if (saving.current || !again && wanted === sent.current) return;
    saving.current = true; setState('Saving'); setWrong(''); setUnsure(false);
    const answer = await access.rename(wanted);
    saving.current = false;
    if (answer.status === 'saved') { sent.current = answer.name; onNamed(answer.name); }
    if (!here.current) return;
    if (answer.status === 'saved') { setState('Saved'); if (typed.current.trim() === wanted) setName(answer.name); return; }
    setState('Not saved');
    if (answer.status === 'name') setWrong('Not saved. Type your name on one line, up to 100 characters.'); else setUnsure(true);
  };
  const leaveOthers = async () => {
    if (leaving) return;
    setLeaving(true); setDone(''); setUnclear(false);
    const answer = await access.signOutOthers();
    await read();
    if (!here.current) return;
    setLeaving(false); if (answer === 'saved') setDone('You are signed out everywhere else.'); else setUnclear(true);
  };
  const others = seen?.filter(s => !s.current) ?? [];
  return <>
    <PageHead title="Your account" state={state} />
    <div className="wb-body"><div className="wb-column">
      <Card title="You">
        <SettingRow title="Name" detail="Everyone who works on the site sees it, also on what you wrote before." tone="stop" caution={wrong}>{ids => <input {...ids} aria-invalid={wrong ? true : undefined} value={name} autoComplete="name" maxLength={100}
          onChange={e => { setName(e.currentTarget.value); setState(''); }} onBlur={() => void rename()} onKeyDown={e => { if (e.key === 'Enter') void rename(); }} />}</SettingRow>
        <SettingRow title="Email address" detail="You sign in with it. It can’t be changed yet.">{person.email}</SettingRow>
        <SettingRow title="Password" detail="Changing it signs you out everywhere but here."><button type="button" className="wb-button" onClick={() => { setDone(''); setAsking(true); }}>Change password</button></SettingRow>
      </Card>
      <Card title="Where you are signed in" detail="Each ends by itself after 12 hours. If one of these isn’t you, sign out everywhere else and change your password.">
        {seen ? seen.map((s, n) => <SettingRow key={`${s.at} ${n}`} title={deviceOf(s.agent)} detail={<>Since <time dateTime={s.at}>{when(s.at)}</time>, until <time dateTime={s.until}>{when(s.until)}</time></>}>{s.current ? 'This one' : ''}</SettingRow>) : unread ? <Failed what="where you are signed in" read={() => void read()} /> : <Waiting label="Reading where you are signed in…" rows={1} />}
        {seen && <SettingRow title={others.length ? 'Everywhere else' : 'You are signed in nowhere else'} detail={others.length ? 'Work that isn’t saved there is lost.' : ''}>{others.length > 0 && <button type="button" className="wb-button" aria-disabled={leaving} onClick={() => void leaveOthers()}><Words of={['Sign out everywhere else', 'Signing out…']} show={leaving ? 1 : 0} /></button>}</SettingRow>}
      </Card>
    </div></div>
    <Notices done={done} onClose={() => setDone('')}>{unsure && <Notice actions={<button type="button" className="wb-button" onClick={() => void rename(true)}>Try again</button>}><strong>Your name may not be saved.</strong> The server didn’t give a clear answer. Trying again is safe.</Notice>}
      {unclear && <Notice actions={<button type="button" className="wb-button" onClick={() => void leaveOthers()}>Try again</button>}><strong>You may still be signed in elsewhere.</strong> The server didn’t give a clear answer. Trying again is safe.</Notice>}
      {unread && seen && <Notice actions={<button type="button" className="wb-button" onClick={() => void read()}>Try again</button>}><strong>Can’t read where you are signed in.</strong> What you see may be out of date.</Notice>}</Notices>
    {asking && <Password {...{ access, person, strict }} onClose={() => setAsking(false)} onDone={() => { setAsking(false); setDone('Your password is changed, and you are signed out everywhere else.'); void read(); }} />}
  </>;
}

const WRONG = {
  authenticator: 'That code wasn’t accepted. Nothing was changed. Enter the one your app shows now, or the next one.',
  current: 'That isn’t the password you have now. Nothing was changed.', password: 'Use 16 to 128 characters for the new password.', wait: 'Too many wrong tries. Wait 5 minutes, then try again.',
  unknown: 'The server didn’t give a clear answer, so this may or may not have been done. Try again. If it says that the first one is wrong, the new one is yours already.',
};
function Password({ access, person, strict, onClose, onDone }: { access: AccountAccess; person: Person; strict: boolean; onClose(): void; onDone(): void }) {
  const [busy, setBusy] = useState(false), [wrong, setWrong] = useState<keyof typeof WRONG | ''>(''), [asks, setAsks] = useState(false), id = useId(), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const given = new FormData(e.currentTarget), code = e.currentTarget.elements.namedItem('authenticator') as HTMLInputElement | null;
    if (code) code.value = ''; // It counts once, so it isn’t kept.
    setBusy(true); setWrong('');
    const answer = await access.changePassword(String(given.get('current')), String(given.get('password')), String(given.get('authenticator') ?? ''));
    if (!here.current) return;
    setBusy(false); if (answer === 'saved') onDone(); else { setWrong(answer); if (answer === 'authenticator') setAsks(true); }
  };
  const marked = (part: string) => ({ 'aria-invalid': wrong === part ? true as const : undefined });
  return <Dialog title="Change your password" detail="You are then signed out everywhere but here." busy={busy} onClose={onClose}>
    <form method="post" className="wb-create" onSubmit={e => void submit(e)}>
      {/* So that a password manager knows whose it is. */}
      <input type="email" autoComplete="username" value={person.email} readOnly hidden aria-label="Email" />
      <label>Current password<input name="current" type="password" autoComplete="current-password" maxLength={128} required autoFocus aria-describedby={wrong === 'current' ? `${id}-said` : undefined} {...marked('current')} /></label>
      <label>New password<input name="password" type="password" autoComplete="new-password" minLength={16} maxLength={128} aria-describedby={`${id}-length${wrong === 'password' ? ` ${id}-said` : ''}`} required {...marked('password')} /><small id={`${id}-length`}>At least 16 characters.</small></label>
      {(strict || asks) && <label>Authenticator code<input name="authenticator" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" title="Enter six digits without spaces" aria-describedby={`${id}-code${wrong === 'authenticator' ? ` ${id}-said` : ''}`} required {...marked('authenticator')} /><small id={`${id}-code`}>The six digits that your app shows now.</small></label>}
      <Said id={`${id}-said`}>{wrong && WRONG[wrong]}</Said>
      <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onClose(); }}>Cancel</button><button className="wb-button" data-main="" aria-disabled={busy}><Words of={['Change password', 'Changing…']} show={busy ? 1 : 0} /></button></div>
    </form></Dialog>;
}
