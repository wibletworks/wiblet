import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Card, Caution, Dialog, Empty, Icon, More, Notice, Notices, PageHead, Row, Rows, Said, SettingRow, Waiting, Words } from '../src/index.ts';
import { turn, useAsk, type Asking } from './asking.tsx';
import type { Connection } from './connection.ts';
import { Failed } from './failed.tsx';
import { asTheyAre, JOBS, named, permits, sameJobs, settled, told } from './jobs.ts';
import { linkTo, peopleAccess, type Happened, type Invited, type Job, type Member, type People, type PeopleAccess } from './people-access.ts';
import { onDay, when } from './when.ts';

const PEOPLE = '#/people';
/** A link that was just made. It is only in this screen’s memory. */
interface Fresh { code: string; endsAt: string }

/** Who has access to the site, for an owner, or the one person that the address names. The server decides who may change it. This only asks. `several` is what the site’s own entries are called. */
export function PeopleScreen({ link, at, several }: { link: Pick<Connection, 'request'>; at: string; several: string }) {
  const access = useMemo(() => peopleAccess(link), [link]);
  /** Null when they aren’t an owner now. */
  const [seen, setSeen] = useState<People | null | undefined>(undefined), [unread, setUnread] = useState(false), [done, setDone] = useState(''), [looks, setLooks] = useState(0);
  const [asking, setAsking] = useState<{ what: 'invite' } | { what: 'take-back'; v: Invited } | null>(null);
  const turns = useRef(0), last = useRef<Member[]>([]), id = at.slice(PEOPLE.length + 1), one = seen?.people.find(m => m.id === id);
  const read = useCallback(async () => {
    const mine = ++turns.current, now = await access.read().catch(() => undefined);
    if (mine !== turns.current) return;
    setUnread(now === undefined);
    if (now !== undefined) {
      setSeen(now);
      // Someone can go while this is open: another owner did it, or the answer to our own request was lost.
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
    return () => { turns.current++; clearInterval(every); removeEventListener('focus', look); };
  }, [read]);
  useEffect(() => { document.getElementById('wb-main')?.focus(); }, [id]);
  // Whoever is being looked at has no access any more, or never had. Their page goes with it, and the list says so.
  useEffect(() => { if (id && seen && !one) { setDone(was => was || 'There is nobody with access at that address.'); location.hash = PEOPLE; } }, [id, seen, one]);
  const shut = () => setAsking(null), again = <button type="button" className="wb-button" onClick={() => void read()}>Try again</button>;
  const late = <Notices done={done} onClose={() => setDone('')}>{unread && seen && <Notice actions={again}><strong>Can’t read who has access.</strong> What you see may be out of date.</Notice>}</Notices>;
  if (id && one) return <><Person key={id} {...{ m: one, several, access, read }} others={seen!.people.filter(x => x.id !== id)} onGone={() => { setDone(`${one.name} has no access now.`); location.hash = PEOPLE; void read(); }} />{late}</>;
  return <>
    <PageHead title="People" actions={seen !== null && <button type="button" className="wb-button" data-main="" aria-disabled={!seen} onClick={() => { if (seen) { setDone(''); setAsking({ what: 'invite' }); } }}><Icon name="add" />Invite someone</button>} />
    <div className="wb-body"><div className="wb-column wb-people">
      {seen === null ? <Empty title="You don’t own this site now">So you can’t see who has access. Another owner can change that.</Empty>
        : seen === undefined && unread ? <Empty title="Can’t read who has access" action={again}>The server didn’t answer. Nothing was changed.</Empty> : <>
        <p>Everyone who can open this site’s admin, and what they may do. Visitors to the site aren’t here.</p>
        {!seen ? <div className="wb-group"><h2>Who has access</h2><Waiting label="Reading who has access…" /></div> : <>
          <Rows label="Who has access" count={seen.people.length}>{seen.people.map(m => <Row key={m.id} title={m.you ? `${m.name} (you)` : m.name} detail={m.email} href={`${PEOPLE}/${m.id}`} icon="person"
            status={<span className="wb-word">{m.jobs.length ? named(m.jobs) : 'Other access'}</span>} />)}</Rows>
          {seen.people.length === 1 && !seen.invitations.length && <p className="wb-after">Only you so far. Invite someone to work on the site with you.</p>}
          {seen.invitations.length > 0 && <Rows label="Open invitations" count={seen.invitations.length}>{seen.invitations.map(v => <Row key={v.id} title={v.name} detail={v.email} icon="person" status={<span className="wb-word">{named(v.jobs)}</span>} end={`Until ${onDay(v.endsAt)}`}
            actions={<More label={`the invitation for ${v.name}`} about={`Made by ${v.by}. It works once, until ${when(v.endsAt)}.`} items={[{ label: 'Take it back', stop: true, onSelect: () => { setDone(''); setAsking({ what: 'take-back', v }); } }]} />} />)}</Rows>}
          <Record access={access} looks={looks} /></>}</>}
    </div></div>
    {late}
    {asking?.what === 'invite' && <Invite {...{ several, access, read }} onClose={shut} />}
    {asking?.what === 'take-back' && <TakeBack id={asking.v.id} title={`Take back the invitation for ${asking.v.name}?`} detail="The link stops working. You can invite them again." {...{ access, read }} onClose={shut} onDone={async () => { shut(); setDone(`The invitation for ${asking.v.name} doesn’t work any more.`); await read(); }} />}
  </>;
}

/** One person: what they may do, a new way in, and at the end the way to take it all away. */
function Person({ m, others, several, access, read, onGone }: Asking & { m: Member; others: Member[]; several: string; onGone(): void }) {
  const [jobs, setJobs] = useState<Job[] | null>(null), [saved, setSaved] = useState(false), [asking, setAsking] = useState<'link' | 'unlink' | 'remove' | ''>('');
  const now = jobs ?? m.jobs, differs = !sameJobs(now, m.jobs), fixed = m.you || m.first, last = m.acts.includes('approve') && !others.some(o => !o.you && o.acts.includes('approve'));
  const ask = useAsk({ access, read }, async () => { await read(); setJobs(null); setSaved(true); }), { busy } = ask;
  // Its answer was lost, and what was read since shows that it was done.
  const did = !busy && ask.asked?.do === 'change' && sameJobs(ask.asked.jobs, m.jobs);
  useLayoutEffect(() => { if (did) { if (sameJobs(now, m.jobs)) { setJobs(null); setSaved(true); } ask.settled(); } }, [did]); // They may have ticked something else since.
  useEffect(() => setAsking(a => a === 'unlink' ? '' : a), [m.link?.id]); // That link is no longer the one that is open.
  const loses = differs && m.acts.includes('approve') && !now.includes('reviewer') && !now.includes('owner');
  return <>
    <PageHead title={m.name} crumb={{ label: 'People', href: PEOPLE }} state={fixed ? undefined : busy ? 'Saving' : differs || ask.problem ? 'Not saved' : saved ? 'Saved' : ''}
      actions={!fixed && <button type="button" className="wb-button" data-main="" aria-disabled={busy || !differs || !now.length} onClick={() => { if (!busy && differs && now.length) { setSaved(false); void ask.send({ do: 'change', person: m.id, was: m.jobs, jobs: settled(now) }); } }}><Words of={['Save', 'Saving…', 'Try again']} show={differs ? turn(ask) : 0} /></button>} />
    <div className="wb-body"><div className="wb-column wb-people">
      <Card title="What they may do" detail={fixed ? m.you ? 'You can’t change your own access. Another owner can.' : `${m.name} claimed this installation, so this can’t be changed.` : m.jobs.length ? 'It holds from the moment you save it. A page they have open catches up within a few seconds.' : asTheyAre(m, several)}>
        {JOBS.map(j => <SettingRow key={j.id} title={j.label} detail={j.help}>{ids => <input type="checkbox" {...ids} checked={now.includes(j.id) || now.includes('owner')} disabled={fixed || busy || now.includes('owner') && j.id !== 'owner'}
          onChange={() => { ask.clear(); setSaved(false); setJobs(now.includes(j.id) ? now.filter(x => x !== j.id) : [...now, j.id]); }} />}</SettingRow>)}
        <Permits {...{ jobs: now, several }} />
      </Card>
      <Said>{ask.problem ? Object.values(ask.issues)[0] ?? ask.problem : loses ? 'What they approved and isn’t published yet will need approval again.' : ''}</Said>
      <Card title="Signing in">
        <SettingRow title="Email address" detail="They sign in with it.">{m.email}</SettingRow>
        <SettingRow title="Last signed in">{m.lastSignIn ? <time dateTime={m.lastSignIn}>{when(m.lastSignIn)}</time> : 'No sign-in on record'}</SettingRow>
        {!fixed && <SettingRow title="A new way in" detail={m.link ? `For someone who lost their password. One is open until ${when(m.link.endsAt)}.` : 'For someone who lost their password.'}><span className="wb-acts">{m.link && <button type="button" className="wb-button" onClick={() => setAsking('unlink')}>Take it back</button>}<button type="button" className="wb-button" onClick={() => setAsking('link')}>Make a sign-in link</button></span></SettingRow>}
      </Card>
      {!fixed && <Card title="Take away their access"><SettingRow title={`${m.name} can’t open this site any more`} detail="Everything they wrote stays, with their name on it.">
        <button type="button" className="wb-button" data-stop="" onClick={() => setAsking('remove')}>Take it away</button></SettingRow></Card>}
    </div></div>
    {asking === 'link' && <NewLink {...{ m, access, read }} onClose={() => setAsking('')} />}
    {asking === 'unlink' && m.link && <TakeBack id={m.link.id} title={`Take back the sign-in link for ${m.name}?`} detail="The link stops working. You can make another." {...{ access, read }} onClose={() => setAsking('')} onDone={async () => { await read(); setAsking(''); }} />}
    {asking === 'remove' && <Remove {...{ m, last, access, read, onGone }} onClose={() => setAsking('')} />}
  </>;
}

const EVERY: Job[][] = [[], ['editor'], ['reviewer'], ['editor', 'reviewer'], ['owner']];
/** Exactly what these jobs permit. All the answers there are lie on one another, so choosing a job moves nothing. */
const Permits = ({ jobs, several }: { jobs: Job[]; several: string }) => <div className="wb-permits" aria-live="polite">{EVERY.map(held => {
  const { can, cannot } = permits(held, several);
  return <div key={held.join()} data-off={sameJobs(held, jobs) ? undefined : ''}>{can.length ? <><p>They can:</p><ul>{can.map(c => <li key={c}>{c}</li>)}</ul><p>They can’t:</p><ul>{cannot.map(c => <li key={c}>{c}</li>)}</ul></> : <p>Tick one or more to see exactly what that permits.</p>}</div>;
})}</div>;

const Buttons = ({ onClose, keep = 'Cancel', busy, children }: { onClose(): void; keep?: string; busy: boolean; children: React.ReactNode }) =>
  <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onClose(); }}>{keep}</button>{children}</div>;

