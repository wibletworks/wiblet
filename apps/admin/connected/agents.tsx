import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './agents.css';
import { Dialog, Icon, Notice, Notices, PageHead, Said, Waiting, Words, type Choice, type RecordSchema } from '../src/index.ts';
import { agentAccess, type Act, type Agent, type AgentAccess, type Issued } from './agent-access.ts';
import type { Connection, Entry, Person } from './connection.ts';
import { a, lower } from './words.ts';

export interface AgentsProps {
  person: Person;
  /** For what a draft lets this person lend. It also ends the session: a refused request here makes it ask who is signed in. */
  link: Pick<Connection, 'entries' | 'open'>;
  /** The entries of the site’s own collection that this person may open. */
  entries: Entry[];
  /** Also what that collection calls one of them. */
  schema: RecordSchema;
  /** Wiblet runs in Docker, so the program an agent uses is started there. */
  contained?: boolean;
}

const TERMS = [[1, '1 hour'], [8, '8 hours'], [24, '24 hours'], [168, '7 days'], [720, '30 days']] as const;
const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const listed = (words: string[]) => new Intl.ListFormat('en-GB').format(words);
const REASONS: { [reason: string]: string } = {
  denied: 'wasn’t allowed to save that', stale: 'sent a change to an older draft, so it wasn’t saved', invalid: 'sent something that can’t be saved',
  mismatch: 'used an operation ID again for something else, so it wasn’t saved', missing: 'named a draft that can’t exist',
};

/** Who may let agents in, end them and read what was done is the server’s decision. This only asks. */
export function Agents({ person, link, entries, schema, contained = false }: AgentsProps) {
  // Asking for the list finds out who is signed in now, and ends the connection if it is nobody or someone else.
  const access = useMemo(() => agentAccess({ person, lost: () => { link.entries().catch(() => {}); } }), [person, link]);
  const [seen, setSeen] = useState<{ owner: boolean; agents: Agent[] } | null>(null);
  const [unread, setUnread] = useState(false);
  const [token, setToken] = useState<Token | null>(null);
  const [looks, setLooks] = useState(0);
  const [asking, setAsking] = useState(false), [sure, setSure] = useState<Agent | null>(null);
  const [ending, setEnding] = useState(''), [said, setSaid] = useState<{ agent: Agent; how: 'ended' | 'denied' | 'unknown' } | null>(null);
  const turn = useRef(0), going = useRef('');
  const read = useCallback(async () => {
    const mine = ++turn.current;
    try { const now = await access.list(); if (mine === turn.current) { setSeen(now); setUnread(false); } return now; }
    catch { if (mine === turn.current) setUnread(true); return null; }
  }, [access]);
  useEffect(() => { document.getElementById('wb-main')?.focus(); }, []);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') { void read(); setLooks(n => n + 1); } };
    look();
    const every = setInterval(look, 10_000);
    addEventListener('focus', look);
    return () => { turn.current++; clearInterval(every); removeEventListener('focus', look); };
  }, [read]);
  const again = async () => { setLooks(n => n + 1); return read(); };
  const end = async (agent: Agent) => {
    if (ending) return;
    setEnding(agent.id); setSaid(null); going.current = agent.id;
    const how = await access.end(agent.id);
    await again();
    setEnding(''); setSaid({ agent, how });
    if (how === 'denied') going.current = '';
  };
  // Its button takes the keyboard with it when it goes, which is with whichever look at the list first lacks it.
  useEffect(() => {
    if (!going.current || !seen || seen.agents.some(a => !a.ended && a.id === going.current)) return;
    going.current = '';
    if (document.activeElement === document.body) document.getElementById('wb-agents-now')?.focus();
  });
  // A later look at the list can settle what the answer didn’t.
  const how = said?.how === 'unknown' && seen?.agents.some(a => a.ended && a.id === said.agent.id) ? 'ended' : said?.how;
  const one = lower(schema.label);
  const titled = (id: string) => { const e = entries.find(e => e.id === id); return e ? e.title || `Untitled ${one}` : `${a(schema.label)} you can’t open`; };
  const words = (fields: string[]) => listed(schema.fields.filter(f => fields.includes(f.id)).map(f => f.label));

  return <><PageHead title="Agents" actions={(!seen || seen.owner) && <button type="button" className="wb-button" data-main="" style={seen ? undefined : { visibility: 'hidden' }} onClick={() => setAsking(true)}><Icon name="add" />Let an agent in</button>} /><div className="wb-body"><div className="wb-column wb-agents">
    <p>An agent is a program that may change the fields you lend it, in the draft of one {one}. It never has more access than the person who let it in, and it can’t publish.</p>
    <List seen={seen} unread={unread} read={again} ending={ending} onEnd={setSure} describe={a => a.lent.length ? a.lent.map(l => `${words(l.fields)} in ${titled(l.draftId)}`).join('; ') : 'Nothing you can see'} />
    {seen && !seen.owner && <p>Only an owner of this site can let an agent in or see who did what.</p>}
    {seen?.owner && <WhoDidWhat {...{ access, entries, schema, titled, looks }} />}
  </div></div>
  <Notices done={how === 'ended' ? `${said!.agent.client} has ended. Nothing it sends from now on is saved.` : ''} onClose={() => setSaid(null)}>
    {how === 'unknown' && <Notice>The server didn’t give a clear answer, so {said!.agent.client} may still be able to save. End it again to be sure.</Notice>}
    {how === 'denied' && <Notice>You can’t end {said!.agent.client}. It still has access.</Notice>}
    {seen && unread && <Notice actions={<button type="button" className="wb-button" onClick={() => void again()}>Try again</button>}>Can’t read the list of agents. What you see may be out of date.</Notice>}</Notices>
  {sure && <Dialog title={`End ${sure.client}?`} detail="Its token stops working and can’t be used again." onClose={() => setSure(null)}><div className="wb-actions">
    <button type="button" className="wb-button" autoFocus onClick={() => setSure(null)}>Cancel</button><button type="button" className="wb-button" data-main="" onClick={() => { setSure(null); void end(sure); }}>End it</button></div></Dialog>}
  {asking && !token && <LetIn {...{ access, link, entries, schema, titled }} read={again} onClose={() => setAsking(false)} onIssued={t => { setAsking(false); setToken(t); void again(); }} />}
  {token && <TokenOnce token={token} one={one} contained={contained} what={`${words(token.fields)} in ${titled(token.draftId)}`} onDone={() => setToken(null)} />}</>;
}

