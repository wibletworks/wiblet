import { useState } from 'react';
import { Said, Words } from '../src/index.ts';
import { signIn, whoIsHere, type Person, type Send } from './connection.ts';
import { Door } from './door.tsx';
import { Recover } from './recover.tsx';

// Keep the single-use code out of React state and clear it before waiting for the server.
export function submitSignIn(form: HTMLFormElement, send?: Send) {
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const code = field('authenticator');
  const withCode = code.value !== '';
  const pending = signIn(field('email').value, field('password').value, send, code.value);
  code.value = '';
  return { pending, withCode };
}

export function SignIn({ note, what, onIn }: { note: string; what: string; onIn(person: Person): void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(note);
  const [recovering, setRecovering] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const { pending, withCode } = submitSignIn(e.currentTarget);
    setBusy(true); setProblem('');
    const said = await pending;
    // Signed in only once the server recognises the cookie.
    const person = said === 'in' ? await whoIsHere().catch(() => undefined) : undefined;
    if (person) return onIn(person);
    setBusy(false);
    setProblem(withCode && (said === 'refused' || said === 'unknown')
      ? 'Check your email and password. Try a fresh code.'
      : said === 'refused' ? 'That email and password don’t match an account.'
        : said === 'wait' ? 'Too many tries. Wait a moment, then try again.'
          : person === null ? 'This browser didn’t keep your sign-in. Allow cookies for this address, then try again.'
            : 'The server didn’t answer as expected, so we don’t know if you’re signed in. Try again.');
  };
  if (recovering) return <Recover onLeave={said => { setRecovering(false); setProblem(said); }} />;
  return <Door title="Sign in to Wiblet" foot={what}>
    <form method="post" onSubmit={e => void submit(e)}>
      <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <label>Authenticator code
        <input name="authenticator" type="text" inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" title="Enter six digits without spaces" aria-describedby="code-help" readOnly={busy} />
      </label>
      <p id="code-help">If you set up an authenticator, you must enter its current six digits. Otherwise leave this blank.</p>
      <Said>{problem}</Said>
      <button className="wb-button" data-main aria-disabled={busy}><Words of={['Sign in', 'Signing in…']} show={busy ? 1 : 0} /></button>
    </form>
    <details>
      <summary>Lost your authenticator?</summary>
      <p>Contact whoever runs this installation. They check that it’s you, and give you a recovery code. You also need your password.</p>
      <button type="button" className="wb-button" onClick={() => { if (!busy) setRecovering(true); }}>I have a recovery code</button>
      <p>Never send anyone your setup key, password or sign-in code.</p>
    </details>
  </Door>;
}
