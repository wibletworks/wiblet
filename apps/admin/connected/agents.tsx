import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import './agents.css';
import { TestOwnerEnrolment } from './test-owner-enrolment.tsx';
import './pages.css';
import { Dialog, Empty, Icon, More, Notice, Notices, PageHead, room, Said, Waiting, Words, type RecordSchema } from '../src/index.ts';
import { agentAccess, isMore, OWNER, type Act, type Agent, type AgentAccess, type Issued, type Offers, type Reach } from './agent-access.ts';
import type { Collection, Connection, Entry, Person } from './connection.ts';
import { when } from './when.ts';
import { a, lower } from './words.ts';

export interface AgentsProps {
  person: Person;
  /** For what is on the site, to choose from. It also ends the session: a refused request here makes it ask who is signed in. */
  link: Pick<Connection, 'entries' | 'structure'>;
  /** The entries of the site’s own collection that this person may open. */
  entries: Entry[];
  /** Also what that collection calls one of them. */
  schema: RecordSchema;
  /** Where an entry is edited. */
  editAt(collection: Collection | undefined, id: string): string;
  /** Wiblet runs in Docker, so the program an agent uses is started there. */
  contained?: boolean;
}

const TERMS = [[1, '1 hour'], [8, '8 hours'], [24, '24 hours'], [168, '7 days'], [720, '30 days']] as const;
const listed = (words: string[]) => new Intl.ListFormat('en-GB').format(words);
/** Several names, or the first of very many. */
const few = (names: string[], most = 4) => listed(names.length > most + 1 ? [...names.slice(0, most), `${names.length - most} more`] : names);
const REASONS: { [reason: string]: string } = {
  denied: 'wasn’t allowed to do that', stale: 'sent a change to an older draft, so it wasn’t saved', invalid: 'sent something that can’t be saved',
  mismatch: 'used an operation ID again for something else, so it wasn’t saved', missing: 'named a draft that can’t exist', limit: 'had added as many entries as an agent may in a day',
};
const FAR = { whole: false, collections: [], entries: [], saves: false, adds: false, private: false };
const isPrivate = (c: Collection) => c.seenBy === 'owners';
/** What an agent may do, as the rest of “It can …”. */
const doing = (r: Pick<Reach, 'saves' | 'adds'>) => r.adds ? 'read, change drafts and add new ones' : r.saves ? 'read and change drafts' : 'only read';