function List({ seen, unread, ending, onEnd, read, describe }: { seen: { owner: boolean; agents: Agent[] } | null; unread: boolean; ending: string; onEnd(a: Agent): void; read(): Promise<unknown>; describe(a: Agent): string }) {
  const live = seen?.agents.filter(a => !a.ended) ?? [], over = seen?.agents.filter(a => a.ended) ?? [];
  const about = (a: Agent) => <div><strong>{a.client}</strong><span>{describe(a)}{a.choices.length > 0 && `. May choose ${listed(a.choices)}`}</span>
    <span>Let in by {a.yours ? 'you' : a.by || 'someone no longer here'}. {a.ended ? `Ended ${when(a.expiresAt)}` : `Ends ${when(a.expiresAt)}`}</span></div>;
  const again = <button type="button" className="wb-button" onClick={() => void read()}>Try again</button>;
  return <section aria-labelledby="wb-agents-now"><h2 id="wb-agents-now" tabIndex={-1}>Agents with access</h2>
    {!seen ? unread ? <p role="alert">Can’t read the list of agents. {again}</p> : <div className="wb-card"><Waiting label="Reading the list…" rows={2} /></div>
      : live.length ? <ul className="wb-card">{live.map(a => <li key={a.id}>{about(a)}
        <button type="button" className="wb-button" aria-label={`End ${a.client}`} aria-disabled={!!ending} onClick={() => { if (!ending) onEnd(a); }}><Words of={['End', 'Ending…']} show={ending === a.id ? 1 : 0} /></button></li>)}</ul> : <p>No agent has access now.</p>}
    {over.length > 0 && <details><summary>Ended ({over.length})</summary><ul className="wb-card">{over.map(a => <li key={a.id}>{about(a)}</li>)}</ul></details>}
  </section>;
}

