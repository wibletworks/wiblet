import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import './people.css';
import type { Connection } from './connection.ts';
import { asTheyAre, JOBS, named, permits, sameJobs, settled, told } from './jobs.ts';
import { linkTo, peopleAccess, type Happened, type Invited, type Job, type Member, type People, type PeopleAccess, type PeopleChange, type PeopleSaid } from './people-access.ts';

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
/** A link that was just made. It is only in this screen’s memory. */
interface Fresh { code: string; endsAt: string; name: string; kind: 'invitation' | 'link' }

/** Who has access to the site, for an owner. The server decides who may change it. This only asks. `several` is what the site’s own entries are called. */
export function PeopleScreen({ link, several }: { link: Pick<Connection, 'request'>; several: string }) {
  const access = useMemo(() => peopleAccess(link), [link]);
  /** Null when they aren’t an owner now. */
  const [seen, setSeen] = useState<People | null | undefined>(undefined);
  const [unread, setUnread] = useState(false);
  const [done, setDone] = useState(''), [fresh, setFresh] = useState<Fresh | null>(null), [looks, setLooks] = useState(0);
  const turn = useRef(0), list = useRef<HTMLHeadingElement>(null), last = useRef<Member[]>([]);
  const read = useCallback(async () => {
    const mine = ++turn.current;
    const now = await access.read().catch(() => undefined);
    if (mine !== turn.current) return;
    setUnread(now === undefined);
    if (now !== undefined) {
      setSeen(now);
      // Someone can go while this is open: another owner did it, or the answer to our own request was lost. Their row goes too.
      const left = last.current.filter(m => !now?.people.some(x => x.id === m.id)); last.current = now?.people ?? [];
      if (now && left.length) setDone(left.map(m => `${m.name} has no access now.`).join(' '));
    }
    setLooks(n => n + 1);
  }, [access]);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') void read(); };
    look();
    const every = setInterval(look, 10_000);
    addEventListener('focus', look);
    return () => { turn.current++; clearInterval(every); removeEventListener('focus', look); };
  }, [read]);
  // The button that was used goes with its form or its row, and would take the keyboard with it.
  useEffect(() => { if (done && document.activeElement === document.body) list.current?.focus(); }, [done, seen]);
  const after = (said: string) => { setFresh(null); setDone(said); return read(); };
  const made = async (link: Fresh) => { setDone(''); setFresh(link); await read(); };

  return <div className="wb-list wb-structure wb-people"><h1>People</h1>
    <p>Everyone who can open this site’s admin, and what they may do. Visitors to the site aren’t here.</p>
    {unread && <p role="alert">Can’t read who has access.{seen ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void read()}>Try again</button></p>}
    <p role="status">{done}</p>
    {fresh && <LinkOnce key={fresh.code} fresh={fresh} onDone={() => { setFresh(null); list.current?.focus(); }} />}
    {seen === null ? <p role="alert">You don’t own this site now, so you can’t see who has access.</p> : seen === undefined ? !unread && <p>Reading…</p> : <>
      <section aria-labelledby="wb-people-now"><h2 id="wb-people-now" ref={list} tabIndex={-1}>Who has access</h2>
        <ul>{seen.people.map(m => <li key={m.id}><Row {...{ m, several, access, read, after, made }} others={seen.people.filter(x => x.id !== m.id)} /></li>)}</ul></section>
      {seen.invitations.length > 0 && <section aria-labelledby="wb-people-open"><h2 id="wb-people-open">Open invitations</h2>
        <ul>{seen.invitations.map(v => <li key={v.id}><Waiting {...{ v, access, read, after }} /></li>)}</ul></section>}
      <Invite {...{ several, access, read, made }} />
      <Record access={access} looks={looks} /></>}
  </div>;
}

