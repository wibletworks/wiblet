// Forms of an installation, on Test, in the Workbench’s own list. It is there only while the server says so: test-tools.ts.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Empty, PageHead, Waiting } from '../src/index.ts';
import type { Installation } from './connection.ts';
import { formsAt, formsRoot, installedFormsSlot, type FormsSlot } from './installed-forms-slot.ts';
import { InstalledFormsView } from './installed-forms-view.tsx';
import './plugins.css';
import { testTools } from './test-tools.ts';
import type { Screen } from './workbench.tsx';

/** After a failed answer Forms is asked for again, each time later, for as long as the server lists it. */
const AGAIN = [15_000, 60_000, 300_000];
const nobody = { subscribe: () => () => {}, get: () => null };
const go = (to: string, instead?: boolean) => { if (instead) location.replace(to); else location.hash = to; };

/** `old` is while the installation can’t be read. Nobody then says that a grant still stands, so what visitors wrote goes from the screen. */
function useForms(revision: string | null, actor: string, lost: () => void) {
  const [slot, setSlot] = useState<FormsSlot | null>(null), [asking, setAsking] = useState(false), [tries, setTries] = useState(0), failed = useRef(0);
  useEffect(() => { failed.current = 0; }, [revision, actor]);
  // Before the screen is drawn again, so that nothing of an ended grant is seen once more.
  useLayoutEffect(() => {
    if (!revision) return;
    const grant = new AbortController(), now = installedFormsSlot({ actor, revision, withdrawn: grant.signal, current: () => !grant.signal.aborted, lost });
    let here = true, later: ReturnType<typeof setTimeout> | undefined;
    const look = () => { if (here && !now.get() && later === undefined) later = setTimeout(() => setTries(n => n + 1), AGAIN[Math.min(failed.current++, AGAIN.length - 1)]); };
    setSlot(now); setAsking(true);
    const quiet = now.subscribe(look), done = () => { if (here) { setAsking(false); if (now.get()) failed.current = 0; look(); } };
    now.ready.then(done, done);
    return () => { here = false; clearTimeout(later); quiet(); grant.abort(); setSlot(null); setAsking(false); };
  }, [revision, actor, lost, tries]);
  const host = useSyncExternalStore((slot ?? nobody).subscribe, (slot ?? nobody).get);
  return { host, asking, again: useCallback(() => setTries(n => n + 1), []) };
}

const Away = ({ title, asking, again }: { title: string; asking: boolean; again?: (() => void) | undefined }) => <><PageHead title={title} /><div className="wb-body">
  {asking ? <Waiting label={`Reading ${title}…`} rows={3} /> : <Empty title={`${title} isn’t available to you now.`} action={again && <button type="button" className="wb-button" onClick={again}>Try again</button>}>It is listed here while you have access to it on Test.</Empty>}</div></>;

/**
 * Its address always leads somewhere, so that a link never opens another part of the site in its place, but it is listed only when the server offers
 * it to this person.
 */
export function useTestTools({ here, old, actor, onRead }: { here: Installation | undefined; old: boolean; actor: string; onRead(): void }): Screen[] {
  const said = JSON.stringify(here?.testTools ?? null), { forms } = useMemo(() => testTools(JSON.parse(said), actor), [said, actor]), site = here?.site?.id;
  // The next look at the installation says whether the session is over, and if so it ends the whole Workbench.
  const read = useRef(onRead); read.current = onRead;
  const look = useCallback(() => read.current(), []);
  const { host, asking, again } = useForms(site && !old ? forms : null, actor, look);
  return [
    { label: 'Forms', href: formsRoot, icon: 'form', under: 'visitors', owns: formsAt, listed: !!host,
      render: (_, __, at) => host ? <InstalledFormsView hash={at} host={host} onGo={go} /> : <Away title="Forms" asking={asking} again={forms ? again : undefined} /> },
  ];
}