type Shared = { access: AgentAccess; entries: Entry[]; titled(id: string): string };
type Token = Extract<Issued, { status: 'issued' }> & { client: string; draftId: string; fields: string[] };
/** What this person could lend from one entry, from the server’s own answers. */
type Lendable = 'reading' | 'failed' | 'denied' | { fields: { id: string; label: string }[]; choices: { [fieldId: string]: Choice[] } };

function LetIn({ access, link, entries, schema, titled, read, onClose, onIssued }: Shared & Pick<AgentsProps, 'link' | 'schema'> & { read(): Promise<unknown>; onClose(): void; onIssued(token: Token): void }) {
  const [draftId, setDraftId] = useState('');
  const [may, setMay] = useState<Lendable>('reading');
  const [picked, setPicked] = useState<{ fields: string[]; links: { [fieldId: string]: string[] } }>({ fields: [], links: {} });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const turn = useRef(0), one = lower(schema.label);
  const look = async (id: string) => {
    const mine = ++turn.current;
    setMay('reading'); setPicked({ fields: [], links: {} });
    if (!id) return;
    const found = await (async (): Promise<Lendable> => {
      const { gateway, choices } = link.open(id, id), said = await gateway.read(id);
      if (said.status !== 'ok') return 'denied';
      const { body, readOnly } = said.draft;
      // A picture and its description go together, and an agent sets one plain value. So none is offered.
      const fields = schema.fields.filter(f => f.type !== 'image' && Object.hasOwn(body, f.id) && readOnly && !readOnly.includes(f.id));
      const lists: { [fieldId: string]: Choice[] } = {};
      for (const f of fields) if (f.type === 'choice') { const c = await choices.read(f.id); if (c.status === 'ok') lists[f.id] = c.choices; }
      return { fields: fields.map(({ id, label }) => ({ id, label })), choices: lists };
    })().catch((): Lendable => 'failed');
    if (mine === turn.current) setMay(found);
  };
  useEffect(() => () => { turn.current++; }, []);
  const toggled = (list: string[] = [], value: string) => list.includes(value) ? list.filter(v => v !== value) : [...list, value];

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget), client = String(form.get('client')).trim(), { fields } = picked;
    if (!client) return setProblem('Give the agent a name, so you can recognise it later.');
    if (!draftId) return setProblem(`Choose the ${one} it may work on.`);
    if (!fields.length) return setProblem('Tick at least one field it may change.');
    const links = Object.fromEntries(Object.entries(picked.links).filter(([f, ids]) => fields.includes(f) && ids.length));
    const mine = turn.current;
    setBusy(true); setProblem('');
    const said = await access.issue({ client, draftId, fields, links, hours: Number(form.get('hours')) });
    if (mine !== turn.current) return; // They left. The list shows it if it was made.
    setBusy(false);
    if (said.status === 'issued') return onIssued({ ...said, client, draftId, fields });
    setProblem(said.status === 'refused' ? 'That wasn’t accepted, and nothing was made. The name needs a letter or a number, on one line.'
      : said.status === 'denied' ? `That was refused, and nothing was made. Choose the ${one} again to see what you can lend.`
        : `No clear answer came back, so ${client} may have been let in. If it is in the list, end it. Then try again.`);
    void read();
  };
  return <Dialog title="Let an agent in" busy={busy} onClose={onClose}>
    <form className="wb-create" onSubmit={e => void submit(e)}>
      <label>Name of the agent<input name="client" autoComplete="off" maxLength={100} autoFocus /></label>
      <label>{schema.label}<select value={draftId} aria-disabled={busy} onChange={e => { if (busy) return; setDraftId(e.target.value); void look(e.target.value); }}>
        <option value="">Choose one</option>{entries.map(e => <option key={e.id} value={e.id}>{titled(e.id)}</option>)}</select></label>
      <label>For how long<select name="hours" defaultValue={24}>{TERMS.map(([hours, label]) => <option key={hours} value={hours}>{label}</option>)}</select></label>
      <div className="wb-lend">{draftId && (may === 'reading' ? <p role="status">Reading what you can lend…</p>
        : may === 'failed' ? <p role="alert">Can’t read what you can lend. <button type="button" className="wb-button" onClick={() => void look(draftId)}>Try again</button></p>
          : may === 'denied' || !may.fields.length ? <p role="alert">There is nothing in this {one} that you can lend now.</p> : <>
            <fieldset><legend>It may change</legend>{may.fields.map(f => <label key={f.id} className="wb-tick"><input type="checkbox" checked={picked.fields.includes(f.id)}
              onChange={() => setPicked(p => ({ ...p, fields: toggled(p.fields, f.id) }))} />{f.label}</label>)}</fieldset>
            {may.fields.filter(f => may.choices[f.id]).map(f => <fieldset key={f.id} disabled={!picked.fields.includes(f.id)}><legend>For {f.label} it may choose</legend>
              {may.choices[f.id]!.map(c => <label key={c.value} className="wb-tick"><input type="checkbox" checked={!!picked.links[f.id]?.includes(c.value)}
                onChange={() => setPicked(p => ({ ...p, links: { ...p.links, [f.id]: toggled(p.links[f.id], c.value) } }))} />{c.label}</label>)}
              <p>With none ticked, it can only clear {f.label}.</p></fieldset>)}</>)}</div>
      <Said>{problem}</Said>
      <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onClose(); }}>Cancel</button>
        <button className="wb-button" data-main="" aria-disabled={busy}><Words of={['Make its token', 'Making its token…']} show={busy ? 1 : 0} /></button></div>
    </form></Dialog>;
}