/** Who may let agents in, end them and read what was done is the server’s decision. This only asks. */
export function Agents({ person, link, entries, schema, editAt, contained = false }: AgentsProps) {
  // Asking for the list finds out who is signed in now, and ends the connection if it is nobody or someone else.
  const access = useMemo(() => agentAccess({ person, lost: () => { link.entries().catch(() => {}); } }), [person, link]);
  const [seen, setSeen] = useState<{ owner: boolean; agents: Agent[]; offers: Offers } | null>(null);
  /** The site’s collections, for their names. Null when they can’t be read. */
  const [kinds, setKinds] = useState<Collection[] | null>(), [away, setAway] = useState<Collection[]>([]); // Those put away are only named: nobody can be let in to one.
  const [unread, setUnread] = useState(false);
  const [token, setToken] = useState<Token | null>(null);
  const [looks, setLooks] = useState(0);
  const [asking, setAsking] = useState(false), [sure, setSure] = useState<Agent | null>(null), [longer, setLonger] = useState<Agent | null>(null), [joining, setJoining] = useState<Agent | null>(null), [replacing, setReplacing] = useState<Agent | null>(null);
  /** Those whose place a new one took, by ID, and what became of each. Apart from `said`, so that nothing else that is done here hides an old token that still works. */
  const [left, setLeft] = useState<{ [id: string]: { agent: Agent; how: Old } }>({});
  const [ending, setEnding] = useState(''), [said, setSaid] = useState<{ agent: Agent; how: 'ended' | 'denied' | 'unknown' } | null>(null), [done, setDone] = useState('');
  const turn = useRef(0), going = useRef('');
  const newest = useRef<Look | null>(null), looking = useRef(false);
  /** The list as the newest look has it. One that a later look overtook gives the later answer, so nobody acts on what the screen knows to be over. */
  const read = useCallback((): Look => {
    const mine = ++turn.current; looking.current = true;
    const look: Look = access.list().then(now => { if (mine === turn.current) { looking.current = false; setSeen(now); setUnread(false); } return now; }, () => { if (mine === turn.current) { looking.current = false; setUnread(true); } return null; })
      .then(now => mine === turn.current ? now : newest.current === look ? null : newest.current);
    return newest.current = look;
  }, [access]);
  const readKinds = useCallback(() => link.structure().then(s => { setAway(s?.away ?? []); setKinds(s?.collections ?? []); }, () => setKinds(was => was ?? null)), [link]);
  useEffect(() => { document.getElementById('wb-main')?.focus(); void readKinds(); }, [readKinds]);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') { void read(); setLooks(n => n + 1); } };
    look();
    // Not while one is still on its way: where each takes longer than this, none would ever be the newest, and whoever waits for one would wait for good.
    const every = setInterval(() => { if (!looking.current) look(); }, 10_000);
    addEventListener('focus', look);
    return () => { turn.current++; clearInterval(every); removeEventListener('focus', look); };
  }, [read]);
  const again = async () => { setLooks(n => n + 1); return read(); };
  const end = async (agent: Agent) => {
    if (ending) return;
    setEnding(agent.id); setSaid(null); setDone(''); going.current = agent.id;
    const how = await access.end(agent.id);
    await again();
    setEnding(''); setSaid({ agent, how });
    if (how === 'denied') going.current = '';
  };
  /** Ends the one whose place a new one took. It waits for no other that is being ended, because the new one is there already. */
  const retire = async (agent: Agent) => {
    const now = (how: Old) => setLeft(all => ({ ...all, [agent.id]: { agent, how } }));
    now('going'); setDone(''); going.current = agent.id;
    const how = await access.end(agent.id);
    now(how); if (how === 'ended') setDone(`The old token of ${agent.client} has ended.`); else if (how === 'denied') going.current = '';
    await again();
  };
  // The button it was opened from goes with the old agent, and the keyboard would go with it.
  const showing = useRef(false);
  useEffect(() => { if (showing.current && !token && document.activeElement === document.body) document.getElementById('wb-agents-now')?.focus(); showing.current = !!token; }, [token]);
  // Its button takes the keyboard with it when it goes, which is with whichever look at the list first lacks it.
  useEffect(() => {
    if (!going.current || !seen || seen.agents.some(a => !a.ended && a.id === going.current)) return;
    going.current = '';
    if (document.activeElement === document.body) document.getElementById('wb-agents-now')?.focus();
  });
  // A later look at the list can settle what the answer didn’t.
  const how = said?.how === 'unknown' && seen?.agents.some(a => a.ended && a.id === said.agent.id) ? 'ended' : said?.how;
  /** The list can settle it here too. */
  const became = (id: string) => left[id] && (seen?.agents.some(a => a.ended && a.id === id) ? 'ended' : left[id].how);
  const one = lower(schema.label);
  const titled = (id: string) => { const e = entries.find(e => e.id === id); return e ? e.title || `Untitled ${one}` : `${a(schema.label)} you can’t open`; };
  const words = (fields: string[]) => listed(schema.fields.filter(f => fields.includes(f.id)).map(f => f.label)) || 'Something you can’t see now';
  const unknown = (r: Agent['reach']) => r?.collections.filter(id => ![...kinds ?? [], ...away].some(c => c.id === id)) ?? [];
  // One was let in to a collection that was made since these were read.
  /** Nobody is let in to one that nobody hears of, but a key from before it was one still has its name. */
  const offered = useMemo(() => kinds?.filter(c => !c.unused) ?? kinds, [kinds]);
  const news = kinds ? [...new Set(seen?.agents.flatMap(a => unknown(a.reach)))].join() : '';
  useEffect(() => { if (news) void readKinds(); }, [news, readKinds]);
  useEffect(() => { if (kinds === null) void readKinds(); }, [looks]);
  /** Where one with a reach may go. A part whose name couldn’t be read is counted, so that it never looks like less. */
  const where = (r: NonNullable<Agent['reach']>) => {
    const more = unknown(r).length;
    return r.whole ? 'The whole site' : few([...(more ? [`${more} part${more === 1 ? '' : 's'} whose name can’t be read now`] : []), ...r.collections.map(id => kinds?.find(c => c.id === id)).filter(c => c !== undefined).map(c => c.unused ? `${c.plural} (not on the site now)` : c.plural), ...away.filter(c => r.collections.includes(c.id)).map(c => `${c.plural} (put away)`), ...r.entries.map(e => `“${e.title || 'Untitled'}”`)], 12) || 'Nothing you can see';
  };
  const about = (a: Agent) => a.preset === 'test-owner' ? { where: 'Test only', can: 'Owner access through the registered Test client. No Production access.' } : a.preset === OWNER ? { where: 'The whole site', can: 'Full Owner. Can do everything an owner can, publishing too' }
    // Never less than there is: a kind that this page is too old to know may be more than its reach says.
    : a.preset !== undefined ? { where: 'Maybe the whole site', can: 'Has a kind of access that this page doesn’t know. Load the page again to see it' }
    : a.reach ? { where: where(a.reach), can: `Can ${doing(a.reach)}${a.reach.private ? ', also in what only owners see' : ''}${isMore(a.reach) ? '. This page doesn’t know all that was chosen for it' : ''}` }
    : { where: a.lent.length ? a.lent.map(l => `${words(l.fields)} in ${titled(l.draftId)}`).join('; ') : 'Nothing you can see', can: `Can change ${a.lent.length ? 'only that' : 'single fields'}${a.choices.length ? `. May choose ${listed(a.choices)}` : ''}` };

  // One that is there may do it, also if the server lets no more of them in.
  const owners = seen?.offers.owner || seen?.agents.some(a => !a.ended && a.preset === OWNER);
  return <><PageHead title="Agents" actions={(!seen || seen.owner) && <button type="button" className="wb-button" data-main="" style={seen ? undefined : { visibility: 'hidden' }} onClick={() => { void readKinds(); setAsking(true); }}><Icon name="add" />Let an agent in</button>} /><div className="wb-body"><div className="wb-column wb-agents">
    <p style={{ minHeight: room(3, 7) }}>An agent is a program, such as Claude Code, that works in the drafts of this site. You say how far it may go. It never has more access than the person who let it in, and only people{owners && ', and an agent that an owner makes a Full Owner,'} approve, publish and change the site’s structure.</p>
    {seen?.owner && seen.offers.testConnection && <TestOwnerEnrolment onCreated={() => void again()} />}
    <List seen={kinds === undefined ? null : seen} unread={unread} read={again} ending={ending} onEnd={setSure} onLonger={seen?.owner ? setLonger : undefined} onJoin={setJoining} onReplace={seen?.owner ? setReplacing : undefined} about={about} />
    {seen && !seen.owner && <p>Only an owner of this site can let an agent in or see who did what.</p>}
    {seen?.owner && <WhoDidWhat {...{ access, looks }} agents={seen.agents} at={e => editAt(kinds?.find(c => c.id === e.collection), e.id)} />}
  </div></div>
  <Notices done={done || (how === 'ended' ? `${said!.agent.client} has ended. Nothing it sends from now on is saved.` : '')} onClose={() => { setSaid(null); setDone(''); }}>
    {Object.values(left).filter(l => became(l.agent.id) !== 'ended').map(({ agent, how }) => <Notice key={agent.id} actions={<button type="button" className="wb-button" aria-disabled={how === 'going'} onClick={() => { if (how !== 'going') void retire(agent); }}><Words of={['End the old one', 'Ending…']} show={how === 'going' ? 1 : 0} /></button>}>{how === 'denied' ? `The old token of ${agent.client} wasn’t ended, and still works.` : `The old token of ${agent.client} may still work.`}</Notice>)}
    {how === 'unknown' && <Notice>The server didn’t give a clear answer, so {said!.agent.client} may still have access. End it again to be sure.</Notice>}
    {how === 'denied' && <Notice>You can’t end {said!.agent.client}. It still has access.</Notice>}
    {seen && unread && <Notice actions={<button type="button" className="wb-button" onClick={() => void again()}>Try again</button>}>Can’t read the list of agents. What you see may be out of date.</Notice>}</Notices>
  {sure && <Dialog title={`End ${sure.client}?`} detail={sure.preset === undefined ? 'Its token stops working and can’t be used again. What it changed stays, as drafts.' : 'Its token stops working and can’t be used again. Agents that it let in end with it. What it published stays on the site, and people it let in keep their access. Look through both.'} onClose={() => setSure(null)}><div className="wb-actions">
    <button type="button" className="wb-button" autoFocus onClick={() => setSure(null)}>Cancel</button><button type="button" className="wb-button" data-main="" onClick={() => { setSure(null); void end(sure); }}>End it</button></div></Dialog>}
  {longer && <MoreTime agent={longer} access={access} onClose={() => { setLonger(null); void again(); }} onDone={until => { setLonger(null); setSaid(null); setDone(`${longer.client} now ends ${when(until)}. It keeps its token.`); void again(); }} />}
  {asking && !token && <LetIn {...{ access, link }} offers={seen?.offers ?? NEITHER} kinds={offered} readKinds={readKinds} read={again} onClose={() => setAsking(false)} onIssued={t => { setAsking(false); setDone(''); setToken(t); void again(); }} />}
  {replacing && !token && <LetIn {...{ access, link }} offers={seen?.offers ?? NEITHER} from={replacing} over={!!seen?.agents.some(a => a.ended && a.id === replacing.id)} kinds={offered} readKinds={readKinds} read={again} onClose={() => setReplacing(null)} onIssued={t => { setReplacing(null); setDone(''); setToken({ ...t, instead: replacing.id }); void retire(replacing); }} />}
  {token && <TokenOnce {...{ token, contained, unread }} old={token.instead ? became(token.instead) : undefined} agent={seen?.agents.find(a => a.id === token.id)} onDone={() => setToken(null)} />}
  {joining && <Dialog title={`Connect ${joining.client}`} detail={`Its token was shown once, when it was made. If you kept it, these steps connect a program with it. If it is lost, ${mayRenew(joining, seen?.offers) ? 'an owner can give this agent a new one' : 'end this agent and let in another'}.`} onClose={() => setJoining(null)}>
    <Connect {...{ contained, unread }} client={joining.client} agent={seen?.agents.find(a => a.id === joining.id)} />
    <div className="wb-actions"><button type="button" className="wb-button" data-main="" onClick={() => setJoining(null)}>Close</button></div></Dialog>}</>;
}

