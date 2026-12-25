import { useEffect, useRef, useState } from 'react';
import { Lockup, Said, Words } from '../../src/index.ts';
import { Press } from '../../src/ui/brand.tsx';
import { claim, signIn, whoIsHere, type Person } from '../connection.ts';
import { SourceCode } from '../source.tsx';

const wrong = {
  code: 'That code isn’t right, or it has ended. Check it, or run the command again for a new one.',
  name: 'Type your name on one line, up to 100 characters.',
  email: 'That email address wasn’t accepted. Check it.',
  password: 'Use 16 to 128 characters for the password.',
  unknown: 'No clear answer came back. Try again: if it is yours already, you’ll be asked to sign in.',
};
type Wrong = keyof typeof wrong;
interface Given { code: string; name: string; email: string; password: string }

/**
 * The first screen of a new installation, before it has an owner: first the code that shows they are at its computer, then who they are.
 * `command` prints the code there, and `installation` is what it says the code is for. The server looks at all four together,
 * so a wrong code is known only at the end, and leads back to its own field.
 */
export function Welcome({ command, installation, onIn, onClosed, send = claim, enter = signIn, who = whoIsHere }: {
  command: string; installation: string | undefined; onIn(person: Person): void; onClosed(note: string): void;
  /** What asks the server. The pictures and checks give their own. */
  send?: typeof claim; enter?: typeof signIn; who?: typeof whoIsHere;
}) {
  const [step, setStep] = useState<'code' | 'you'>('code'), [given, setGiven] = useState<Given>({ code: '', name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState<Wrong | null>(null), box = useRef<HTMLFormElement>(null), first = useRef(true);
  useEffect(() => {
    if (problem && problem !== 'unknown') return void box.current?.querySelector<HTMLInputElement>(`[name=${problem}]`)?.focus();
    if (!first.current) box.current?.querySelector<HTMLInputElement>('input')?.focus();
    first.current = false;
  }, [step, problem]);
  const field = (name: keyof Given, more = '') => ({ name, required: true, value: given[name], onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setGiven(was => ({ ...was, [name]: e.target.value })); if (problem === name) setProblem(null); },
    'aria-describedby': [problem === name && 'wb-claim-said', more].filter(Boolean).join(' ') || undefined, 'aria-invalid': problem === name || undefined });
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (step === 'code') { setProblem(null); return setStep('you'); }
    setBusy(true); setProblem(null);
    const said = await send(given);
    if (said === 'closed') return onClosed('This installation has an owner now. If that’s you, sign in.');
    if (said === 'claimed') {
      const person = await enter(given.email, given.password) === 'in' ? await who().catch(() => null) : null;
      return person ? onIn(person) : onClosed('This installation is yours. Sign in with the email and password you just chose.');
    }
    setBusy(false); setProblem(said); if (said === 'code') setStep('code');
  };
  return <div className="wb-app wb-welcome"><div className="wb-welcome-in">
    <div className="wb-hello"><Lockup /><Press /></div>
    <main><h1>{step === 'code' ? 'Welcome to Wiblet' : 'Make it yours'}</h1>
      <form ref={box} method="post" onSubmit={e => void go(e)}>
        <div className="wb-welcome-what">{step === 'code' ? <>
          <p>Nobody owns this copy yet. To make it yours, open a terminal in Wiblet’s folder, on the computer it runs on, and run:</p>
          <pre><code>{command}</code></pre>
          <label>Code<input autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus {...field('code', 'wb-code-more')} /></label>
          <p id="wb-code-more" className="wb-small">It works once, for 15 minutes.{installation && <> It has to be for this copy, <strong>installation {installation}</strong>.</>}</p>
        </> : <>
          <p>You’ll be its owner, and sign in with this.</p>
          <label>Your name<input autoComplete="name" {...field('name')} /></label>
          <label>Email<input type="email" autoComplete="username" {...field('email')} /></label>
          <label>Password<input type="password" autoComplete="new-password" minLength={16} maxLength={128} {...field('password', 'wb-length')} /></label>
          <p id="wb-length" className="wb-small">At least 16 characters. Keep it safe: nobody can reset this one.</p>
        </>}</div>
        <Said id="wb-claim-said">{problem && wrong[problem]}</Said>
        <footer>{step === 'you' && <button type="button" className="wb-button" data-quiet="" onClick={() => { if (!busy) { setProblem(null); setStep('code'); } }}>Back</button>}
          <button className="wb-button" data-main="" aria-disabled={busy}><Words of={step === 'code' ? ['Go on'] : ['Claim it', 'Claiming…']} show={busy ? 1 : 0} /></button></footer>
      </form></main>
    <SourceCode />
  </div></div>;
}