function Invite({ several, onClose, ...asking }: Asking & { several: string; onClose(): void }) {
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [jobs, setJobs] = useState<Job[]>([]), [fresh, setFresh] = useState<Fresh | null>(null), id = useId(), form = useRef<HTMLFormElement>(null);
  const ask = useAsk(asking, async ({ link }) => { if (link) setFresh(link); else onClose(); await asking.read(); }), { busy, issues } = ask;
  useEffect(() => { if (Object.keys(issues).length) form.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus(); }, [issues]);
  if (fresh) return <LinkOnce title={`The invitation for ${name.trim()}`} who={name.trim()} {...{ fresh, onClose }} />;
  const wrong = (part: string, more = '') => ({ 'aria-invalid': issues[part] ? true as const : undefined, 'aria-describedby': [issues[part] && `${id}-${part}-wrong`, more].filter(Boolean).join(' ') || undefined });
  const label = (part: string, words: string) => <span><label htmlFor={`${id}-${part}`}>{words}</label> <Caution id={`${id}-${part}-wrong`} about={words} tone="stop">{issues[part]}</Caution></span>;
  return <Dialog title="Invite someone" detail="Wiblet sends no mail. It makes a link, and you pass it on yourself." busy={busy} onClose={onClose}>
    <form ref={form} className="wb-create" noValidate onSubmit={e => { e.preventDefault(); void ask.send({ do: 'invite', name: name.trim(), email: email.trim(), jobs: settled(jobs) }); }}>
      <div className="wb-asked">{label('name', 'Their name')}<input id={`${id}-name`} autoFocus value={name} onChange={e => setName(e.currentTarget.value)} autoComplete="off" maxLength={100} {...wrong('name')} /></div>
      <div className="wb-asked">{label('email', 'Their email address')}<input id={`${id}-email`} type="email" value={email} onChange={e => setEmail(e.currentTarget.value)} autoComplete="off" maxLength={200} {...wrong('email', `${id}-mail`)} /><small id={`${id}-mail`}>They sign in with it.</small></div>
      <fieldset className="wb-jobs"><legend>What they may do <Caution id={`${id}-jobs-wrong`} about="What they may do" tone="stop">{issues.jobs}</Caution></legend>
        {JOBS.map(j => <label key={j.id} className="wb-tick"><input type="checkbox" checked={jobs.includes(j.id) || jobs.includes('owner')} disabled={jobs.includes('owner') && j.id !== 'owner'} {...(jobs.length ? {} : wrong('jobs'))}
          onChange={() => setJobs(was => was.includes(j.id) ? was.filter(x => x !== j.id) : [...was, j.id])} /><span><b>{j.label}</b> {j.help}</span></label>)}</fieldset>
      <Permits {...{ jobs, several }} />
      <div className="wb-stay"><Said>{ask.problem}</Said>
        <Buttons {...{ onClose, busy }}><button className="wb-button" data-main="" aria-disabled={busy}><Words of={['Make the invitation link', 'Making the link…', 'Try again']} show={turn(ask)} /></button></Buttons></div>
    </form></Dialog>;
}

