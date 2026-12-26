import { useRef, useState } from 'react';
import { Said, Words } from '../src/index.ts';
import { AuthenticatorKey } from './authenticator-key.tsx';
import { Door } from './door.tsx';
import { readRecovery, useRecovery, type Recovering } from './people-access.ts';

/** For someone who lost their authenticator and has a code from whoever runs the installation. */
export function Recover({ onLeave }: { onLeave(note: string): void }) {
  const [fresh, setFresh] = useState<{ key: string; setup: string; email: string } | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  /** Needed twice, and in nothing that is drawn. */
  const given = useRef<Recovering | null>(null);
  /** The last try had no clear answer, so it may be done. */
  const unsure = useRef(false);
  const again = (note: string) => { given.current = null; setFresh(null); setProblem(note); };

  const prove = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget), typed = { email: String(form.get('email')), password: String(form.get('password')), code: String(form.get('code')) };
    setBusy(true); setProblem('');
    const said = await readRecovery(typed);
    setBusy(false);
    if (typeof said === 'object') { given.current = typed; unsure.current = false; return setFresh({ ...said, email: typed.email.trim() }); }
    setProblem(said === 'refused' ? 'Those three don’t go together, or the code doesn’t work any more. Check all three. After five wrong tries, or 15 minutes, you need a new code.'
      : said === 'wait' ? 'Too many tries. Wait a moment, then try again.'
      : said === 'off' ? 'Sign-ins here don’t need an authenticator. Sign in with your email and password.' : 'The server didn’t answer as expected. Nothing was changed. Try again.');
  };
  const replace = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || !fresh || !given.current) return;
    const field = e.currentTarget.elements.namedItem('authenticator') as HTMLInputElement, authenticator = field.value;
    field.value = ''; // It counts once, so it isn’t kept.
    setBusy(true); setProblem('');
    const said = await useRecovery({ ...given.current, setup: fresh.setup, authenticator });
    if (said === 'recovered') return onLeave('Your new authenticator is set up. Wait until your app shows a new code. Then sign in.');
    if (said === 'refused' && unsure.current) return onLeave('Your recovery code was used, perhaps by you just now. Wait until your app shows a new code. Then sign in.');
    setBusy(false); unsure.current ||= said === 'unknown';
    if (said === 'refused') return again('The recovery code doesn’t work any more. Nothing was changed. Ask for a new one.');
    setProblem(said === 'authenticator' ? 'That code wasn’t accepted. Nothing was changed. Enter the one your app shows now, or the next one.' : said === 'wait' ? 'Too many tries. Wait a moment, then try again.' : 'No clear answer, so this may be done. Keep the key in your app, and try again with a new code.');
  };

  const back = <button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onLeave(''); }}>Back to sign-in</button>;
  if (fresh) return <Door key="key" title="Set up a new authenticator">
    <form method="post" onSubmit={e => void replace(e)}>
      <AuthenticatorKey secret={fresh.key} email={fresh.email} />
      <label>Authenticator code<input name="authenticator" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" title="Enter six digits without spaces" aria-describedby={problem ? 'wb-code wb-recover-said' : 'wb-code'} aria-invalid={problem.startsWith('That code') || undefined} readOnly={busy} required autoFocus /></label>
      <p id="wb-code">The six digits that the app shows for it now. Then your old authenticator stops working, and you are signed out everywhere.</p>
      <Said id="wb-recover-said">{problem}</Said>
      <button className="wb-button" data-main="" aria-disabled={busy}><Words of={['Replace my authenticator', 'Replacing it…']} show={busy ? 1 : 0} /></button>
    </form>{back}</Door>;
  return <Door key="who" title="Replace a lost authenticator">
    <p>You need a recovery code from whoever runs this installation. They check that it’s you, and make one at its terminal. Nobody else can make one, also not an owner.</p>
    <form method="post" onSubmit={e => void prove(e)}>
      <label>Email<input name="email" type="email" autoComplete="username" readOnly={busy} required autoFocus /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" readOnly={busy} required /></label>
      <label>Recovery code<input name="code" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={60} aria-describedby={problem ? 'wb-recovery wb-recover-said' : 'wb-recovery'} readOnly={busy} required /></label>
      <p id="wb-recovery">Six groups of four. Without your password it can’t help. If you lost that too, nobody can let you back in yet.</p>
      <Said id="wb-recover-said">{problem}</Said>
      <button className="wb-button" data-main="" aria-disabled={busy}><Words of={['Continue', 'Checking…']} show={busy ? 1 : 0} /></button>
    </form>{back}</Door>;
}
