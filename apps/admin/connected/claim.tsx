import { useState } from 'react';
import { claim, signIn, whoIsHere, type Person } from './connection.ts';
import { Door } from './door.tsx';

const wrong = {
  code: 'That code isn’t right, or it has ended. Check it, or run the command again for a new one.',
  name: 'Type your name on one line, up to 100 characters.',
  email: 'That email address wasn’t accepted. Check it.',
  password: 'Use 16 to 128 characters for the password.',
  unknown: 'The server didn’t give a clear answer, so this may be claimed already. Try again. If it was, you’ll be asked to sign in.',
};

/** Before an installation has an owner. `command` prints the code on the computer it runs on, and `installation` is what it says the code is for. */
export function Claim({ command, installation, onIn, onClosed }: { command: string; installation: string | undefined; onIn(person: Person): void; onClosed(note: string): void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget), of = (name: string) => String(form.get(name));
    setBusy(true); setProblem('');
    const said = await claim({ code: of('code'), name: of('name'), email: of('email'), password: of('password') });
    if (said === 'closed') return onClosed('This installation has an owner now. If that’s you, sign in.');
    if (said === 'claimed') {
      const person = await signIn(of('email'), of('password')) === 'in' ? await whoIsHere().catch(() => null) : null;
      return person ? onIn(person) : onClosed('This installation is yours. Sign in with the email and password you just chose.');
    }
    setBusy(false); setProblem(wrong[said]);
  };
  return <Door title="Claim this installation">
    <p>Nobody owns this copy of Wiblet yet. On the computer it runs on, open a terminal in Wiblet’s folder and run:</p>
    <pre><code>{command}</code></pre>
    <p>It prints a code that works once, for 15 minutes.{installation && <> The code has to be for this one, which is <strong>installation {installation}</strong>.</>}</p>
    <p role="alert">{problem}</p>
    <form method="post" onSubmit={e => void submit(e)}>
      <label>Code<input name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} required autoFocus /></label>
      <label>Your name<input name="name" autoComplete="name" required /></label>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="new-password" minLength={16} maxLength={128} aria-describedby="wb-length" required /></label>
      <p id="wb-length">At least 16 characters. Keep it safe: nobody can reset this one.</p>
      <button className="wb-button" data-main aria-disabled={busy}>{busy ? 'Claiming…' : 'Claim it'}</button>
    </form></Door>;
}