/** Stops a link that is still open, an invitation or a new way in. */
function TakeBack({ id, title, detail, onClose, onDone, ...asking }: Asking & { id: string; title: string; detail: string; onClose(): void; onDone(): Promise<void> }) {
  const ask = useAsk(asking, onDone);
  return <Dialog title={title} detail={detail} busy={ask.busy} onClose={onClose}>
    <Said>{ask.problem}</Said><Buttons onClose={onClose} busy={ask.busy} keep="Keep it"><button type="button" className="wb-button" data-main="" aria-disabled={ask.busy} onClick={() => void ask.send({ do: 'take-back', invitation: id })}><Words of={['Take it back', 'Taking it back…', 'Try again']} show={turn(ask)} /></button></Buttons></Dialog>;
}

function NewLink({ m, onClose, ...asking }: Asking & { m: Member; onClose(): void }) {
  const [fresh, setFresh] = useState<Fresh | null>(null), ask = useAsk(asking, async ({ link }) => { if (link) setFresh(link); else onClose(); await asking.read(); });
  if (fresh) return <LinkOnce title={`The new sign-in link for ${m.name}`} who={m.name} {...{ fresh, onClose }} />;
  return <Dialog title={`A new sign-in link for ${m.name}`} detail={`They choose a new password with it, and are signed out everywhere else then. Until they use it nothing changes. Whoever has the link can sign in as ${m.name}, so give it only to them.`} busy={ask.busy} onClose={onClose}>
    <Said>{ask.problem}</Said><Buttons onClose={onClose} busy={ask.busy}><button type="button" className="wb-button" data-main="" aria-disabled={ask.busy} onClick={() => void ask.send({ do: 'link', person: m.id })}><Words of={['Make the link', 'Making it…', 'Try again']} show={turn(ask)} /></button></Buttons></Dialog>;
}