type Asking = { access: PeopleAccess; read(): Promise<void> };
/** One change at a time. After no clear answer the same request can be sent again, and only that one. */
function useAsk({ access, read }: Asking, onSaved: (said: Extract<PeopleSaid, { status: 'saved' }>) => Promise<void>) {
  const [busy, setBusy] = useState(false), [issues, setIssues] = useState<{ [part: string]: string }>({}), [problem, setProblem] = useState('');
  const [open, setOpen] = useState<{ operationId: string; change: PeopleChange } | null>(null);
  const here = useRef(true), noteId = useId(), words = useRef<HTMLParagraphElement>(null);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const send = async (change: PeopleChange) => {
    if (busy) return;
    const asked = open && JSON.stringify(open.change) === JSON.stringify(change) ? open : { operationId: crypto.randomUUID(), change };
    setBusy(true); setIssues({}); setProblem('');
    const said = await access.change(asked.operationId, change);
    if (!here.current) return;
    setOpen(said.status === 'unknown' ? asked : null);
    if (said.status === 'saved') { setBusy(false); return onSaved(said); }
    await read();
    if (!here.current) return;
    setBusy(false);
    if (said.status === 'invalid') { setIssues(said.issues); if (!Object.keys(said.issues).length) setProblem('That wasn’t accepted. Check it and try again.'); }
    else if (said.status === 'stale') setProblem('This changed meanwhile, so nothing was done. Look at it again, then repeat what you wanted.');
    else if (said.status === 'repeated') setProblem('A link was made, but its answer was lost and it can’t be shown again. Make another. For an invitation, take that one back first, under Open invitations.');
    else if (said.status === 'denied') setProblem(said.why === 'self' ? 'You can’t change your own access. Another owner can.' : said.why === 'first' ? 'This is whoever claimed the installation. Their access can’t be changed here.' : 'You can’t change this now. Nothing was done.');
    else if (said.status === 'mismatch') setProblem('That wasn’t accepted. Try again.');
  };
  // “Try again” goes once there is an answer, and would take the keyboard with it.
  useEffect(() => { if (problem && document.activeElement === document.body) words.current?.focus(); }, [problem]);
  const note = <><p ref={words} tabIndex={-1} role="alert" id={noteId} className="wb-problem">{problem || Object.values(issues).join(' ')}</p>
    {open && <p role="alert">The server didn’t give a clear answer, so this may or may not have been done. Trying again can’t do it twice.{' '}
      <button type="button" className="wb-button" aria-disabled={busy} onClick={() => void send(open.change)}>{busy ? 'Trying again…' : 'Try again'}</button></p>}</>;
  const wrong = (part: string) => issues[part] ? { 'aria-invalid': true, 'aria-describedby': noteId } : {};
  return { busy, send, note, wrong };
}

function Row({ m, others, several, access, read, after, made }: Asking & { m: Member; others: Member[]; several: string; after(said: string): Promise<void>; made(link: Fresh): Promise<void> }) {
  const [open, setOpen] = useState<'change' | 'link' | 'remove' | ''>(''), last = useRef<{ [what: string]: HTMLButtonElement | null }>({}), was = useRef('');
  // Closing a form gives the keyboard back to the button that opened it.
  useEffect(() => { if (!open && was.current) last.current[was.current]?.focus(); was.current = open; }, [open]);
  /** Done, and something else has the keyboard now. */
  const gone = () => { was.current = ''; setOpen(''); };
  const shut = () => setOpen(''), fixed = m.you || m.first;
  const button = (what: 'change' | 'link' | 'remove', label: string) => <button ref={e => { last.current[what] = e; }} type="button" className="wb-button" onClick={() => setOpen(what)}>{label}</button>;
  return <>
    <div><strong>{m.name}{m.you && ' (you)'}</strong><span>{m.email}</span>
      <span>{m.jobs.length ? `${named(m.jobs)}${m.first ? '. Claimed this installation' : ''}` : asTheyAre(m, several)}</span>
      <span>{m.lastSignIn ? <>Last signed in <time dateTime={m.lastSignIn}>{when(m.lastSignIn)}</time></> : 'No sign-in on record'}{m.link && <>. A new way in is open until {when(m.link.endsAt)}</>}</span></div>
    {fixed ? !m.you && <span>Can’t be changed</span> : !open && <div className="wb-choices">{button('change', `Change what ${m.name} may do`)}{button('link', `New sign-in link for ${m.name}`)}{button('remove', `Take away ${m.name}’s access`)}</div>}
    {open === 'change' && <Change {...{ m, several, access, read }} onSaved={jobs => { gone(); return after(`${m.name} is now ${named(jobs)}.`); }} onCancel={shut} />}
    {open === 'link' && <NewLink {...{ m, access, read }} onMade={link => { gone(); return made(link); }} onCancel={shut} />}
    {open === 'remove' && <Remove {...{ m, others, access, read }} onSaved={() => after(`${m.name} has no access now.`)} onCancel={shut} />}
  </>;
}

