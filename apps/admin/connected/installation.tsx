import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Card, Dialog, Notice, Notices, PageHead, Said, SettingRow, Waiting, Words } from '../src/index.ts';
import { turn, useAsk } from './asking.tsx';
import type { Connection, Installation, SignIn } from './connection.ts';
import { Failed } from './failed.tsx';
import { peopleAccess, type PeopleAccess, type PublishedAt } from './people-access.ts';
import { History } from './people.tsx';
import { source, SourceLink } from './source.tsx';

/** What this copy of Wiblet holds and how it is set, for an owner. `old` is when the last read had no answer. */
export function InstallationScreen({ here, old, link, onRead }: { here: Installation; old: boolean; link: Pick<Connection, 'signIns' | 'request'>; onRead(): void }) {
  const { site, collections = [], plugins = [] } = here, [known, setKnown] = useState(false), [done, setDone] = useState(''); // What follows waits until it is known how tall that is, and what grows comes last.
  useEffect(onRead, []); // What is shown may be from when they signed in.
  return <>
    <PageHead title="General" />
    <div className="wb-body"><div className="wb-column">
      <Card title="This installation">
        <SettingRow title="Site" detail={site ? `${site.id}, imported as ${site.digest.slice(0, 12)}` : 'Bring one in, as below.'}>{site ? site.name : 'None yet'}</SettingRow>
        {collections.map(c => <SettingRow key={c.id} title={c.plural}>{[c.entries || 'None yet', ...(c.away ? ['put away'] : [])].join(', ')}</SettingRow>)}
        <SettingRow title="Plugins">{plugins.length ? plugins.map(p => `${p.name} ${p.version}`).join(', ') : 'None installed'}</SettingRow>
        <SettingRow title="Source" detail={SOURCE[source.is]}><SourceLink /></SettingRow>
      </Card>
      {!site && <Card title="Bring in a site" detail="Sites are imported from a folder on the computer Wiblet runs on. There is an invented one to try."><Command words={`${here.tool} import projects/gallery`}>Only import a project you trust. Its code runs in a separate process on the server and in a worker inside a separate frame in your browser. Run this command in a terminal in Wiblet’s folder.</Command></Card>}
      {site && <Publishing link={link} tool={here.tool} onKnown={() => setKnown(true)} onSaid={setDone} />}
      {(!site || known) && <>
        <Card title="Sign someone out everywhere" detail={site ? 'This only ends their sessions, and they can sign in again. To take their access away as well, use People.' : 'This only ends their sessions, and they can sign in again.'}>
          <Command words={`${here.tool} end-sessions <email>`}>In a terminal in Wiblet’s folder, run this with their email address. An open Workbench stops at its next request, and changes it hasn’t saved are lost.</Command></Card>
        <SignIns link={link} /></>}
    </div></div>
    <Notices done={done} onClose={() => setDone('')}>{old && <Notice actions={<button type="button" className="wb-button" onClick={onRead}>Try again</button>}><strong>The server didn’t answer.</strong> What you see may be out of date.</Notice>}</Notices>
  </>;
}
const CHANGED = 'If you change Wiblet and let others use it, the licence asks you to offer them your version’s source. Whoever runs this computer sets its address as WIBLET_SOURCE.';
const SOURCE = {
  given: 'Whoever runs this computer set this address. Everyone who uses this Wiblet finds it under Sign out, and where they sign in.',
  version: `Wiblet’s own, at the version that runs here. ${CHANGED}`, unknown: `Wiblet’s own. It can’t tell which version runs here. ${CHANGED}`,
};
/** What only whoever runs this computer can do, and how. */
const Command = ({ words, children }: { words: string; children: React.ReactNode }) => <div className="wb-command"><p>{children}</p><pre><code>{words}</code></pre></div>;

/** Where the site goes out and who agrees to that. Turning it on stays with whoever runs the computer. */
function Publishing({ link, tool, onKnown, onSaid }: { link: Pick<Connection, 'request'>; tool: string; onKnown(): void; onSaid(said: string): void }) {
  const access = useMemo(() => peopleAccess(link), [link]);
  const [places, setPlaces] = useState<PublishedAt[] | null | undefined>(undefined), [unread, setUnread] = useState(false), turns = useRef(0);
  const read = useCallback(async () => {
    const mine = ++turns.current, now = await access.settings().catch(() => undefined);
    if (mine !== turns.current) return;
    setUnread(now === undefined); if (now !== undefined) setPlaces(now); onKnown();
  }, [access]);
  useEffect(() => { void read(); addEventListener('focus', read); return () => { turns.current++; removeEventListener('focus', read); }; }, [read]);
  return <Card title="Publishing">
    {places === undefined ? unread ? <Failed what="where this site is published" read={() => void read()} /> : <Waiting label="Reading where this site is published…" rows={2} />
      : places === null ? <p className="wb-failed">You can’t see these settings now.</p>
        : places.length ? places.map(p => <Approving key={p.id} {...{ p, access, read }} on={places.length > 1 ? ` on ${p.label}` : ''} onSaid={onSaid} />)
          : <Command words={`${tool} publishing`}>Nothing can be published yet. Only whoever runs this computer can turn it on. In a terminal in Wiblet’s folder, run:</Command>}
    {places && unread && <Failed what="where this site is published" read={() => void read()} />}
  </Card>;
}