function Remove({ m, last, onClose, onGone, ...asking }: Asking & { m: Member; last: boolean; onClose(): void; onGone(): void }) {
  const ask = useAsk(asking, () => onGone());
  return <Dialog title={`Take away ${m.name}’s access?`} busy={ask.busy} onClose={onClose}>
    <ul className="wb-means"><li>They are signed out everywhere at once and can’t sign in. What they typed and isn’t saved yet is lost.</li>
      {m.acts.includes('approve') && <li>What they approved and isn’t published yet needs approval again.{last && ' Nobody but you may approve after this.'}</li>}
      {m.agents > 0 && <li>{m.agents === 1 ? 'The agent they let in ends' : `The ${m.agents} agents they let in end`}.</li>}
      {m.jobs.includes('owner') && <li>Invitations they made stop working.</li>}
      <li>Everything they wrote stays, with their name on it. You can invite them again.</li></ul>
    <Said>{ask.problem}</Said>
    <Buttons onClose={onClose} busy={ask.busy} keep="Keep it"><button type="button" className="wb-button" data-main="" aria-disabled={ask.busy} onClick={() => void ask.send({ do: 'remove', person: m.id })}><Words of={[`Take away ${m.name}’s access`, 'Taking it away…', 'Try again']} show={turn(ask)} /></button></Buttons></Dialog>;
}