/** Moves the keyboard to what has just opened. */
function useArrival<T extends HTMLElement>() { const to = useRef<T>(null); useEffect(() => { to.current?.focus(); }, []); return to; }

function Change({ m, several, onSaved, onCancel, ...asking }: Asking & { m: Member; several: string; onSaved(jobs: Job[]): Promise<void>; onCancel(): void }) {
  const [jobs, setJobs] = useState<Job[]>(m.jobs), first = useArrival<HTMLHeadingElement>(), same = sameJobs(jobs, m.jobs) || !jobs.length;
  const { busy, send, note, wrong } = useAsk(asking, async () => onSaved(settled(jobs)));
  return <form className="wb-create" onSubmit={e => { e.preventDefault(); if (!same) void send({ do: 'change', person: m.id, was: m.jobs, jobs: settled(jobs) }); }}>
    <h3 ref={first} tabIndex={-1}>Change what {m.name} may do</h3>
    <Jobs {...{ jobs, several }} onChange={setJobs} mark={wrong('jobs')} />
    <p>It holds from the moment you save it. A page they have open catches up within a few seconds.{m.acts.includes('approve') && !permitsApproval(jobs) && ' What they approved and isn’t published yet needs approval again.'}</p>
    {note}
    <div className="wb-choices"><button className="wb-button" data-main aria-disabled={busy || same}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="wb-button" onClick={onCancel}>Cancel</button></div>
  </form>;
}
const permitsApproval = (jobs: Job[]) => jobs.includes('reviewer') || jobs.includes('owner');

/** The jobs to choose from, and under them exactly what the ones that are ticked permit. */
function Jobs({ jobs, several, onChange, mark }: { jobs: Job[]; several: string; onChange(jobs: Job[]): void; mark: object }) {
  const { can, cannot } = permits(jobs, several), owner = jobs.includes('owner');
  return <><fieldset><legend>What they may do</legend>{JOBS.map(j => <label key={j.id} className="wb-tick"><input type="checkbox" checked={jobs.includes(j.id) || owner} disabled={owner && j.id !== 'owner'} {...mark}
      onChange={() => onChange(jobs.includes(j.id) ? jobs.filter(x => x !== j.id) : [...jobs, j.id])} /><span><strong>{j.label}</strong> {j.help}</span></label>)}</fieldset>
    <div className="wb-permits" aria-live="polite">{can.length ? <><p>They can:</p><ul>{can.map(c => <li key={c}>{c}</li>)}</ul><p>They can’t:</p><ul>{cannot.map(c => <li key={c}>{c}</li>)}</ul></> : <p>Tick one or more to see exactly what that permits.</p>}</div></>;
}

function NewLink({ m, onMade, onCancel, ...asking }: Asking & { m: Member; onMade(link: Fresh): Promise<void>; onCancel(): void }) {
  const first = useArrival<HTMLHeadingElement>(), { busy, send, note } = useAsk(asking, async ({ link }) => { if (link) await onMade({ ...link, name: m.name, kind: 'link' }); });
  return <div className="wb-create" role="group" aria-label={`New sign-in link for ${m.name}`}><h3 ref={first} tabIndex={-1}>New sign-in link for {m.name}</h3>
    <p>For someone who lost their password. They choose a new one with it, and are signed out everywhere else then. Until they use it nothing changes. Whoever has the link can sign in as {m.name}, so give it only to them.</p>
    {note}
    <div className="wb-choices"><button type="button" className="wb-button" data-main aria-disabled={busy} onClick={() => void send({ do: 'link', person: m.id })}>{busy ? 'Making it…' : 'Make the link'}</button><button type="button" className="wb-button" onClick={onCancel}>Cancel</button></div></div>;
}

