import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './people.css';
import { useAsk } from './asking.tsx';
import type { Connection, Installation, SignIn } from './connection.ts';
import { peopleAccess, type PeopleAccess, type PublishedAt } from './people-access.ts';
import { lower } from './words.ts';

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

/** What this copy of Wiblet holds and how it is set, for an owner. `old` is when the last read had no answer. */
export function InstallationScreen({ here, old, link, onRead }: { here: Installation; old: boolean; link: Pick<Connection, 'signIns' | 'request'>; onRead(): void }) {
  const { site, collections = [], plugins = [] } = here;
  useEffect(onRead, []); // What is shown may be from when they signed in.
  return <div className="wb-list"><h1>Settings</h1>
    {old && <p role="alert">The server didn’t answer, so this may be out of date. <button type="button" className="wb-button" onClick={onRead}>Try again</button></p>}
    <h2>This installation</h2>
    <dl className="wb-inventory">
      <dt>Site</dt><dd>{site ? <>{site.name} <span>{site.id}, imported as {site.digest.slice(0, 12)}</span></> : 'None yet'}</dd>
      {collections.map(c => <Fragment key={c.id}><dt>{c.plural}</dt><dd>{c.entries ? `${c.entries} ${lower(c.entries === 1 ? c.label : c.plural)}` : 'None yet'}</dd></Fragment>)}
      <dt>Plugins</dt><dd>{plugins.length ? <ul>{plugins.map(p => <li key={p.id}>{p.name} {p.version}</li>)}</ul> : 'None installed'}</dd>
    </dl>
    {!site && <><h2>Bring in a site</h2><p>Sites are imported from a folder on the computer Wiblet runs on. There is an invented one to try. In a terminal in Wiblet’s folder, run:</p>
      <pre><code>{here.tool} import projects/gallery</code></pre><p>The site’s own code then runs in this admin, so only import a project you trust.</p></>}
    {site && <Publishing link={link} tool={here.tool} />}
    <SignIns link={link} tool={here.tool} people={!!site} />
  </div>;
}

/** Where the site goes out and who agrees to that. Turning it on stays with whoever runs the computer. */
function Publishing({ link, tool }: { link: Pick<Connection, 'request'>; tool: string }) {
  const access = useMemo(() => peopleAccess(link), [link]);
  const [places, setPlaces] = useState<PublishedAt[] | null | undefined>(undefined), [unread, setUnread] = useState(false), turn = useRef(0);
  const read = useCallback(async () => {
    const mine = ++turn.current, now = await access.settings().catch(() => undefined);
    if (mine !== turn.current) return;
    setUnread(now === undefined); if (now !== undefined) setPlaces(now);
  }, [access]);
  useEffect(() => { void read(); addEventListener('focus', read); return () => { turn.current++; removeEventListener('focus', read); }; }, [read]);
  return <><h2>Publishing</h2>
    {unread && <p role="alert">Can’t read where this site is published.{places ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void read()}>Try again</button></p>}
    {places === undefined ? !unread && <p>Reading…</p> : places === null ? <p role="alert">You can’t see these settings now.</p>
      : places.length ? places.map(p => <Approving key={p.id} {...{ p, access, read }} />)
        : <><p>Nothing can be published yet. Only whoever runs this computer can turn it on. In a terminal in Wiblet’s folder, run:</p><pre><code>{tool} publishing</code></pre></>}
  </>;
}