/** Nothing here stores the link or puts its code in this page’s own address. */
function LinkOnce({ title, who, fresh: { code, endsAt }, onClose }: { title: string; who: string; fresh: Fresh; onClose(): void }) {
  const box = useRef<HTMLInputElement>(null), button = useRef<HTMLButtonElement>(null), [said, setSaid] = useState(''), link = linkTo(location.origin, code);
  useEffect(() => { button.current?.focus(); }, []);
  const copy = async () => {
    setSaid('');
    try { await navigator.clipboard.writeText(link); setSaid('Link copied.'); } catch { box.current?.select(); setSaid('This browser didn’t let us copy. The link is selected, so copy it yourself.'); }
  };
  return <Dialog title={title} detail={<><strong>It is shown once.</strong> Copy it before you close this, and give it to {who} yourself. It works once, until {when(endsAt)}. Whoever has it can use it. Like the rest of Wiblet for now, it opens only on the computer that Wiblet runs on.</>} onClose={onClose}>
    <div className="wb-once"><input ref={box} readOnly value={link} aria-label="Link" spellCheck={false} autoComplete="off" onFocus={e => e.target.select()} /><button ref={button} type="button" className="wb-button" data-main="" onClick={() => void copy()}>Copy link</button></div>
    <p role="status" className="wb-said">{said}</p>
    <Buttons onClose={onClose} busy={false} keep="I’ve kept it, close this">{null}</Buttons></Dialog>;
}

function Record({ access, looks }: { access: PeopleAccess; looks: number }) {
  const [seen, setSeen] = useState<{ events: Happened[]; more: boolean } | null>(null), [unread, setUnread] = useState(false), [busy, setBusy] = useState(false);
  const turns = useRef(0), paging = useRef(false);
  const read = async () => {
    if (paging.current) return; // It would throw away the older ones someone is waiting for.
    const mine = ++turns.current, now = await access.events().catch(() => null);
    if (mine !== turns.current) return;
    setUnread(!now);
    if (now) setSeen(was => {
      const last = now.events.at(-1)?.id, older = was && last !== undefined && was.events.some(e => e.id >= last) ? was.events.filter(e => e.id < last) : [];
      return older.length ? { events: [...now.events, ...older], more: was!.more } : now;
    });
  };
  useEffect(() => { void read(); }, [looks]);
  useEffect(() => () => { turns.current++; }, []);
  const older = async () => {
    if (paging.current || !seen) return;
    const mine = ++turns.current; paging.current = true; setBusy(true);
    const next = await access.events(seen.events.at(-1)!.id).catch(() => null);
    paging.current = false; setBusy(false);
    if (mine !== turns.current) return;
    if (next) setSeen({ events: [...seen.events, ...next.events], more: next.more }); else setUnread(true);
  };
  return <History title="What was changed here" detail="Who gave or ended access, and who came in with a link. It never holds a link or a password." what="what was changed" {...{ unread, busy }} read={() => void read()} older={() => void older()}
    lines={seen && seen.events.map(e => ({ id: e.id, at: e.at, says: told(e) }))} more={seen?.more ?? false} />;
}

/** A record that only grows, newest first. */
export function History({ title, detail, what, lines, more, unread, busy, read, older }: { title: string; detail: string; what: string; lines: { id: number; at: string; says: string }[] | null; more: boolean; unread: boolean; busy: boolean; read(): void; older(): void }) {
  const id = useId();
  return <section className="wb-set" aria-labelledby={id}><h2 id={id}>{title}</h2><p>{detail}</p>
    {!lines ? unread ? <Failed what={what} read={read} /> : <Waiting label={`Reading ${what}…`} />
      : lines.length ? <ol className="wb-log" aria-labelledby={id}>{lines.map(l => <li key={l.id}><time dateTime={l.at}>{when(l.at)}</time><div>{l.says}</div></li>)}</ol> : <p>Nothing yet.</p>}
    {lines && <div className="wb-log-foot">{more && <button type="button" className="wb-button" aria-disabled={busy} onClick={older}><Words of={['Show older', 'Reading…']} show={busy ? 1 : 0} /></button>}{unread && <Failed what={what} read={read} />}</div>}
  </section>;
}