function Remove({ m, others, onSaved, onCancel, ...asking }: Asking & { m: Member; others: Member[]; onSaved(): Promise<void>; onCancel(): void }) {
  const first = useArrival<HTMLHeadingElement>(), { busy, send, note } = useAsk(asking, onSaved);
  return <div className="wb-create" role="group" aria-label={`Take away ${m.name}’s access`}><h3 ref={first} tabIndex={-1}>Take away {m.name}’s access</h3>
    <ul><li>They are signed out everywhere at once and can’t sign in. What they typed and isn’t saved yet is lost.</li>
      {m.acts.includes('approve') && <li>What they approved and isn’t published yet needs approval again.{!others.some(o => !o.you && o.acts.includes('approve')) && ' Nobody but you may approve after this.'}</li>}
      {m.agents > 0 && <li>{m.agents === 1 ? 'The agent they let in ends' : `The ${m.agents} agents they let in end`}.</li>}
      {m.jobs.includes('owner') && <li>Invitations they made stop working.</li>}
      <li>Everything they wrote stays, with their name on it. You can invite them again.</li></ul>
    {note}
    <div className="wb-choices"><button type="button" className="wb-button" data-main aria-disabled={busy} onClick={() => void send({ do: 'remove', person: m.id })}>{busy ? 'Taking it away…' : `Take away ${m.name}’s access`}</button><button type="button" className="wb-button" onClick={onCancel}>Keep it</button></div></div>;
}

function Waiting({ v, after, ...asking }: Asking & { v: Invited; after(said: string): Promise<void> }) {
  const { busy, send, note } = useAsk(asking, () => after(`The invitation for ${v.name} doesn’t work any more.`));
  return <><div><strong>{v.name}</strong><span>{v.email}</span><span>{named(v.jobs)}. From {v.by}. Works until <time dateTime={v.endsAt}>{when(v.endsAt)}</time></span></div>
    <button type="button" className="wb-button" aria-disabled={busy} onClick={() => void send({ do: 'take-back', invitation: v.id })}>{busy ? 'Taking it back…' : `Take back the invitation for ${v.name}`}</button>{note}</>;
}

function Invite({ several, made, ...asking }: Asking & { several: string; made(link: Fresh): Promise<void> }) {
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [jobs, setJobs] = useState<Job[]>([]);
  const { busy, send, note, wrong } = useAsk(asking, async ({ link }) => { const called = name.trim(); setName(''); setEmail(''); setJobs([]); if (link) await made({ ...link, name: called, kind: 'invitation' }); });
  return <section aria-labelledby="wb-people-new"><form className="wb-create" onSubmit={e => { e.preventDefault(); void send({ do: 'invite', name: name.trim(), email: email.trim(), jobs: settled(jobs) }); }}>
    <h2 id="wb-people-new">Invite someone</h2>
    <p>Wiblet sends no mail. It makes a link, and you pass it on yourself.</p>
    <label>Their name<input value={name} onChange={e => setName(e.currentTarget.value)} autoComplete="off" maxLength={100} {...wrong('name')} /></label>
    <label>Their email address<input type="email" value={email} onChange={e => setEmail(e.currentTarget.value)} autoComplete="off" maxLength={200} aria-describedby="wb-people-mail" {...wrong('email')} /><small id="wb-people-mail">They sign in with it.</small></label>
    <Jobs {...{ jobs, several }} onChange={setJobs} mark={wrong('jobs')} />
    {note}
    <button className="wb-button" data-main aria-disabled={busy}>{busy ? 'Making the link…' : 'Make the invitation link'}</button>
  </form></section>;
}

