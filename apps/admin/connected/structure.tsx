import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { Changed, Collection, CollectionField, Connection, Structure, StructureChange } from './connection.ts';
import { a, lower } from './words.ts';

const HOLDS = { text: 'One line of text', 'long-text': 'Longer text', date: 'A date', choice: 'A link', image: 'A picture' } as const;

/** The site’s collections and their fields, for an owner. The server decides every change. This only asks. */
export function StructureScreen({ link, structure, onRead }: { link: Pick<Connection, 'change'>; structure: Structure; onRead(): Promise<unknown> }) {
  const { collections } = structure, main = collections.find(c => c.main), called = (id: string | undefined) => collections.find(c => c.id === id)?.plural;
  const [done, setDone] = useState('');
  const after = async (said: string) => { await onRead(); setDone(said); };
  return <div className="wb-list wb-structure"><h1>Collections and fields</h1>
    <p>What this site keeps, and the fields of each. A change here is there for everyone within a few seconds. It changes no text or picture, and visitors see nothing new until a release.</p>
    <p role="status">{done}</p>
    {collections.map(c => <section key={c.id} aria-labelledby={`wb-in-${c.id}`}>
      <h2 id={`wb-in-${c.id}`}>{c.plural}</h2>
      <p>{c.owner === 'project' ? 'From the site’s project, which has its pages.' : `Made here. ${c.seenBy === 'owners' ? 'Only owners can see and choose them.' : `Everyone who can see ${main ? a(main.label) : 'the site’s entries'} can choose them.`} ${c.keptBy === 'owners' ? 'Only owners can add and correct them.' : `Everyone who can create ${main ? lower(main.plural) : 'entries'} can add and correct them.`}`}</p>
      <ul>{c.fields.map(f => <li key={f.id}><Field {...{ link, c, f, onRead, after }} holds={f.type === 'choice' && f.target ? `A link to ${lower(called(f.target) ?? 'something else')}` : HOLDS[f.type]} /></li>)}</ul>
      {c.owner === 'site' && <Rename {...{ link, c, onRead, after }} />}
      <AddField {...{ link, c, collections, onRead, after }} />
    </section>)}
    <NewCollection {...{ link, main, onRead, after }} />
  </div>;
}

type Asking = { link: Pick<Connection, 'change'>; onRead(): Promise<unknown> };
type About = Asking & { c: Collection; after(said: string): Promise<void> };

/** One change at a time. After no clear answer the same request can be sent again, and only that one. */
function useChange({ link, onRead }: Asking, onDone: (said: Extract<Changed, { status: 'saved' }>, change: StructureChange) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [issues, setIssues] = useState<{ [part: string]: string }>({});
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState<{ operationId: string; change: StructureChange } | null>(null);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const send = async (change: StructureChange, before = open) => {
    if (busy) return;
    const asked = before && JSON.stringify(before.change) === JSON.stringify(change) ? before : { operationId: crypto.randomUUID(), change };
    setBusy(true); setIssues({}); setProblem('');
    const said = await link.change(asked.operationId, change).catch(() => null); // Null when the session ended, which has its own screen.
    if (!said) return;
    if (!here.current) return void onRead(); // They went on meanwhile, and the list beside the next screen should have it.
    setOpen(said.status === 'unknown' ? asked : null);
    if (said.status === 'saved') await onDone(said, change);
    if (said.status === 'stale') await onRead();
    if (!here.current) return;
    setBusy(false);
    if (said.status === 'invalid') { setIssues(said.issues); if (!Object.keys(said.issues).length) setProblem('That wasn’t accepted. Check it and try again.'); }
    else if (said.status === 'stale') setProblem('Someone changed this meanwhile, so nothing was done. Look at it again, then repeat what you wanted.');
    else if (said.status === 'denied') setProblem('You can’t change this now. Nothing was done.');
    else if (said.status === 'mismatch') setProblem('That wasn’t accepted. Try again.');
  };
  const noteId = useId(), clear = () => { setIssues({}); setProblem(''); };
  const note = <>{(problem || Object.keys(issues).length > 0) && <p role="alert" id={noteId}>{problem || Object.values(issues).join(' ')}</p>}
    {open && <p role="alert">The server didn’t give a clear answer, so this may or may not have been done. Trying again can’t do it twice.{' '}
      <button type="button" className="wb-button" aria-disabled={busy} onClick={() => void send(open.change)}>{busy ? 'Trying again…' : 'Try again'}</button></p>}</>;
  /** For an input: marks it, and points at the words, where this part of the change was refused. */
  const wrong = (part: string) => issues[part] ? { 'aria-invalid': true, about: noteId } : {};
  return { busy, wrong, send, note, clear };
}