/** The token is only in this screen’s memory. Nothing here stores it or puts it in an address. */
function TokenOnce({ token, one, contained, what, onDone }: { token: Token; one: string; contained: boolean; what: string; onDone(): void }) {
  const box = useRef<HTMLInputElement>(null), settings = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState({ name: '', said: '' });
  // In Docker the script finds Wiblet and the token by itself. ../../server/src/mcp/README.md has both.
  const client = JSON.stringify({ mcpServers: { wiblet: contained ? { command: 'sh', args: ['/path/to/wiblet/apps/server/docker/agent.sh'] } : { command: 'node', args: ['/path/to/wiblet/apps/server/src/mcp/stdio.ts'],
    env: { WIBLET_AGENT_PORT: location.port, WIBLET_AGENT_TOKEN_FILE: '/home/you/wiblet-agent-token' } } } }, null, 2);
  const copy = async (text: string, name: string, from: HTMLElement | null) => {
    setCopied({ name, said: '' });
    try { await navigator.clipboard.writeText(text); setCopied({ name, said: `${name} copied.` }); }
    catch {
      if (from instanceof HTMLInputElement) from.select(); else if (from) getSelection()?.selectAllChildren(from);
      setCopied({ name, said: 'Couldn’t copy. It is selected, so copy it yourself.' });
    }
  };
  // Escape would lose it for good, so only the button closes this.
  return <Dialog title={`The token for ${token.client}`} busy onClose={onDone}><div className="wb-token">
    <p><strong>It is shown once.</strong> Copy it before you leave this page. Wiblet can’t show it again. If you lose it, end this agent and make another.</p>
    <p>Until {when(token.expiresAt)}, any program that has it can change {what}.</p>
    <div className="wb-copy"><input ref={box} readOnly value={token.token} aria-label="Token" spellCheck={false} autoComplete="off" onFocus={e => e.target.select()} />
      <button type="button" className="wb-button" onClick={() => void copy(token.token, 'Token', box.current)}>Copy token</button></div>
    <p role="status">{copied.name === 'Token' && copied.said}</p>
    <p>On this computer, put it alone in a file that only your account can read. Run this, paste it, then press Enter and Ctrl+D:</p>
    <pre>{'(umask 077 && cat > ~/wiblet-agent-token)'}</pre>
    <p>Then give your MCP client these settings, with {contained ? 'the path of your own copy of Wiblet' : 'your own two paths'}. The token doesn’t go in them.</p>
    <pre ref={settings}>{client}</pre>
    <button type="button" className="wb-button" onClick={() => void copy(client, 'Settings', settings.current)}>Copy settings</button>
    <p role="status">{copied.name === 'Settings' && copied.said}</p>
    <p>The agent also needs the ID of the {one}, <code>{token.draftId}</code>, and the draft’s revision each time. It can’t read the draft.</p>
    <div className="wb-actions"><button type="button" className="wb-button" data-main="" onClick={onDone}>I’ve kept it, hide it now</button></div></div></Dialog>;
}