/** How long ago, roughly. It is looked at again every ten seconds. */
function ago(iso: string) {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} minute${minutes === 1 ? '' : 's'} ago` : when(iso);
}
/** When it ends, or that it doesn’t. One that never would have ended has no time to say when someone ended it. */
const ends = (a: Agent, [ended, never, end] = ['Ended', 'Has no last day', 'Ends']) => a.expiresAt === 'never' ? a.ended ? ended : never : `${a.ended ? ended : end} ${when(a.expiresAt)}`;
/** Whether one can have a new token here: only if the form can give all of what it had. */
const mayRenew = (a: Agent, offers: Offers | undefined) => a.preset === undefined ? !!a.reach && !isMore(a.reach) : a.preset === OWNER && !!offers?.owner;
function List({ seen, unread, ending, onEnd, onLonger, onJoin, onReplace, read, about }: { seen: { owner: boolean; agents: Agent[]; offers: Offers } | null; unread: boolean; ending: string; onEnd(a: Agent): void; onLonger: ((a: Agent) => void) | undefined; onJoin(a: Agent): void; onReplace: ((a: Agent) => void) | undefined; read(): Promise<unknown>; about(a: Agent): { where: string; can: string } }) {
  const live = seen?.agents.filter(a => !a.ended) ?? [], over = seen?.agents.filter(a => a.ended) ?? [];
  const words = (a: Agent) => { const { where, can } = about(a); return <div><strong>{a.client}</strong><span data-far="">{where}</span><span>{can}</span>
    <span>Let in by {a.yours ? 'you' : a.by || 'someone no longer here'}. {(a.preset === OWNER || a.preset === 'test-owner') && !a.ended ? `${a.expiresAt === 'never' ? 'Ends when someone ends it' : ends(a)}, or when ${a.yours ? 'you stop' : `${a.by || 'that person'} stops`} being an owner` : ends(a)}. {a.lastUsed ? `Last used ${ago(a.lastUsed)}` : 'Not used yet'}</span></div>; };
  const again = <button type="button" className="wb-button" onClick={() => void read()}>Try again</button>;
  return <section aria-labelledby="wb-agents-now"><h2 id="wb-agents-now" tabIndex={-1}>Agents with access</h2>
    {!seen ? unread ? <p role="alert">Can’t read the list of agents. {again}</p> : <div className="wb-card"><Waiting label="Reading the list…" rows={2} /></div>
      : live.length ? <ul className="wb-card">{live.map(a => <li key={a.id}>{words(a)}<span className="wb-agent-acts">
        {a.preset !== 'test-owner' && onLonger && a.expiresAt !== 'never' && <button type="button" className="wb-button" data-quiet="" aria-label={`More time for ${a.client}`} onClick={() => onLonger(a)}>More time</button>}
        <button type="button" className="wb-button" aria-label={`End ${a.client}`} aria-disabled={!!ending} onClick={() => { if (!ending) onEnd(a); }}><Words of={['End', 'Ending…']} show={ending === a.id ? 1 : 0} /></button>{a.preset !== 'test-owner' && <More label={a.client} items={[{ label: 'How to connect it', onSelect: () => onJoin(a) }, ...(onReplace && mayRenew(a, seen?.offers) ? [{ label: 'Give it a new token', onSelect: () => onReplace(a) }] : [])]} />}</span></li>)}</ul>
        : <div className="wb-card"><Empty spot={over.length ? undefined : 'people'} title="No agent has access now.">{seen.owner && 'Let one in to correct words all over the site, fill in what is missing, or draft new entries for you to look over.'}</Empty></div>}
    {over.length > 0 && <details><summary>Ended ({over.length})</summary><ul className="wb-card">{over.map(a => <li key={a.id}>{words(a)}</li>)}</ul></details>}
  </section>;
}

function MoreTime({ agent, access, onClose, onDone }: { agent: Agent; access: AgentAccess; onClose(): void; onDone(until: string): void }) {
  const [hours, setHours] = useState(24), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setProblem('');
    const said = await access.renew(agent.id, hours);
    if (!here.current) return;
    setBusy(false);
    if (said.status === 'renewed') return onDone(said.expiresAt);
    setProblem(said.status === 'ended' ? `${agent.client} has ended already. Let it in again, with a new token.` : said.status === 'denied' ? 'You can’t do that now. Nothing was changed.' : 'No clear answer came back. Trying again is safe.');
  };
  return <Dialog title={`More time for ${agent.client}`} detail={`It ends ${when(agent.expiresAt)}. It keeps its token and what it may do. 30 days is the most at a time, so that nobody forgets it.`} busy={busy} onClose={onClose}>
    <form className="wb-create" onSubmit={e => void submit(e)}><label>From now, for<Term value={hours} onChange={setHours} /></label><Said>{problem}</Said>
      <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onClose(); }}>Cancel</button>
        <button className="wb-button" data-main="" aria-disabled={busy}><Words of={['Change when it ends', 'Changing…']} show={busy ? 1 : 0} /></button></div></form></Dialog>;
}
const Term = ({ value, onChange }: { value: number; onChange(hours: number): void }) => <select value={value} onChange={e => onChange(Number(e.target.value))}>{lengths}</select>;
const lengths = TERMS.map(([hours, label]) => <option key={hours} value={hours}>{label}</option>);
const NEITHER: Offers = { owner: false, never: false };

type Token = Extract<Issued, { status: 'issued' }> & { client: string; may: string; /** The ID of the one whose place it took. */ instead?: string };
/** What became of a token that another took the place of. */
type Old = 'going' | 'ended' | 'denied' | 'unknown';
/** What a look at the list gives, or null when it can’t be read. */
type Look = Promise<Awaited<ReturnType<AgentAccess['list']>> | null>;
/** Every entry there is to choose from, by its collection. */
type All = { [collection: string]: Entry[] };

/** Said when the words above the button have the reason. It goes with them. */
const STILL = 'Nothing was sent just now. The words above say why.';
/** Said with a reason that the look just before found. It goes when something is chosen or typed, because the reason may be over then. */
const NOW = 'Nothing was sent just now, because ';
/** With `from`, the form begins with what that one has, and what is made takes its place. Only what this owner may give now can be given again. */
function LetIn({ access, link, offers, from, over, kinds, readKinds, read, onClose, onIssued }: Pick<AgentsProps, 'link'> & { access: AgentAccess; offers: Offers; from?: Agent; /** That one has ended meanwhile. */ over?: boolean; kinds: Collection[] | null | undefined; readKinds(): Promise<void>; read(): Look; onClose(): void; onIssued(token: Token): void }) {
  const [client, setClient] = useState(from?.client ?? ''), [reach, setReach] = useState<Reach>(from?.reach ? { ...from.reach, entries: from.reach.entries.map(e => e.id) } : { ...FAR, whole: true, saves: true }), [hours, setHours] = useState<number | 'never'>(from?.expiresAt === 'never' ? 'never' : 24), [full, setFull] = useState(from?.preset === OWNER);
  const [all, setAll] = useState<All>(), [failed, setFailed] = useState(false), [find, setFind] = useState('');
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  /** The name asked for each time no clear answer came back, so each may have been let in. They are said while the form is open, beside whatever is said after them, because nothing that is done here settles it. */
  const [unclear, setUnclear] = useState<string[]>([]);
  const here = useRef(true), turn = useRef(0), id = useId(), touched = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  /** What can be chosen stays as it was when the form opened, so that nothing moves or changes by itself while someone fills it in. */
  const [had] = useState(offers);
  /** The server took back what is chosen. The choice stays as it is, and nothing is made with it. */
  const gone = full && !offers.owner || hours === 'never' && !offers.never;
  /** A Full Owner’s new token can’t be one with less, because what is made here takes the old one’s place. */
  const less = from?.preset === OWNER && !full;
  /** Why no token can be made of what is chosen. It stands where the form says what the token would do, which has room for it, and leaves what came of a request in sight. */
  const barred = over ? `${from!.client} has ended since you opened this, so it gets no new token. If it should have access again, close this and let it in as a new agent.`
    : less ? `${from.client} is a Full Owner, and its new token has to be one too. To let it in for less, end it and let in another.`
    : gone && `The server doesn’t offer what you chose now, so its token can’t be made. ${from?.preset === OWNER && !offers.owner ? 'Try again later' : 'Choose something else, or try again later'}.`;
  const set = (more: Partial<Reach>) => setReach(r => ({ ...r, ...more }));
  // The site’s own collection is asked for by the address it always had. What was read before stays until the new list has come.
  const look = async () => {
    const mine = ++turn.current; setFailed(false);
    const got = await Promise.all((kinds ?? []).map(async c => [c.id, await link.entries(c.main ? undefined : c.id) ?? []] as const)).then(Object.fromEntries, () => null) as All | null;
    if (here.current && mine === turn.current) { if (got) setAll(got); else setFailed(true); }
  };
  const wanted = !full && !reach.whole && !!kinds, ids = kinds?.map(c => c.id).join();
  useEffect(() => { if (wanted) void look(); }, [wanted, ids]);

  const named = (c: Collection, e: Entry) => e.title || `Untitled ${lower(c.label)}`;
  const chosen = (kinds ?? []).filter(c => reach.collections.includes(c.id)), entries = !all ? [] : (kinds ?? []).flatMap(c => reach.collections.includes(c.id) ? [] : (all[c.id] ?? []).map(e => ({ ...e, title: named(c, e), of: c })));
  const single = entries.filter(e => reach.entries.includes(e.id)), inReach = (c: Collection) => reach.whole || reach.collections.includes(c.id);
  const addable = (kinds ?? []).filter(c => c.mayAdd && inReach(c)), mayAdd = reach.whole || addable.length > 0, adds = reach.saves && reach.adds && mayAdd;
  /** What is kept to the owners, in what was chosen, by name: collections, and fields that are. */
  const kept = (kinds ?? []).filter(c => inReach(c) || single.some(e => e.of.id === c.id)).flatMap(c => isPrivate(c) ? [c.plural] : c.fields.filter(f => f.shared === false || kinds!.some(k => k.id === f.target && isPrivate(k) && !inReach(k))).map(f => `${f.label} in ${lower(c.plural)}`));
  /** One that had it may have it again, also while there is nothing of the kind: it counts for what is made later. */
  const keeps = kept.length > 0 || !!from?.reach?.private;
  const asked: Reach = { whole: reach.whole, collections: reach.whole ? [] : chosen.map(c => c.id), entries: reach.whole ? [] : single.map(e => e.id), saves: reach.saves, adds, private: reach.private && keeps };
  /** Single entries it had are matched by what is on the site. Until that has been read, they would be left out without a word. */
  const early = !reach.whole && !!from?.reach?.entries.length && !all;
  /** What it had and can’t be given now, such as a part that is put away. */
  const lost = !from?.reach || reach.whole || !kinds || early ? 0 : from.reach.collections.filter(c => !kinds.some(k => k.id === c)).length + from.reach.entries.filter(e => reach.entries.includes(e.id) && !(kinds ?? []).some(k => all?.[k.id]?.some(x => x.id === e.id))).length
    + (from.reach.adds && !from.reach.whole && reach.saves && reach.adds && !kinds.some(k => k.mayAdd && from.reach!.collections.includes(k.id)) ? 1 : 0);
  const missing = lost > 0 ? ` ${lost === 1 ? 'One thing' : `${lost} things`} it had can’t be given now.` : '';
  const some = asked.collections.length + asked.entries.length > 0;
  /** What was ticked and only owners see. Without the word for that, the server gives nothing of it, so it isn’t asked for. */
  const shut = asked.private ? [] : [...chosen.filter(isPrivate).map(c => c.plural), ...single.filter(e => isPrivate(e.of)).map(e => `“${e.title}”`)];
  /** What it will know by name without being able to open it, because something it may work on links there. A menu can go to any page, and to any entry of the site’s own collection. */
  const names = asked.whole ? [] : [...new Set((kinds ?? []).filter(c => inReach(c) || single.some(e => e.of.id === c.id)).flatMap(c => c.fields.filter(f => f.shared !== false || asked.private).flatMap(f =>
    f.type === 'image' || f.type === 'document' ? ['media'] : kinds!.filter(k => (f.type === 'menu' ? k.part === 'pages' || k.main : k.id === f.target) && !asked.collections.includes(k.id) && (!isPrivate(k) || asked.private)).map(k => lower(k.plural)))))];
  const owners = asked.private ? ' and what only owners see' : kept.length || reach.whole && !kinds ? ' except what only owners see' : '';
  const place = asked.whole ? 'everything on this site' : some ? `${few([...chosen.map(c => c.part === 'details' || c.part === 'design' ? `the ${lower(c.plural)}` : lower(c.plural)), ...single.map(e => `“${e.title}”`)])}` : '';
  const may = full ? 'do everything an owner of this site can, publishing and letting others in too' : asked.saves ? `read and change ${place}${owners}, as drafts${asked.adds ? `, and add new ${asked.whole ? 'entries' : few(addable.map(c => lower(c.plural)))}` : ''}` : `read ${place}${owners}`;
  /** Which Wiblet it is for, and for how long. */
  const until = ` Its token works at ${location.host}${hours === 'never' ? '. It has no last day, so it works until it is ended.' : ` for ${TERMS.find(([n]) => n === hours)?.[1]}.`}`;
  const toggled = (list: string[], value: string) => list.includes(value) ? list.filter(v => v !== value) : [...list, value];
  const called = (e: Entry & { of: Collection }) => `${e.title} ${e.of.label}`.toLowerCase().includes(find.trim().toLowerCase()), found = entries.filter(e => reach.entries.includes(e.id) || called(e)), shown = found.filter((e, n) => n < 100 || reach.entries.includes(e.id));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const name = client.trim();
    if (!name) return setProblem('Give the agent a name, so you can recognise it later.');
    if (barred) return setProblem(STILL);
    if (!full) {
      if (early || from && !kinds && !reach.whole) return setProblem(failed || kinds === null ? 'Can’t read what is on the site, so what it had can’t be given again yet. Choose “Try again” above.' : 'Still reading what is on the site. Try again in a moment.');
      if (!asked.whole && !some) return setProblem('Tick at least one part or entry it may work on, or choose the whole site.');
      if (shut.length) return setProblem(`Only owners see ${few(shut)}. Tick “Also what only owners see”, or leave that out.`);
      if (asked.entries.length > 500) return setProblem('That is more than 500 single entries. Tick whole parts in their place.');
    }
    setBusy(true); setProblem(''); touched.current = false;
    if (from || full || hours === 'never') {
      // What the last look at the list said may be over: the old one ended, on purpose maybe, the offer taken back, or this person no longer an owner.
      const now = await read();
      if (!here.current) return;
      const old = now?.agents.find(a => a.id === from?.id);
      const why = !now ? 'the list of agents can’t be read now. Try again' : !now.owner ? 'you aren’t an owner of this site now' : old?.ended ? `${from!.client} has ended` : from && !old ? `${from.client} isn’t in the list now` : full && !now.offers.owner || hours === 'never' && !now.offers.never ? 'the server doesn’t offer what you chose now' : touched.current ? 'the form was changed meanwhile. Look at it, then try again' : '';
      if (why) { setBusy(false); return setProblem(`${NOW}${why}.`); }
    }
    const said = await access.issue({ client: name, hours, ...(full ? { preset: OWNER } : { reach: asked }) });
    if (!here.current) return; // They left. The list shows it if it was made.
    setBusy(false);
    if (said.status === 'issued') return onIssued({ ...said, client: name, may });
    const none = `nothing was made${unclear.length ? ' this time' : ''}`;
    if (said.status === 'refused') setProblem(`That wasn’t accepted, and ${none}. ${full || hours === 'never' ? 'The server may not offer what you chose now, or the name' : 'The name'} needs a letter or a number, on one line.`);
    else if (said.status === 'denied') setProblem(`That was refused, and ${none}. Something you chose may have changed, so look at it again.`);
    else setUnclear(was => [...was, name]);
    if (said.status === 'denied') void readKinds();
    void read();
  };
  const unsure = !unclear.length ? '' : unclear.length > 1 ? `No clear answer came back ${unclear.length} times, so there may be up to ${unclear.length} new agents without a token, called ${few([...new Set(unclear)])}.${from ? ' This didn’t end the old one.' : ''} If the list has new ones that aren’t used yet, end those. Then try again.`
    : from ? `No clear answer came back, so there may be a second ${unclear[0]} now. This didn’t end the old one. If the list has a new one that isn’t used yet, end that one. Then try again.`
      : `No clear answer came back, so ${unclear[0]} may have been let in. If it is in the list, end it. Then try again.`;
  return <Dialog title={from ? `A new token for ${from.client}` : 'Let an agent in'} detail={from && 'For a token that is lost, or that someone else may have seen. It begins with what this agent was let in for, and you are the one who lets it in now. Once the new token is made, Wiblet tries to end the old one, and says whether it did.' + (from.preset === undefined ? '' : ' Agents that it let in end with it, and the new one doesn’t bring them back.')} busy={busy} onClose={onClose}>
    <form className="wb-create wb-letin" onSubmit={e => void submit(e)} onChange={() => { touched.current = true; if (problem.startsWith(NOW)) setProblem(''); }}><div>
      <label>Name of the agent<input value={client} onChange={e => setClient(e.target.value)} autoComplete="off" maxLength={100} autoFocus /></label>
      {(had.owner || full) && <fieldset><legend>How much it may do</legend>
        <label className="wb-pick"><input type="radio" name={`${id}-all`} checked={!full} onChange={() => setFull(false)} /><span>What you choose here<small>It works in drafts, and people publish</small></span></label>
        <label className="wb-pick"><input type="radio" name={`${id}-all`} checked={full} onChange={() => setFull(true)} /><span>Full Owner<small>Everything an owner can do, now and later</small></span></label></fieldset>}
      {!full && <fieldset><legend>Where it may work</legend>
        <label className="wb-pick"><input type="radio" name={`${id}-where`} checked={reach.whole} onChange={() => set({ whole: true })} /><span>The whole site<small>Everything on it, with what is made later</small></span></label>
        <label className="wb-pick"><input type="radio" name={`${id}-where`} checked={!reach.whole} onChange={() => set({ whole: false })} /><span>Only some of it<small>Whole parts, with what is made there later, or single entries</small></span></label></fieldset>}
      {!full && !reach.whole && <div className="wb-parts">
        <input type="search" aria-label="Find a single entry" placeholder="Find a single entry" value={find} onChange={e => setFind(e.target.value)} />
        <div>{kinds === null ? <p role="alert">Can’t read what is on the site. <button type="button" className="wb-button" onClick={() => void readKinds()}>Try again</button></p> : <>
          {kinds && !find.trim() && <fieldset><legend>Whole parts</legend>{kinds.map(c => <label key={c.id} className="wb-tick"><input type="checkbox" checked={reach.collections.includes(c.id)} onChange={() => set({ collections: toggled(reach.collections, c.id) })} />{c.plural}{isPrivate(c) && <small>Only owners see it</small>}</label>)}</fieldset>}
          {failed && <p role="alert">Can’t read the single entries. <button type="button" className="wb-button" onClick={() => void look()}>Try again</button></p>}
          {!all ? !failed && <p role="status">Reading what is on the site…</p> : <fieldset><legend>Single entries</legend>{shown.map(e => <label key={e.id} className="wb-tick"><input type="checkbox" checked={reach.entries.includes(e.id)} onChange={() => set({ entries: toggled(reach.entries, e.id) })} />{e.title}<small>{e.of.label}</small></label>)}
            {!entries.some(called) ? <p>{find.trim() ? `Nothing${single.length ? ' else' : ''} is called “${find.trim()}”.` : chosen.length ? 'All of them are in the parts you ticked.' : 'There are none yet.'}</p> : found.length > shown.length && <p>{found.length - shown.length} more. Find one by its name.</p>}</fieldset>}</>}</div></div>}</div>
      <div>{!full && <fieldset><legend>What it may do there</legend>
        <label className="wb-pick"><input type="radio" name={`${id}-may`} checked={!reach.saves} onChange={() => set({ saves: false })} /><span>Only read</span></label>
        <label className="wb-pick"><input type="radio" name={`${id}-may`} checked={reach.saves} onChange={() => set({ saves: true })} /><span>Read and change drafts<small>Visitors see nothing of it until a person publishes</small></span></label>
        <label className="wb-pick"><input type="checkbox" checked={adds} disabled={!reach.saves || !mayAdd} onChange={() => set({ adds: !reach.adds })} /><span>Also add new entries and pages<small>{!reach.saves ? 'Only with changing drafts' : !mayAdd ? 'Tick a whole part that it can add to' : 'As drafts, and at most 100 a day'}</small></span></label>
        <label className="wb-pick"><input type="checkbox" checked={asked.private} disabled={!keeps} onChange={() => set({ private: !reach.private })} /><span>Also what only owners see<small style={{ minHeight: room(2, 2) }}>{few(kept) || (kinds ? 'There is nothing of the kind where it may work' : kinds === null ? 'Can’t read what that is now' : '')}</small></span></label></fieldset>}
      <label>For how long<select value={hours} onChange={e => setHours(e.target.value === 'never' ? 'never' : Number(e.target.value))}>{lengths}{(had.never || hours === 'never') && <option value="never">Never expires</option>}</select></label>
      <p className="wb-sum" role="status" style={{ minHeight: room(6, 10) }}>{barred || (full ? <>It can do everything you can as an owner of this site, now and as Wiblet gains more: publish, let people and other agents in, and change the site’s structure. It needs another person’s yes only where you would. It ends if you stop being an owner.{until}</> : shut.length ? <>Only owners see {few(shut)}. For that, also tick “Also what only owners see”.</> : asked.whole || some ? <>It can {may}.{names.length > 0 && ` It also sees what ${few(names, 3)} are called, to link to them.`} It can’t publish.{missing}{until}</> : `Tick what it may work on.${missing}`)}</p></div>
      <Said>{[unsure, problem !== STILL || barred ? problem : ''].filter(Boolean).join(' ')}</Said>
      <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onClose(); }}>Cancel</button>
        <button className="wb-button" data-main="" aria-disabled={busy}><Words of={['Make its token', 'Making its token…']} show={busy ? 1 : 0} /></button></div>
    </form></Dialog>;
}

/** The first thing to ask, which shows that it works and what it may do. The MCP guide has the same. */
const FIRST = 'Use Wiblet to tell me what you can see and change on my site.';
/** Whether it has come with its token yet, from the list, which is asked for again every ten seconds. It says connected only if the server has seen it. */
function Joined({ client, agent, unread }: { client: string; agent: Agent | undefined; unread: boolean }) {
  return <div className="wb-joined"><p role="status" style={{ minHeight: room(2, 3) }}>{agent?.ended ? `${client} has ended, so it can’t connect.`
    : agent?.lastUsed ? <><strong>{client} has connected.</strong> Last used {ago(agent.lastUsed)}.</>
      : unread ? `Can’t tell now whether ${client} has connected. It is asked again by itself.` : `${client} hasn’t connected yet. This changes by itself once it has used Wiblet.`}</p></div>;
}
/** The steps that connect a program, and whether it has. With `token`, the steps begin by keeping it. Without, it is taken to be in its file already. */
function Connect({ token, client, agent, unread, contained }: { token?: string; client: string; agent: Agent | undefined; unread: boolean; contained: boolean }) {
  const [copied, setCopied] = useState({ name: '', said: '' });
  // In Docker the script finds Wiblet and the token by itself. ../../server/src/mcp/README.md has both.
  const settings = JSON.stringify({ mcpServers: { wiblet: contained ? { command: 'sh', args: ['/path/to/wiblet/apps/server/docker/agent.sh'] } : { command: 'node', args: ['/path/to/wiblet/apps/server/src/mcp/stdio.ts'],
    env: { WIBLET_AGENT_PORT: location.port, WIBLET_AGENT_TOKEN_FILE: '/home/you/wiblet-agent-token' } } } }, null, 2);
  const claude = contained ? 'claude mcp add --scope user wiblet -- sh "$PWD/apps/server/docker/agent.sh"'
    : `claude mcp add --scope user wiblet --env WIBLET_AGENT_PORT=${location.port} --env WIBLET_AGENT_TOKEN_FILE="$HOME/wiblet-agent-token" -- node "$PWD/apps/server/src/mcp/stdio.ts"`;
  const copy = async (text: string, name: string, from: Element | null | undefined) => {
    setCopied({ name, said: '' });
    try { await navigator.clipboard.writeText(text); setCopied({ name, said: `${name} copied.` }); }
    catch {
      if (from instanceof HTMLInputElement) from.select(); else if (from) getSelection()?.selectAllChildren(from);
      setCopied({ name, said: 'Couldn’t copy. It is selected, so copy it yourself.' });
    }
  };
  const step = (name: string, does: string, text: string) => <div className="wb-copy"><pre>{text}</pre><button type="button" className="wb-button" onClick={e => void copy(text, name, e.currentTarget.previousElementSibling)}>{does}</button><p role="status">{copied.name === name && copied.said}</p></div>;
  return <div className="wb-token"><ol>
      {token && <li><div className="wb-copy"><input readOnly value={token} aria-label="Token" spellCheck={false} autoComplete="off" onFocus={e => e.target.select()} />
        <button type="button" className="wb-button" onClick={e => void copy(token, 'Token', e.currentTarget.previousElementSibling)}>Copy token</button><p role="status">{copied.name === 'Token' && copied.said}</p></div></li>}
      <li><p>On this computer, put {token ? 'it' : 'the token'} alone in a file that only your account can read. Run this, paste it, then press Enter and Ctrl+D. It takes the place of another agent’s token there.{!token && ' If it is in that file already, go on.'}</p>{step('Command', 'Copy command', '(umask 077 && cat > ~/wiblet-agent-token)')}</li>
      <li><p>For Claude Code, run this once, in the folder of your copy of Wiblet:</p>{step('Command for Claude Code', 'Copy for Claude Code', claude)}
        <details><summary>For another program</summary><p>Give your MCP client these settings, with {contained ? 'the path of your own copy of Wiblet' : 'your own two paths'}. The token doesn’t go in them.</p>{step('Settings', 'Copy settings', settings)}</details></li>
      <li><p>Start a new session, and ask it for something, such as:</p>{step('Request', 'Copy request', FIRST)}</li></ol>
    <Joined {...{ client, agent, unread }} />
    <details><summary>If it doesn’t connect</summary><ul>
      <li>Start a new session of the program. It reads the token only when it starts.</li>
      <li>If Claude Code says that wiblet is there already, it was added before. Go on with the next step, unless Wiblet has moved or has another port since. Then run <code>claude mcp remove --scope user wiblet</code> first.</li>
      <li>Put the token in its file again, whole and with nothing else in it.</li>
      <li>{contained ? 'Look whether Wiblet’s container is running, on the same computer as the program.' : 'Look whether Wiblet is running, on the same computer as the program, and that the two paths are your own.'}</li>
      <li>If every answer is <code>invalid-proof</code>, the token has ended or belongs to another Wiblet.</li></ul></details></div>;
}
/** The token is only in this screen’s memory. Nothing here stores it or puts it in an address. */
function TokenOnce({ token, old, onDone, ...more }: { token: Token; /** What became of the one before it, if there was one. */ old: Old | undefined; contained: boolean; unread: boolean; agent: Agent | undefined; onDone(): void }) {
  // Escape would lose it for good, so only the button closes this.
  return <Dialog title={`The token for ${token.client}`} busy onClose={onDone}>
    <p><strong>It is shown once.</strong> Copy it before you leave this page. If you lose it, you can give this agent a new one from its three dots. {token.expiresAt === 'never' ? 'Until it is ended' : `Until ${when(token.expiresAt)}`}, any program that has it can {token.may}.</p>
    {old && <p role="status" style={{ minHeight: room(2, 2) }}>{{ going: 'Ending the old token…', ended: 'The old token has ended. Put this one in its place.', denied: 'The old token wasn’t ended, and still works. You can end it after this.', unknown: 'The old token may still work. You can end it after this.' }[old]}</p>}
    <Connect {...more} token={token.token} client={token.client} />
    <div className="wb-actions"><button type="button" className="wb-button" data-main="" onClick={onDone}>I’ve kept it, hide it now</button></div></Dialog>;
}

function WhoDidWhat({ access, agents, looks, at }: { access: AgentAccess; agents: Agent[]; looks: number; at(entry: NonNullable<Act['entry']>): string }) {
  const [by, setBy] = useState('agents');
  const [seen, setSeen] = useState<{ activity: Act[]; more: boolean } | 'denied' | null>(null);
  const [unread, setUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0), paging = useRef(false);
  const read = async (whose: string) => {
    if (paging.current) return; // It would throw away the older ones someone is waiting for. The next look isn’t far off.
    const mine = ++turn.current;
    try {
      const now = await access.activity(whose);
      if (mine !== turn.current) return;
      setUnread(false);
      setSeen(was => {
        if (now.status === 'denied') return 'denied';
        // Keep older ones already on screen, unless so much is new that some between would be missing.
        const last = now.activity.at(-1)?.id, older = was && was !== 'denied' && last && was.activity.some(a => a.id >= last) ? was.activity.filter(a => a.id < last) : [];
        return older.length ? { activity: [...now.activity, ...older], more: (was as { more: boolean }).more } : now;
      });
    } catch { if (mine === turn.current) setUnread(true); }
  };
  useEffect(() => { void read(by); }, [by, looks]);
  useEffect(() => () => { turn.current++; }, []);
  const older = async () => {
    if (paging.current || !seen || seen === 'denied') return;
    const mine = ++turn.current; paging.current = true; setBusy(true);
    const next = await access.activity(by, seen.activity.at(-1)!.id).catch(() => null);
    paging.current = false; setBusy(false);
    if (mine !== turn.current) return;
    if (!next) return setUnread(true);
    setSeen(next.status === 'denied' ? 'denied' : { activity: [...seen.activity, ...next.activity], more: next.more });
  };
  const told = (a: Act) => {
    const someone = a.person.name || 'Someone no longer here';
    if (a.what === 'issued') return `${someone} let in ${a.agent?.client}`;
    if (a.what === 'ended') return `${someone} ended ${a.agent?.client}`;
    if (a.what === 'renewed') return `${someone} gave ${a.agent?.client} until ${a.until && when(a.until)}`;
    const who = a.agent ? `${a.agent.client}, an agent let in by ${someone},` : someone, it = a.entry && <a href={at(a.entry)}>{a.entry.title || 'Untitled'}</a>;
    return a.what === 'added' ? <>{who} added {it ?? 'an entry'}</> : a.what === 'saved' ? <>{who} saved revision {a.revision}{it && <> of {it}</>}</>
      : a.what === 'repeated' ? <>{who} asked again about revision {a.revision}{it && <> of {it}</>}. Nothing was added</> : a.what === 'refused' ? <>{who} {REASONS[a.reason ?? ''] ?? 'was refused'}{it && <>, in {it}</>}</>
        : <>{who} did something that this page doesn’t know{it && <>, in {it}</>}. Load the page again to see it</>;
  };
  const again = <button type="button" className="wb-button" onClick={() => void read(by)}>Try again</button>;
  // Two can have one name, so each says when it ended or ends.
  const same = (a: Agent) => agents.some(b => b !== a && b.client === a.client);
  return <section aria-labelledby="wb-agents-did"><h2 id="wb-agents-did">Who did what</h2>
    <p>What was added, changed or refused anywhere on the site. It doesn’t hold what they wrote or say which field.</p>
    <label>Show<select value={by} onChange={e => { turn.current++; paging.current = false; setSeen(null); setUnread(false); setBy(e.target.value); }}><option value="agents">All agents</option><option value="">Everyone, people too</option>
      {agents.length > 0 && <optgroup label="One agent">{agents.map(a => <option key={a.id} value={a.id}>{a.client}{same(a) && `, ${ends(a, ['ended', 'has no last day', 'ends'])}`}</option>)}</optgroup>}</select></label>
    {seen === 'denied' ? <p role="alert">You can’t see who did what now.</p>
      : !seen ? unread ? <p role="alert">Can’t read who did what. {again}</p> : <div className="wb-log"><Waiting label="Reading…" rows={3} /></div>
        : seen.activity.length ? <ol className="wb-log">{seen.activity.map(a => <li key={a.id}>{a.at ? <time dateTime={a.at}>{when(a.at)}</time> : <i>Time not recorded</i>}<div>{told(a)}{a.operation && <> <code>{a.operation}</code></>}</div></li>)}</ol>
          : <p>Nothing yet.</p>}
    <p className="wb-log-foot">{seen && seen !== 'denied' && seen.more && <button type="button" className="wb-button" aria-disabled={busy} onClick={() => void older()}><Words of={['Show older', 'Reading…']} show={busy ? 1 : 0} /></button>}
      {seen && seen !== 'denied' && unread && <span role="alert">Can’t read who did what. What you see may be out of date. {again}</span>}</p>
  </section>;
}