/** Moves the keyboard to this when `when` has changed, because the button that was used is gone. */
function useFocusAfter<T extends HTMLElement>(when: unknown): RefObject<T | null> {
  const to = useRef<T>(null), last = useRef(when);
  useEffect(() => { if (last.current !== when) { last.current = when; to.current?.focus(); } }, [when]);
  return to;
}

function Text({ label, about, hint, ...more }: { label: string; about?: string; hint?: string } & React.ComponentProps<'input'>) {
  const id = useId();
  return <label>{label}<input autoComplete="off" aria-describedby={[about, hint && id].filter(Boolean).join(' ') || undefined} {...more} />{hint && <small id={id}>{hint}</small>}</label>;
}

function Field({ link, c, f, holds, onRead, after }: About & { f: CollectionField; holds: string }) {
  return <><div><strong>{f.label}</strong><span>{holds}{f.shared === false && '. Only owners get it'}</span><span>ID <code>{f.id}</code></span></div>
    {f.owner === 'site' ? <Rename {...{ link, c, f, onRead, after }} /> : <span>From the project</span>}</>;
}

function Rename({ link, c, f, onRead, after }: About & { f?: CollectionField }) {
  const was = f ?? c, [open, setOpen] = useState(false), button = useFocusAfter<HTMLButtonElement>(open);
  const { busy, wrong, send, note, clear } = useChange({ link, onRead }, async (_, change) => { setOpen(false); await after(`${was.label} is now called ${change.label}.`); });
  // A field often has the name of the collection it links to, and most collections have a Name.
  if (!open) return <button ref={button} type="button" className="wb-button" onClick={() => setOpen(true)}>{f ? `Rename the field ${f.label} of ${lower(c.plural)}` : `Rename ${c.label}`}</button>;
  return <form className="wb-create" onSubmit={e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget), label = String(form.get('label')).trim();
    void send({ make: 'label', collection: c.id, base: c.revision!, label, ...(f ? { field: f.id } : { plural: String(form.get('plural')).trim() }) });
  }}>
    <Text name="label" label={f ? 'New name' : 'What one is called'} defaultValue={was.label} {...wrong('label')} autoFocus />
    {!f && <Text name="plural" label="What several are called" defaultValue={c.plural} {...wrong('plural')} />}
    <p>Only the name changes. Everything that uses it stays as it is.</p>
    {note}
    <div><button className="wb-button" data-main aria-disabled={busy}>{busy ? 'Saving…' : 'Save the name'}</button> <button type="button" className="wb-button" onClick={() => { clear(); setOpen(false); }}>Cancel</button></div>
  </form>;
}

