// Forms and SEO of an installation, on Test, in the Workbench’s own list. Each is there only while the server says so: test-tools.ts.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Empty, PageHead, Waiting } from '../src/index.ts';
import type { Installation } from './connection.ts';
import { formsAt, formsRoot, installedFormsSlot, type FormsSlot } from './installed-forms-slot.ts';
import { InstalledFormsView } from './installed-forms-view.tsx';
import './plugins.css';
import './seo.css';
import { seoTransport, type PagesSaid } from './seo-transport.ts';
import type { AuditWindow } from './seo-page-window.ts';
import { TestSeo } from './test-seo.tsx';
import { testTools, type SeoGrant } from './test-tools.ts';
import type { Screen } from './workbench.tsx';

export const SEO = '#/seo';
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

function SeoScreen({ grant, site, onRead }: { grant: SeoGrant; site: string; onRead(): void }) {
  const [tries, setTries] = useState(0); // Another try begins with nothing of the one before.
  return <SeoChecks key={`${grant.revision} ${grant.release} ${tries}`} {...{ grant, site, onRead }} again={() => { onRead(); setTries(n => n + 1); }} />;
}
function SeoChecks({ grant, site, onRead, again: onAgain }: { grant: SeoGrant; site: string; onRead(): void; again(): void }) {
  const [said, setSaid] = useState<PagesSaid | null>(), [cursor, setCursor] = useState<string | null>(null), [over, setOver] = useState(false);
  /** The copy that the first set was about. A later set of anything else isn’t shown. */
  const first = useRef<Pick<AuditWindow, 'bundle' | 'policy'> | null>(null), [stop] = useState(() => new AbortController());
  useEffect(() => () => stop.abort(), [stop]);
  const actions = useMemo(() => seoTransport({ revision: grant.revision, withdrawn: stop.signal, lost: onRead, refused: () => { setOver(true); onRead(); } }), [grant.revision, stop, onRead]);
  const selection = useMemo(() => ({ installation: grant.installation, site, workspace: 'main' as const, stage: 'test' as const, destination: 'test' as const, release: grant.release }), [grant.installation, grant.release, site]);
  useEffect(() => {
    let here = true; setSaid(undefined);
    actions.pages({ ...selection, limit: 20, cursor }).then(now => { if (!here) return; if (now.status === 'ok') first.current ??= { bundle: now.bundle, policy: now.policy }; setSaid(now); }, () => { if (here) setSaid(null); });
    return () => { here = false; };
  }, [actions, selection, cursor]);
  const again = <button type="button" className="wb-button" onClick={onAgain}>Try again</button>;
  if (said === undefined) return <><PageHead title="SEO" /><div className="wb-body"><Waiting label="Checking the pages on Test…" rows={4} /></div></>;
  if (over || !said || said.status !== 'ok') return <><PageHead title="SEO" /><div className="wb-body"><div role="alert"><Empty title="The page checks aren’t available." action={again}>The release on Test or your access may have changed. Nothing on the site was changed.</Empty></div></div></>;
  return <div className="wb-body wb-seo">
    <TestSeo token={grant.revision} selection={selection} bundle={first.current!.bundle} policy={first.current!.policy} answer={{ token: grant.revision, result: said }} actions={actions}
      mayEdit={(path, field) => grant.fields.some(f => f.path === path && f.field === field)} next={setCursor} />
    {cursor && <p><button type="button" className="wb-button" onClick={() => setCursor(null)}>Back to the first set</button></p>}
  </div>;
}

const Away = ({ title, asking, again }: { title: string; asking: boolean; again?: (() => void) | undefined }) => <><PageHead title={title} /><div className="wb-body">
  {asking ? <Waiting label={`Reading ${title}…`} rows={3} /> : <Empty title={`${title} isn’t available to you now.`} action={again && <button type="button" className="wb-button" onClick={again}>Try again</button>}>It is listed here while you have access to it on Test.</Empty>}</div></>;

/**
 * The two screens. Their addresses always lead somewhere, so that a link never opens another part of the site in their place, but only one that the
 * server offers this person is listed.
 */
export function useTestTools({ here, old, actor, onRead }: { here: Installation | undefined; old: boolean; actor: string; onRead(): void }): Screen[] {
  const said = JSON.stringify(here?.testTools ?? null), { forms, seo } = useMemo(() => testTools(JSON.parse(said), actor), [said, actor]), site = here?.site?.id;
  // The next look at the installation says whether the session is over, and if so it ends the whole Workbench.
  const read = useRef(onRead); read.current = onRead;
  const look = useCallback(() => read.current(), []);
  const { host, asking, again } = useForms(site && !old ? forms : null, actor, look);
  return [
    { label: 'Forms', href: formsRoot, icon: 'form', under: 'visitors', owns: formsAt, listed: !!host,
      render: (_, __, at) => host ? <InstalledFormsView hash={at} host={host} onGo={go} /> : <Away title="Forms" asking={asking} again={forms ? again : undefined} /> },
    { label: 'SEO', href: SEO, icon: 'lines', under: 'site', listed: !!seo,
      render: () => seo && site ? <SeoScreen grant={seo} site={site} onRead={look} /> : <Away title="SEO" asking={false} /> },
  ];
}