function Approving({ p, access, read }: { p: PublishedAt; access: PeopleAccess; read(): Promise<void> }) {
  const [wanted, setWanted] = useState<boolean | null>(null), [done, setDone] = useState(''), chosen = wanted ?? p.independent, differs = chosen !== p.independent, save = useRef<HTMLButtonElement>(null);
  const { busy, send, note } = useAsk({ access, read }, async () => { setDone(`Saved. From now on ${chosen ? 'someone who didn’t work on a change approves it' : 'the owner can approve alone'}.`); await read(); setWanted(null); });
  useEffect(() => { if (done && document.activeElement === document.body) save.current?.focus(); }, [done]); // “Try again” goes once it is saved.
  const others = new Intl.ListFormat('en-GB').format(p.others), way = (independent: boolean) => ({ type: 'radio' as const, name: `wb-approves-${p.id}`, checked: chosen === independent, onChange: () => { setDone(''); setWanted(independent); } });
  return <><p>What is approved goes to {p.label}, at <a href={p.url} target="_blank" rel="noreferrer">{p.url}</a>.</p>
    <div className="wb-people"><form className="wb-create" onSubmit={e => { e.preventDefault(); if (differs) void send({ do: 'approval', destination: p.id, version: p.version, independent: chosen }); }}>
      <fieldset><legend>Who may approve a change</legend>
        <label className="wb-tick"><input {...way(false)} /><span><strong>The owner alone</strong> An owner may approve what they worked on too.</span></label>
        <label className="wb-tick"><input {...way(true)} disabled={!p.others.length && !p.independent} /><span><strong>Someone who didn’t work on the change</strong> {p.others.length ? `Beside you, ${others} may approve now.` : 'Nobody else may approve yet. Under People, make someone a Reviewer or an Owner first.'}</span></label></fieldset>
      {p.independent && !p.others.length && !differs && <p role="alert">Nobody but you may approve now, so what you worked on can’t go out.</p>}
      {differs && <p>Approvals that haven’t been published yet end, so those copies need approval again. What visitors see now stays.</p>}
      {note}<p role="status">{done}</p>
      <div className="wb-choices"><button ref={save} className="wb-button" data-main aria-disabled={busy || !differs}>{busy ? 'Saving…' : 'Save who approves'}</button>{differs && <button type="button" className="wb-button" onClick={() => { setWanted(null); save.current?.focus(); }}>Cancel</button>}</div>
    </form></div></>;
}

const DID = { 'signed-in': 'signed in', 'signed-out': 'signed out', ended: 'had a session ended for them', removed: 'had a session removed from the database' };

function SignIns({ link, tool, people }: { link: Pick<Connection, 'signIns'>; tool: string; people: boolean }) {
  const [seen, setSeen] = useState<{ signIns: SignIn[]; more: boolean } | 'denied' | null>(null);
  const [unread, setUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0), paging = useRef(false);
  const read = async () => {
    if (paging.current) return; // It would throw away the older ones someone is waiting for.
    const mine = ++turn.current;
    const now = await link.signIns().catch(() => null);
    if (mine !== turn.current) return;
    setUnread(!now);
    if (now) setSeen(was => {
      if (now.status === 'denied') return 'denied';
      // Keep older ones already on screen, unless so much is new that some between would be missing.
      const last = now.signIns.at(-1)?.id, older = was && was !== 'denied' && last !== undefined && was.signIns.some(s => s.id >= last) ? was.signIns.filter(s => s.id < last) : [];
      return older.length ? { signIns: [...now.signIns, ...older], more: (was as { more: boolean }).more } : now;
    });
  };
  useEffect(() => {
    void read();
    addEventListener('focus', read);
    return () => { turn.current++; removeEventListener('focus', read); };
  }, []);
  const older = async () => {
    if (paging.current || !seen || seen === 'denied') return;
    const mine = ++turn.current; paging.current = true; setBusy(true);
    const next = await link.signIns(seen.signIns.at(-1)!.id).catch(() => null);
    paging.current = false; setBusy(false);
    if (mine !== turn.current) return;
    if (!next) return setUnread(true);
    setSeen(next.status === 'denied' ? 'denied' : { signIns: [...seen.signIns, ...next.signIns], more: next.more });
  };
  return <><h2 id="wb-sign-ins">Who signed in and out</h2>
    <p>A session also ends by itself 12 hours after signing in. That isn’t listed, and neither is a sign-in that was refused.</p>
    {unread && <p role="alert">Can’t read who signed in.{seen ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void read()}>Try again</button></p>}
    {seen === 'denied' ? <p role="alert">You can’t see who signed in now.</p> : !seen ? !unread && <p>Reading…</p>
      : seen.signIns.length ? <ol className="wb-log" aria-labelledby="wb-sign-ins">{seen.signIns.map(s => <li key={s.id}><time dateTime={s.at}>{when(s.at)}</time><div>{s.person.name || 'Someone no longer here'} {DID[s.what]}</div></li>)}</ol> : <p>Nothing yet.</p>}
    {seen && seen !== 'denied' && seen.more && <p><button type="button" className="wb-button" aria-disabled={busy} onClick={() => void older()}>{busy ? 'Reading…' : 'Show older'}</button></p>}
    <h2>Sign someone out everywhere</h2><p>{people && 'To take their access away as well, use People. This only ends their sessions. '}In a terminal in Wiblet’s folder, run this with their email address. An open Workbench stops at its next request, and changes it hasn’t saved are lost. They can sign in again.</p>
    <pre><code>{tool} end-sessions &lt;email&gt;</code></pre></>;
}
