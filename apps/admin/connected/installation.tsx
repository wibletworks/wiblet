import { Fragment, useEffect, useRef, useState } from 'react';
import { Notice, Notices, PageHead, Waiting, Words } from '../src/index.ts';
import type { Connection, Installation, SignIn } from './connection.ts';
import { lower } from './words.ts';

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

/** What this copy of Wiblet holds, for its owner. `old` is when the last read had no answer. */
export function InstallationScreen({ here, old, link, onRead }: { here: Installation; old: boolean; link: Pick<Connection, 'signIns'>; onRead(): void }) {
  const { site, collections = [], plugins = [] } = here;
  useEffect(onRead, []); // What is shown may be from when they signed in.
  return <><PageHead title="This installation" /><div className="wb-body"><div className="wb-column">
    <dl className="wb-inventory">
      <dt>Site</dt><dd>{site ? <>{site.name} <span>{site.id}, imported as {site.digest.slice(0, 12)}</span></> : 'None yet'}</dd>
      {collections.map(c => <Fragment key={c.id}><dt>{c.plural}</dt><dd>{c.entries ? `${c.entries} ${lower(c.entries === 1 ? c.label : c.plural)}` : 'None yet'}</dd></Fragment>)}
      <dt>Plugins</dt><dd>{plugins.length ? <ul>{plugins.map(p => <li key={p.id}>{p.name} {p.version}</li>)}</ul> : 'None installed'}</dd>
    </dl>
    {!site && <><h2>Bring in a site</h2><p>Sites are imported from a folder on the computer Wiblet runs on. There is an invented one to try. In a terminal in Wiblet’s folder, run:</p>
      <pre><code>{here.tool} import projects/gallery</code></pre><p>The site’s own code then runs in this admin, so only import a project you trust.</p></>}
    <SignIns link={link} tool={here.tool} />
  </div></div>
    <Notices>{old && <Notice actions={<button type="button" className="wb-button" onClick={onRead}>Try again</button>}>The server didn’t answer, so this may be out of date.</Notice>}</Notices></>;
}

const DID = { 'signed-in': 'signed in', 'signed-out': 'signed out', ended: 'had a session ended by the operator', removed: 'had a session removed from the database' };

function SignIns({ link, tool }: { link: Pick<Connection, 'signIns'>; tool: string }) {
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
  const again = <button type="button" className="wb-button" onClick={() => void read()}>Try again</button>;
  return <><h2 id="wb-sign-ins">Who signed in and out</h2>
    <p>A session also ends by itself 12 hours after signing in. That isn’t listed, and neither is a sign-in that was refused.</p>
    {seen === 'denied' ? <p role="alert">You can’t see who signed in now.</p> : !seen ? unread ? <p role="alert">Can’t read who signed in. {again}</p> : <div className="wb-log"><Waiting label="Reading…" rows={3} /></div>
      : seen.signIns.length ? <ol className="wb-log" aria-labelledby="wb-sign-ins">{seen.signIns.map(s => <li key={s.id}><time dateTime={s.at}>{when(s.at)}</time><div>{s.person.name || 'Someone no longer here'} {DID[s.what]}</div></li>)}</ol> : <p>Nothing yet.</p>}
    <p className="wb-log-foot">{seen && seen !== 'denied' && seen.more && <button type="button" className="wb-button" aria-disabled={busy} onClick={() => void older()}><Words of={['Show older', 'Reading…']} show={busy ? 1 : 0} /></button>}
      {seen && seen !== 'denied' && unread && <span role="alert">Can’t read who signed in. What you see may be out of date. {again}</span>}</p>
    <h2>Sign someone out everywhere</h2><p>In a terminal in Wiblet’s folder, run this with their email address. An open Workbench stops at its next request, and changes it hasn’t saved are lost. They can sign in again.</p>
    <pre><code>{tool} end-sessions &lt;email&gt;</code></pre></>;
}