function WhoDidWhat({ access, entries, schema, titled, looks }: Shared & Pick<AgentsProps, 'schema'> & { looks: number }) {
  const [draftId, setDraftId] = useState(entries[0]?.id ?? '');
  const [seen, setSeen] = useState<{ activity: Act[]; more: boolean } | 'denied' | null>(null);
  const [unread, setUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0), paging = useRef(false);
  const read = async (id: string) => {
    if (paging.current) return; // It would throw away the older ones someone is waiting for. The next look isn’t far off.
    const mine = ++turn.current;
    try {
      const now = await access.activity(id);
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
  useEffect(() => { if (draftId) void read(draftId); }, [draftId, looks]);
  useEffect(() => () => { turn.current++; }, []);
  const older = async () => {
    if (paging.current || !seen || seen === 'denied') return;
    const mine = ++turn.current; paging.current = true; setBusy(true);
    const next = await access.activity(draftId, seen.activity.at(-1)!.id).catch(() => null);
    paging.current = false; setBusy(false);
    if (mine !== turn.current) return;
    if (!next) return setUnread(true);
    setSeen(next.status === 'denied' ? 'denied' : { activity: [...seen.activity, ...next.activity], more: next.more });
  };
  const told = (a: Act) => {
    const someone = a.person.name || 'Someone no longer here';
    if (a.what === 'issued') return `${someone} let in ${a.agent?.client}`;
    if (a.what === 'ended') return `${someone} ended ${a.agent?.client}`;
    const who = a.agent ? `${a.agent.client}, an agent let in by ${someone},` : someone;
    return a.what === 'saved' ? `${who} saved revision ${a.revision}` : a.what === 'repeated' ? `${who} asked again about revision ${a.revision}. Nothing was added` : `${who} ${REASONS[a.reason ?? ''] ?? 'was refused'}`;
  };
  const again = <button type="button" className="wb-button" onClick={() => void read(draftId)}>Try again</button>;
  return <section aria-labelledby="wb-agents-did"><h2 id="wb-agents-did">Who did what</h2>
    <p>Who changed the draft of {a(schema.label)} or was refused. It doesn’t hold what they wrote or say which field. Signing in and out isn’t listed.</p>
    {!entries.length ? <p>There are no {lower(schema.plural ?? `${schema.label}s`)} yet.</p> : <>
      <label>Show for<select value={draftId} onChange={e => { turn.current++; setSeen(null); setUnread(false); setDraftId(e.target.value); }}>{entries.map(e => <option key={e.id} value={e.id}>{titled(e.id)}</option>)}</select></label>
      {seen === 'denied' ? <p role="alert">You can’t see who did what in this {lower(schema.label)} now.</p>
        : !seen ? unread ? <p role="alert">Can’t read who did what. {again}</p> : <div className="wb-log"><Waiting label="Reading…" rows={3} /></div>
          : seen.activity.length ? <ol className="wb-log">{seen.activity.map(a => <li key={a.id}>{a.at ? <time dateTime={a.at}>{when(a.at)}</time> : <i>Time not recorded</i>}<div>{told(a)}{a.operation && <> <code>{a.operation}</code></>}</div></li>)}</ol>
            : <p>Nothing yet.</p>}
      <p className="wb-log-foot">{seen && seen !== 'denied' && seen.more && <button type="button" className="wb-button" aria-disabled={busy} onClick={() => void older()}><Words of={['Show older', 'Reading…']} show={busy ? 1 : 0} /></button>}
        {seen && seen !== 'denied' && unread && <span role="alert">Can’t read who did what. What you see may be out of date. {again}</span>}</p></>}
  </section>;
}
