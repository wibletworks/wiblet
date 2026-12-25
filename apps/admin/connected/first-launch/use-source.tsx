import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, Said, Words } from '../../src/index.ts';
import type { Ask, SourceLink, State, Trouble } from './contract.ts';

export interface Asking {
  /** Undefined until the server has answered once. */
  state: State | undefined;
  /** The last look had no answer. */
  lost: boolean;
  /** What is being asked now, or null. */
  asked: Ask['do'] | null;
  /** Something is under way, here or on the server. Another press does nothing. */
  busy: boolean;
  /** What went wrong, until someone changes what they typed. */
  trouble: Trouble | undefined;
  ask(what: Ask): Promise<State | null>;
  read(): Promise<void>;
  /** They are putting it right. */
  mend(): void;
  /** Waits for their password. What stands behind it stays as it was. */
  held: Ask | null;
  /** What was wrong with the password. */
  wrong: Trouble | undefined;
  drop(): void;
}
const NO_ANSWER: Trouble = { code: 'unavailable', says: 'The server didn’t answer, so this may not have been done.', fix: 'Try again.' };

/** What the server says of where the site comes from, and one question at a time about it. */
export function useSource(link: SourceLink): Asking {
  const [state, setState] = useState<State>(), [lost, setLost] = useState(false), [asked, setAsked] = useState<Ask['do'] | null>(null);
  const [failed, setFailed] = useState<Trouble>(), [mended, setMended] = useState<Trouble>(), [held, setHeld] = useState<Ask | null>(null), [wrong, setWrong] = useState<Trouble>();
  /** Only the newest answer counts, and one that was asked for before something was done is old. */
  const turn = useRef(0), waits = useRef(false), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; turn.current++; }; }, []);
  const read = useCallback(async () => {
    if (waits.current) return;
    const mine = ++turn.current, now = await link.read().catch(() => null);
    if (mine !== turn.current) return;
    setLost(!now); if (now) setState(now);
  }, [link]);
  const ask = useCallback(async (what: Ask): Promise<State | null> => {
    if (waits.current) return null;
    const mine = ++turn.current; waits.current = true; setAsked(what.do); setFailed(undefined);
    const now = await link.ask(what).catch(() => null);
    waits.current = false;
    if (mine !== turn.current || !here.current) return null;
    setAsked(null);
    if (!now) { setFailed({ ...NO_ANSWER }); void read(); return null; }
    setLost(false); setWrong(undefined);
    if (now.trouble?.code === 'ask-password' && what.do !== 'password') { setHeld(what); return now; }
    if (what.do === 'password' && now.trouble?.code === 'password') { setWrong(now.trouble); return now; }
    // The password alone changes nothing that is shown.
    if (what.do !== 'password') { setState(now); setMended(undefined); }
    return now;
  }, [link, read]);
  useEffect(() => { void read(); }, [read]);
  const slow = !!state?.busy;
  // It is the server that works, so this only looks.
  useEffect(() => { if (!slow || asked) return; const again = setTimeout(() => void read(), 1000); return () => clearTimeout(again); }, [slow, asked, state, lost, read]);
  // Someone may have gone on in a terminal. What was just said stays until they do something about it.
  useEffect(() => { const look = () => { if (!state?.trouble) void read(); }; addEventListener('focus', look); return () => removeEventListener('focus', look); }, [read, state]);
  const trouble = failed ?? (state?.trouble === mended ? undefined : state?.trouble);
  return { state, lost, asked, busy: !!asked || slow, trouble, ask, read, wrong,
    mend: () => { setFailed(undefined); setMended(state?.trouble); }, held, drop: () => { setHeld(null); setWrong(undefined); } };
}

/** Over any step that asks for the password once more. Then the same step goes on by itself. */
export function PasswordAgain({ source }: { source: Asking }) {
  const { held, wrong } = source;
  return held && <Dialog title="Your password, once more" detail="It has been a while since you signed in, and this step has to be sure that it’s you." busy={source.asked === 'password'} onClose={source.drop}>
    <form className="wb-create" method="post" onSubmit={async e => {
      e.preventDefault();
      const box = e.currentTarget, password = String(new FormData(box).get('password')), said = await source.ask({ do: 'password', password });
      if (!said) return;
      if (said.trouble?.code === 'password' || said.trouble?.code === 'ask-password') return box.querySelector('input')?.select();
      source.drop(); await source.ask(held);
    }}>
      <label>Password<input name="password" type="password" autoComplete="current-password" required aria-describedby="wb-again-said" aria-invalid={!!wrong || undefined} /></label>
      <Said id="wb-again-said">{wrong ? <>{wrong.says}{wrong.fix && ` ${wrong.fix}`}</> : source.trouble?.code === 'unavailable' && source.trouble.says}</Said>
      <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={source.busy} onClick={() => { if (!source.busy) source.drop(); }}>Cancel</button>
        <button className="wb-button" data-main="" aria-disabled={source.busy}><Words of={['Go on', 'Checking…']} show={source.busy ? 1 : 0} /></button></div>
    </form></Dialog>;
}
