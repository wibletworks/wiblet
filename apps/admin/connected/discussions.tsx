// What people have to say about the fields of one entry, over the editor. Everything written here is only ever shown as text.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, Said as Wrong, Waiting, Words, type MoreItem } from '../src/index.ts';
import type { Connection } from './connection.ts';
import { discussionLink, type Asked, type Discussion, type DiscussionLink, type Discussions, type Doing, type Opened, type Said } from './discussion-link.ts';
import './discussions.css';
import { Failed } from './failed.tsx';
import { when } from './when.ts';

/** What someone began to write and hasn’t sent, for as long as the Workbench is open. */
type Kept = Map<string, string>;
interface About { link: DiscussionLink; draftId: string; fields: { id: string; label: string }[]; kept: Kept }

/** `Discussions` in the editor’s menu, and what it opens. Nothing of it is there while the server doesn’t offer it. */
export function useDiscussions(line: Connection, offered: boolean, entry: string, fields: { id: string; label: string }[]): { items: MoreItem[]; dialog: React.ReactNode } {
  const [on, setOn] = useState<string | null>(null), [kept] = useState<Kept>(() => new Map()), link = useMemo(() => discussionLink(line), [line]);
  if (!offered || !entry) return { items: [], dialog: null };
  return { items: [{ label: 'Discussions', onSelect: () => setOn(entry) }],
    dialog: on === entry && createPortal(<div style={{ display: 'contents' }} onKeyDown={e => e.stopPropagation()}><DiscussionsDialog key={entry} {...{ link, fields, kept }} draftId={entry} onClose={() => setOn(null)} /></div>, document.querySelector('.wb-app')!) };
}

const WRONG = { stale: 'This changed meanwhile, so nothing was sent. Look at it again, then repeat what you wanted.', denied: 'You can’t do this now. Nothing was sent.', refused: 'That wasn’t accepted. Change it and try again.',
  unknown: 'The server didn’t give a clear answer, so this may or may not have been done. Trying again can’t do it twice.' };
type Input = Omit<Asked['input'], 'operationId'>;
/** What someone wants, whatever was read since. It then goes again with the version it had, so that the server knows it by that. */
const ERASED = 'What was written here has been erased.';
const alike = (a: Input, b: Input) => a.draftId === b.draftId && a.fieldId === b.fieldId && a.threadId === b.threadId && a.text === b.text && a.assignee === b.assignee;
/** One request at a time. After no clear answer, the same one goes again. */
function useSend(link: DiscussionLink, read: () => Promise<void>) {
  const [busy, setBusy] = useState<Doing | null>(null), [problem, setProblem] = useState(''), open = useRef<Asked | null>(null), [unclear, setUnclear] = useState<Doing | null>(null), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const send = async (action: Doing, input: Input): Promise<boolean> => {
    if (busy) return false;
    const last = open.current, asked: Asked = last && last.action === action && alike(last.input, input) ? last : { action, input: { ...input, operationId: crypto.randomUUID() } };
    setBusy(action); setProblem('');
    const done = await link.send(asked);
    if (!here.current) return false;
    open.current = done === 'unknown' ? asked : null; setUnclear(done === 'unknown' ? action : null);
    await read();
    if (!here.current) return false;
    setBusy(null); if (done !== 'saved') setProblem(WRONG[done]);
    return done === 'saved';
  };
  return { busy, problem, send, turn: (action: Doing) => busy === action ? 1 : unclear === action ? 2 : 0 };
}

const keyOf = (d: Pick<Discussion, 'fieldId' | 'threadId'>) => `${d.fieldId} ${d.threadId}`;
function DiscussionsDialog({ onClose, ...about }: About & { onClose(): void }) {
  const { link, draftId, fields } = about, [all, setAll] = useState<Discussions | null | undefined>(undefined), [unread, setUnread] = useState(false), [at, setAt] = useState<string | null>(null), [done, setDone] = useState(''), [busy, setBusy] = useState(false), turns = useRef(0);
  const read = useCallback(async () => {
    const mine = ++turns.current, now = await link.list(draftId).catch(() => undefined);
    if (mine !== turns.current) return;
    setUnread(now === undefined); if (now !== undefined) setAll(now);
  }, [link, draftId]);
  useEffect(() => { void read(); addEventListener('focus', read); return () => { turns.current++; removeEventListener('focus', read); }; }, [read]);
  const top = useRef<HTMLDivElement>(null), there = !!all;
  // To what has just come: the list, once it is read, or the one that was opened.
  useEffect(() => { if (there) top.current?.querySelector('h3')?.focus(); }, [at, there]);
  const labelOf = (id: string) => fields.find(f => f.id === id)?.label ?? id, one = all?.discussions.find(d => keyOf(d) === at);
  const go = (to: string | null) => { setDone(''); setAt(to); };
  return <Dialog title="Discussions" detail="Whoever can read a field can read and join its discussions." busy={busy} onClose={onClose}><div className="wb-talk" ref={top}>
    {all === undefined ? unread ? <Failed what="the discussions" read={() => void read()} /> : <Waiting label="Reading the discussions…" rows={3} />
      : all === null ? <p role="alert">You can’t read the discussions here now.</p>
        : one ? <One key={at} {...about} all={all} one={one} label={labelOf(one.fieldId)} onRead={read} onBack={() => go(null)} onBusy={setBusy} onDone={setDone} />
          : <List {...about} all={all} labelOf={labelOf} onRead={read} onOpen={go} onBusy={setBusy} gone={at !== null} />}
    {all && unread && <Failed what="the discussions" read={() => void read()} />}
    <p role="status" className="wb-vh">{done}</p>
    <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onClose(); }}>Close</button></div>
  </div></Dialog>;
}