const WAYS = { alone: 'The owner alone', other: 'Someone who didn’t work on the change' };
/** `on` names the stage, if there are several. */
function Approving({ p, on, access, read, onSaid }: { p: PublishedAt; on: string; access: PeopleAccess; read(): Promise<void>; onSaid(said: string): void }) {
  const [wanted, setWanted] = useState<boolean | null>(null);
  const others = new Intl.ListFormat('en-GB').format(p.others);
  return <>
    <SettingRow title={p.label} detail={p.private ? 'What is published there is only for people who take part. This lets you in.' : 'What is published there is for anyone at the address.'}><a href={p.private ? `/open/${p.id}` : p.url} target="_blank" rel="noreferrer">{p.url}</a></SettingRow>
    <SettingRow title={on ? `Who may approve${on}` : 'Who may approve a change'} caution={p.independent && !p.others.length && 'Nobody but you may approve now, so what you worked on can’t go out. Under People, make someone a Reviewer or an Owner.'}
      detail={p.others.length ? `Beside you, ${others} may approve now.` : 'Nobody else may approve yet. Under People, make someone a Reviewer or an Owner first.'}>{ids => <select {...ids} value={p.independent ? 'other' : 'alone'} onChange={e => { onSaid(''); setWanted(e.currentTarget.value === 'other'); }}>
        <option value="alone">{WAYS.alone}</option><option value="other" disabled={!p.others.length && !p.independent}>{WAYS.other}</option></select>}</SettingRow>
    {wanted !== null && wanted !== p.independent && <Change {...{ p, on, access, read, wanted }} onClose={() => setWanted(null)} onDone={() => { setWanted(null); onSaid(`Saved. From now on ${wanted ? 'someone who didn’t work on a change approves it' : 'the owner can approve alone'}${on}.`); }} />}
  </>;
}
function Change({ p, on, wanted, access, read, onClose, onDone }: { p: PublishedAt; on: string; wanted: boolean; access: PeopleAccess; read(): Promise<void>; onClose(): void; onDone(): void }) {
  const ask = useAsk({ access, read }, async () => { await read(); onDone(); }), { busy } = ask;
  return <Dialog title={`${wanted ? 'Let nobody approve their own work' : 'Let the owner approve alone'}${on}?`} busy={busy} onClose={onClose}
    detail={`${wanted ? 'From then on, someone who didn’t work on a change has to approve it, owners included. It guards against mistakes, because an owner can change it back.' : 'From then on, an owner may approve what they worked on too.'} Approvals that haven’t been published yet end, so those copies need approval again. What visitors see now stays.`}>
    <Said>{ask.problem}</Said>
    <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onClose(); }}>Cancel</button>
      <button type="button" className="wb-button" data-main="" aria-disabled={busy} onClick={() => void ask.send({ do: 'approval', destination: p.id, version: p.version, independent: wanted })}><Words of={['Change who approves', 'Saving…', 'Try again']} show={turn(ask)} /></button></div></Dialog>;
}

const DID = { 'signed-in': 'signed in', 'signed-out': 'signed out', ended: 'had a session ended for them', removed: 'had a session removed from the database' };

function SignIns({ link }: { link: Pick<Connection, 'signIns'> }) {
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
  const detail = 'A session also ends by itself 12 hours after signing in. That isn’t listed, and neither is a sign-in that was refused.';
  if (seen === 'denied') return <Card title="Who signed in and out"><p className="wb-failed">You can’t see who signed in now.</p></Card>;
  return <History title="Who signed in and out" detail={detail} what="who signed in" {...{ unread, busy }} read={() => void read()} older={() => void older()} more={seen?.more ?? false}
    lines={seen && seen.signIns.map(s => ({ id: s.id, at: s.at, says: `${s.person.name || 'Someone no longer here'} ${DID[s.what]}` }))} />;
}