function AddField({ link, c, collections, onRead, after }: About & { collections: Collection[] }) {
  const { ready = [] } = c, [name, setName] = useState(''), [holds, setHolds] = useState('text'), [chosen, setChosen] = useState<string | null>(null), [round, setRound] = useState(0), summary = useFocusAfter<HTMLElement>(round);
  const [type, target] = holds.split(':') as ['text' | 'long-text' | 'date' | 'choice', string | undefined], places = ready.filter(r => r.type === type);
  // A place is used up for good, so it is offered by itself only to a field with its name.
  const place = places.some(r => r.id === chosen) || chosen === '' ? chosen! : places.find(r => lower(r.label) === lower(name.trim()))?.id ?? '';
  const { busy, wrong, send, note } = useChange({ link, onRead }, async (_, change) => {
    setRound(n => n + 1); setName(''); setHolds('text'); setChosen(null);
    await after(`${change.label} is now a field of ${lower(c.plural)}.`);
  });
  return <details key={round}><summary ref={summary}>Add a field to {lower(c.plural)}</summary>
    <form className="wb-create" onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget), help = String(form.get('help')).trim();
      void send({ make: 'field', collection: c.id, base: c.revision!, label: name.trim(), ...(help ? { help } : {}), type, ...(target ? { target } : {}), ...(place ? { ready: place } : {}), shared: form.get('who') === 'everyone' });
    }}>
      <Text label="Name of the field" value={name} onChange={e => setName(e.currentTarget.value)} {...wrong('label')} />
      <Text name="help" label="A line of help under it, if it needs one" {...wrong('help')} />
      <label>What it holds<select value={holds} onChange={e => { setHolds(e.currentTarget.value); setChosen(null); }}>
        {(['text', 'long-text', 'date'] as const).map(t => <option key={t} value={t}>{HOLDS[t]}</option>)}
        {collections.map(t => <option key={t.id} value={`choice:${t.id}`}>A link to {lower(t.plural)}</option>)}
      </select></label>
      {c.main && (places.length ? <label>Where the page shows it<select value={place} onChange={e => setChosen(e.currentTarget.value)}><option value="">Nowhere yet</option>{places.map(r => <option key={r.id} value={r.id}>As “{r.label}”</option>)}</select><small>The page has one place for each of these. The field that gets it keeps it.</small></label>
        : <p>The page design has no place for this, so visitors won’t see it. A developer can add one.</p>)}
      <label>Who gets it<select name="who"><option value="everyone">Everyone who can see what {a(c.label)} is called</option><option value="owners">Only owners</option></select></label>
      <p>What it holds can’t be changed afterwards, and a field can’t be removed yet. Its name can change.</p>
      {note}
      <button className="wb-button" data-main aria-disabled={busy}>{busy ? 'Adding…' : 'Add the field'}</button>
    </form></details>;
}

function NewCollection({ link, main, onRead, after }: Asking & { main: Collection | undefined; after(said: string): Promise<void> }) {
  const [one, setOne] = useState(''), [several, setSeveral] = useState<string | null>(null), [seenBy, setSeenBy] = useState<'everyone' | 'owners'>('everyone'), [keptBy, setKeptBy] = useState<'creators' | 'owners'>('creators'), [round, setRound] = useState(0), first = useFocusAfter<HTMLInputElement>(round);
  const { busy, wrong, send, note } = useChange({ link, onRead }, async (_, change) => {
    setOne(''); setSeveral(null); setSeenBy('everyone'); setKeptBy('creators'); setRound(n => n + 1);
    if (change.make === 'collection') await after(`${change.plural} is on the left now. To use ${lower(change.plural)} elsewhere, add a field that links to them.`);
  });
  return <form key={round} className="wb-create" onSubmit={e => {
    e.preventDefault();
    const nameLabel = String(new FormData(e.currentTarget).get('nameLabel')).trim();
    void send({ make: 'collection', label: one.trim(), plural: (several ?? (one.trim() && `${one.trim()}s`)).trim(), nameLabel, seenBy, keptBy: seenBy === 'owners' ? 'owners' : keptBy });
  }}><h2>New collection</h2>
    <p>For something this site has several of, that entries can share. An artist with a name is one example.</p>
    <Text ref={first} label="What one is called" value={one} onChange={e => setOne(e.currentTarget.value)} {...wrong('label')} hint="Such as Artist" />
    <Text label="What several are called" value={several ?? (one.trim() && `${one.trim()}s`)} onChange={e => setSeveral(e.currentTarget.value)} {...wrong('plural')} />
    <Text name="nameLabel" label="What its first field is called" defaultValue="Name" {...wrong('nameLabel')} />
    <label>Who can see and choose them<select value={seenBy} onChange={e => setSeenBy(e.currentTarget.value as typeof seenBy)}>
      <option value="everyone">Everyone who can see {main ? a(main.label) : 'the site’s entries'}</option><option value="owners">Only owners</option></select></label>
    <label>Who can add and correct them<select value={seenBy === 'owners' ? 'owners' : keptBy} disabled={seenBy === 'owners'} onChange={e => setKeptBy(e.currentTarget.value as typeof keptBy)}>
      <option value="creators">Everyone who can create {main ? lower(main.plural) : 'entries'}</option><option value="owners">Only owners</option></select></label>
    <p>Someone who can’t see one can’t approve a page that has it. These two choices can’t be changed yet.</p>
    {note}
    <button className="wb-button" data-main aria-disabled={busy}>{busy ? 'Making it…' : 'Make the collection'}</button>
  </form>;
}