/** Nothing here stores the link or puts its code in this page’s own address. */
function LinkOnce({ fresh: { code, endsAt, name, kind }, onDone }: { fresh: Fresh; onDone(): void }) {
  const heading = useArrival<HTMLHeadingElement>(), box = useRef<HTMLInputElement>(null), [said, setSaid] = useState(''), link = linkTo(location.origin, code);
  useEffect(() => { heading.current?.scrollIntoView({ block: 'start' }); }, []);
  const copy = async () => {
    setSaid('');
    try { await navigator.clipboard.writeText(link); setSaid('Link copied.'); } catch { box.current?.select(); setSaid('This browser didn’t let us copy. The link is selected, so copy it yourself.'); }
  };
  return <section className="wb-token" aria-labelledby="wb-people-link"><h2 id="wb-people-link" ref={heading} tabIndex={-1}>{kind === 'invitation' ? `The invitation for ${name}` : `The new sign-in link for ${name}`}</h2>
    <p><strong>It is shown once.</strong> Copy it before you leave this page, and give it to {name} yourself. It works once, until {when(endsAt)}. Whoever has it can use it.</p>
    <div className="wb-copy"><input ref={box} readOnly value={link} aria-label="Link" spellCheck={false} autoComplete="off" onFocus={e => e.target.select()} /><button type="button" className="wb-button" data-main onClick={() => void copy()}>Copy link</button></div>
    <p role="status">{said}</p>
    <p>Like the rest of Wiblet for now, it opens only on the computer that Wiblet runs on.</p>
    <button type="button" className="wb-button" onClick={onDone}>I’ve kept it, hide it now</button></section>;
}

function Record({ access, looks }: { access: PeopleAccess; looks: number }) {
  const [seen, setSeen] = useState<{ events: Happened[]; more: boolean } | null>(null), [unread, setUnread] = useState(false), [busy, setBusy] = useState(false);
  const turn = useRef(0), paging = useRef(false);
  const read = async () => {
    if (paging.current) return; // It would throw away the older ones someone is waiting for.
    const mine = ++turn.current, now = await access.events().catch(() => null);
    if (mine !== turn.current) return;
    setUnread(!now);
    if (now) setSeen(was => {
      const last = now.events.at(-1)?.id, older = was && last !== undefined && was.events.some(e => e.id >= last) ? was.events.filter(e => e.id < last) : [];
      return older.length ? { events: [...now.events, ...older], more: was!.more } : now;
    });
  };
  useEffect(() => { void read(); }, [looks]);
  useEffect(() => () => { turn.current++; }, []);
  const older = async () => {
    if (paging.current || !seen) return;
    const mine = ++turn.current; paging.current = true; setBusy(true);
    const next = await access.events(seen.events.at(-1)!.id).catch(() => null);
    paging.current = false; setBusy(false);
    if (mine !== turn.current) return;
    if (next) setSeen({ events: [...seen.events, ...next.events], more: next.more }); else setUnread(true);
  };
  return <section aria-labelledby="wb-people-did"><h2 id="wb-people-did">What was changed here</h2>
    <p>Who gave or ended access, and who came in with a link. It never holds a link or a password.</p>
    {unread && <p role="alert">Can’t read what was changed.{seen ? ' What you see may be out of date.' : ''} <button type="button" className="wb-button" onClick={() => void read()}>Try again</button></p>}
    {!seen ? !unread && <p>Reading…</p> : seen.events.length ? <ol className="wb-sign-ins" aria-labelledby="wb-people-did">{seen.events.map(e => <li key={e.id}><time dateTime={e.at}>{when(e.at)}</time><div>{told(e)}</div></li>)}</ol> : <p>Nothing yet.</p>}
    {seen?.more && <p><button type="button" className="wb-button" aria-disabled={busy} onClick={() => void older()}>{busy ? 'Reading…' : 'Show older'}</button></p>}
  </section>;
}