function List({ link, draftId, fields, kept, all, labelOf, onRead, onOpen, onBusy, gone }: About & { all: Discussions; labelOf(id: string): string; onRead(): Promise<void>; onOpen(key: string): void; onBusy(busy: boolean): void; /** The one they were in isn’t there for them any more. */ gone: boolean }) {
  const id = useId(), about = fields.filter(f => all.fields[f.id]), key = `${draftId} new`, ask = useSend(link, onRead);
  const [text, setText] = useState(kept.get(key) ?? ''), [field, setField] = useState(about[0]?.id ?? ''), [empty, setEmpty] = useState(false), box = useRef<HTMLTextAreaElement>(null);
  /** The same until it is there, so that one that was sent without a clear answer can’t begin twice. */
  const [threadId, setThreadId] = useState(() => crypto.randomUUID()), on = all.fields[field] ? field : about[0]?.id ?? '';
  const write = (now: string) => { setText(now); setEmpty(false); if (now) kept.set(key, now); else kept.delete(key); };
  const start = async () => {
    if (ask.busy) return;
    if (!text.trim()) { setEmpty(true); return box.current?.focus(); }
    onBusy(true);
    const sent = await ask.send('open', { context: all.context, draftId, fieldId: on, threadId, epoch: all.fields[on]!.epoch, revision: all.revision, version: 0, text });
    onBusy(false); if (!sent) return;
    write(''); setThreadId(crypto.randomUUID()); onOpen(keyOf({ fieldId: on, threadId }));
  };
  const rows = (some: Discussion[]) => <ul>{some.map(d => <li key={keyOf(d)}><button type="button" onClick={() => { if (!ask.busy) onOpen(keyOf(d)); }}><b>{labelOf(d.fieldId)}</b><span>{d.text ?? ERASED}</span>
    <small>{[when(d.at), ...(d.assignee ? [`For ${d.assignee.name ?? 'someone who can’t read this field now'}`] : []), ...(d.changed ? ['The field has changed since'] : [])].join(' · ')}</small></button></li>)}</ul>;
  const open = all.discussions.filter(d => !d.resolved), over = all.discussions.filter(d => d.resolved);
  return <>
    {gone && <p role="alert">That discussion isn’t there for you any more.</p>}
    <section aria-labelledby={`${id}-open`}><h3 id={`${id}-open`} tabIndex={-1}>Open</h3>{open.length ? rows(open) : <p>Nothing is being discussed here.</p>}</section>
    {over.length > 0 && <section aria-labelledby={`${id}-over`}><h3 id={`${id}-over`}>Resolved</h3>{rows(over)}</section>}
    {all.more && <p>There are more than are listed here.</p>}
    {about.length > 0 && <form aria-labelledby={`${id}-new`} onSubmit={e => { e.preventDefault(); void start(); }}>
      <h3 id={`${id}-new`}>Start a discussion</h3>
      <span className="wb-ask"><label htmlFor={`${id}-field`}>About</label><select id={`${id}-field`} value={on} aria-disabled={!!ask.busy} onChange={e => { if (!ask.busy) setField(e.currentTarget.value); }}>{about.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select></span>
      <span className="wb-ask"><label htmlFor={`${id}-text`}>What you want to say</label><textarea ref={box} id={`${id}-text`} maxLength={4000} value={text} readOnly={!!ask.busy} aria-invalid={empty || undefined} aria-describedby={`${id}-said`} onChange={e => write(e.currentTarget.value)} /></span>
      <Wrong id={`${id}-said`}>{empty ? 'Write something first.' : ask.problem}</Wrong>
      <div className="wb-actions"><button className="wb-button" data-main="" aria-disabled={!!ask.busy}><Words of={['Start', 'Sending…', 'Try again']} show={ask.turn('open')} /></button></div>
    </form>}
  </>;
}

const who = (s: Said) => s.mine ? 'You' : s.agent ? s.by ? `${s.by}, an agent` : 'An agent that is no longer here' : s.by ?? 'Someone no longer here';
const did = (s: Said) => s.action === 'assign' ? `asked ${s.to ?? 'someone no longer here'} to take this on` : s.action === 'resolve' ? 'resolved this' : s.action === 'reopen' ? 'opened this again' : '';

function One({ link, draftId, kept, all, one, label, onRead, onBack, onBusy, onDone }: About & { all: Discussions; one: Discussion; label: string; onRead(): Promise<void>; onBack(): void; onBusy(busy: boolean): void; onDone(said: string): void }) {
  const id = useId(), key = `${draftId} ${keyOf(one)}`, [seen, setSeen] = useState<Opened | null | undefined>(undefined), [unread, setUnread] = useState(false), turns = useRef(0);
  const read = useCallback(async () => {
    const mine = ++turns.current, now = await link.read(draftId, all.context, one).catch(() => undefined);
    if (mine !== turns.current) return;
    setUnread(now === undefined); if (now !== undefined) setSeen(now);
  }, [link, draftId, all.context, key]);
  // The list says when there is more in this one.
  useEffect(() => { void read(); return () => { turns.current++; }; }, [read, one.version]);
  const ask = useSend(link, async () => { await Promise.all([onRead(), read()]); }), people = all.fields[one.fieldId]!.people;
  const [text, setText] = useState(kept.get(key) ?? ''), [empty, setEmpty] = useState(false), [to, setTo] = useState(''), box = useRef<HTMLTextAreaElement>(null);
  const write = (now: string) => { setText(now); setEmpty(false); if (now) kept.set(key, now); else kept.delete(key); };
  const { fieldId, threadId, epoch, revision } = one;
  const send = async (action: Doing, more: { text?: string; assignee?: string }, said: string) => {
    if (ask.busy || !seen) return false;
    onDone(''); onBusy(true);
    const sent = await ask.send(action, { context: all.context, draftId, fieldId, threadId, epoch, revision, version: seen.version, ...more });
    onBusy(false); if (sent) onDone(said);
    return sent;
  };
  const reply = async () => { if (!text.trim()) { setEmpty(true); return box.current?.focus(); } if (await send('reply', { text }, 'Sent.')) { write(''); box.current?.focus(); } };
  const chosen = people.some(p => p.id === to) ? to : '';
  return <>
    <div><button type="button" className="wb-button" aria-disabled={!!ask.busy} onClick={() => { if (!ask.busy) onBack(); }}>All discussions</button></div>
    <div><h3 tabIndex={-1}>{label}</h3><small>{[one.resolved ? 'Resolved' : 'Open', one.assignee ? `For ${one.assignee.name ?? 'someone who can’t read this field now'}` : 'For nobody yet', one.changed ? 'The field has changed since this began' : one.detached ? 'The entry was saved since this began, but not this field' : ''].filter(Boolean).join(' · ')}</small></div>
    {seen === undefined ? unread ? <Failed what="this discussion" read={() => void read()} /> : <Waiting label="Reading this discussion…" rows={2} />
      : seen === null ? <p role="alert">This discussion isn’t there for you now.</p> : <>
        <ol aria-label="What was said">{seen.said.map((s, n) => <li key={n}><small><b>{who(s)}</b> {did(s)} <time dateTime={s.at}>{when(s.at)}</time></small>{s.text !== null ? <p className="wb-words-of">{s.text}</p> : (s.action === 'open' || s.action === 'reply') && <p><i>{ERASED}</i></p>}</li>)}</ol>
        {unread && <Failed what="this discussion" read={() => void read()} />}
        <form onSubmit={e => { e.preventDefault(); void reply(); }}>
          <span className="wb-ask"><label htmlFor={`${id}-text`}>Reply</label><textarea ref={box} id={`${id}-text`} maxLength={4000} value={text} readOnly={!!ask.busy} aria-invalid={empty || undefined} aria-describedby={`${id}-said`} onChange={e => write(e.currentTarget.value)} /></span>
          <Wrong id={`${id}-said`}>{empty ? 'Write something first.' : ask.problem}</Wrong>
          <div className="wb-actions"><button className="wb-button" data-main="" aria-disabled={!!ask.busy}><Words of={['Send', 'Sending…', 'Try again']} show={ask.turn('reply')} /></button>
            {seen.resolved ? <button type="button" className="wb-button" aria-disabled={!!ask.busy} onClick={() => void send('reopen', {}, 'Opened again.')}><Words of={['Open again', 'Opening…', 'Try again']} show={ask.turn('reopen')} /></button>
              : <button type="button" className="wb-button" aria-disabled={!!ask.busy} onClick={() => void send('resolve', {}, 'Resolved.')}><Words of={['Resolve', 'Resolving…', 'Try again']} show={ask.turn('resolve')} /></button>}</div>
        </form>
        {people.length > 0 && <div className="wb-give"><span className="wb-ask"><label htmlFor={`${id}-to`}>Ask someone to take this on</label><select id={`${id}-to`} value={chosen} onChange={e => { if (!ask.busy) setTo(e.currentTarget.value); }}>
          <option value="">Choose someone</option>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></span>
          <button type="button" className="wb-button" aria-disabled={!!ask.busy || !chosen} onClick={async () => { if (chosen && await send('assign', { assignee: chosen }, `${people.find(p => p.id === chosen)!.name} was asked.`)) setTo(''); }}><Words of={['Ask', 'Asking…', 'Try again']} show={ask.turn('assign')} /></button></div>}
      </>}
  </>;
}
