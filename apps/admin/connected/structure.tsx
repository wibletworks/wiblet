import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, Icon, Notice, Notices, PageHead, Said, Words } from '../src/index.ts';
import type { Changed, Collection, CollectionField, Connection, Structure, StructureChange } from './connection.ts';
import { a, lower } from './words.ts';

const HOLDS = { text: 'One line of text', 'long-text': 'Longer text', date: 'A date', choice: 'A link', image: 'A picture' } as const;

/** The site’s collections and their fields, for an owner. The server decides every change. This only asks. */
export function StructureScreen({ link, structure, onRead }: { link: Pick<Connection, 'change'>; structure: Structure; onRead(): Promise<unknown> }) {
  // Nobody made the site’s own pages, menus and settings as a collection, and their fields come from its design.
  const collections = structure.collections.filter(c => !c.part), main = collections.find(c => c.main), called = (id: string | undefined) => collections.find(c => c.id === id)?.plural;
  const [done, setDone] = useState(''), [unsure, setUnsure] = useState<{ id: string; title: string; reopen(): void }[]>([]);
  const onUnsure: Asking['onUnsure'] = (id, title, reopen) => setUnsure(was => [...(reopen ? [{ id, title, reopen }] : []), ...was.filter(u => u.id !== id)]);
  const after = async (said: string) => { await onRead(); setDone(said); };
  return <><PageHead title="Collections and fields" actions={<NewCollection {...{ link, main, onRead, after, onUnsure }} />} /><div className="wb-body"><div className="wb-column wb-structure">
    <p>What this site keeps, and the fields of each. A change here is there for everyone within a few seconds. It changes no text or picture, and visitors see nothing new until a release.</p>
    {collections.map(c => <section key={c.id} aria-labelledby={`wb-in-${c.id}`}>
      <header><h2 id={`wb-in-${c.id}`}>{c.plural}</h2>{c.owner === 'site' && <Rename {...{ link, c, onRead, after, onUnsure }} />}<AddField {...{ link, c, collections, onRead, after, onUnsure }} /></header>
      <p>{c.owner === 'project' ? 'From the site’s project, which has its pages.' : `Made here. ${c.seenBy === 'owners' ? 'Only owners can see and choose them.' : `Everyone who can see ${main ? a(main.label) : 'the site’s entries'} can choose them.`} ${c.keptBy === 'owners' ? 'Only owners can add and correct them.' : `Everyone who can create ${main ? lower(main.plural) : 'entries'} can add and correct them.`}`}</p>
      <ul className="wb-card">{c.fields.map(f => <li key={f.id}><Field {...{ link, c, f, onRead, after, onUnsure }} holds={f.type === 'choice' && f.target ? `A link to ${lower(called(f.target) ?? 'something else')}` : HOLDS[f.type as keyof typeof HOLDS]} /></li>)}</ul>
    </section>)}
  </div></div><Notices done={done} onClose={() => setDone('')}>{unsure.map(u => <Notice key={u.id} actions={<button type="button" className="wb-button" onClick={u.reopen}>Open it again</button>}>
    No clear answer came back, so “{u.title}” may or may not have been done.</Notice>)}</Notices></>;
}

type Asking = { link: Pick<Connection, 'change'>; onRead(): Promise<unknown>; /** A window was closed on a change that may have been done. Null once it is open again. */ onUnsure(id: string, title: string, reopen: (() => void) | null): void };
type About = Asking & { c: Collection; after(said: string): Promise<void> };

/** One change at a time. After no clear answer the same request can be sent again, and only that one. */
function useChange({ link, onRead }: Pick<Asking, 'link' | 'onRead'>, onDone: (said: Extract<Changed, { status: 'saved' }>, change: StructureChange) => Promise<void>) {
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
  /** What opens its window. */
  const opener = useRef<HTMLButtonElement>(null);
  const saidId = useId(), clear = () => { setIssues({}); setProblem(''); };
  const said = <Said id={saidId}>{open ? <>No clear answer came back, so this may or may not have been done. Trying again can’t do it twice.{' '}
    <button type="button" className="wb-link" aria-disabled={busy} onClick={() => void send(open.change)}><Words of={['Try again', 'Trying again…']} show={busy ? 1 : 0} /></button></> : problem || Object.values(issues).join(' ')}</Said>;
  /** For an input: marks it, and points at the words, where this part of the change was refused. */
  const wrong = (part: string) => issues[part] ? { 'aria-invalid': true, about: saidId } : {};
  return { busy, wrong, send, said, clear, unsure: !!open, id: saidId, opener };
}

/** One change, asked for in a window of its own. What was typed stays while the screen does, also when the window is closed. */
function Ask({ title, detail, does, doing, change, onSubmit, onOpen, onUnsure, children }: Pick<Asking, 'onUnsure'> & { title: string; detail?: string; does: string; doing: string; change: ReturnType<typeof useChange>; onSubmit(): void; onOpen(open: boolean): void; children: React.ReactNode }) {
  // From a notice, which goes as the window opens, the keyboard comes back to the window’s own button.
  const shut = () => { change.clear(); onOpen(false); if (change.unsure) onUnsure(change.id, title, () => { change.opener.current?.focus(); onOpen(true); }); };
  useEffect(() => onUnsure(change.id, title, null), []);
  return <Dialog title={title} detail={detail} busy={change.busy} onClose={shut}><form className="wb-create" onSubmit={e => { e.preventDefault(); onSubmit(); }}>{children}
    {change.said}<div className="wb-actions"><button type="button" className="wb-button" aria-disabled={change.busy} onClick={() => { if (!change.busy) shut(); }}>Cancel</button><button className="wb-button" data-main="" aria-disabled={change.busy}><Words of={[does, doing]} show={change.busy ? 1 : 0} /></button></div></form></Dialog>;
}

function Text({ label, about, hint, ...more }: { label: string; about?: string; hint?: string } & React.ComponentProps<'input'>) {
  const id = useId();
  return <label>{label}<input autoComplete="off" aria-describedby={[about, hint && id].filter(Boolean).join(' ') || undefined} {...more} />{hint && <small id={id}>{hint}</small>}</label>;
}

function Field({ link, c, f, holds, onRead, after, onUnsure }: About & { f: CollectionField; holds: string }) {
  return <><div><strong>{f.label}</strong><span>{holds}{f.shared === false && '. Only owners get it'}. ID <code>{f.id}</code></span></div>
    {f.owner === 'site' ? <Rename {...{ link, c, f, onRead, after, onUnsure }} /> : <span>From the project</span>}</>;
}

function Rename({ link, c, f, onRead, after, onUnsure }: About & { f?: CollectionField }) {
  const was = f ?? c, [open, setOpen] = useState(false), [label, setLabel] = useState<string | null>(null), [plural, setPlural] = useState<string | null>(null);
  const change = useChange({ link, onRead }, async (_, now) => { setOpen(false); setLabel(null); setPlural(null); await after(`${was.label} is now called ${now.label}.`); });
  // A field often has the name of the collection it links to, and most collections have a Name.
  const does = f ? `Rename the field ${f.label} of ${lower(c.plural)}` : `Rename ${c.label}`;
  return <><button ref={change.opener} type="button" className="wb-button" data-quiet="" aria-label={does} onClick={() => setOpen(true)}>{f ? 'Rename' : does}</button>
    {open && <Ask title={does} detail="Only the name changes. Everything that uses it stays as it is." does="Save the name" doing="Saving…" {...{ change, onUnsure }} onOpen={setOpen} onSubmit={() =>
      void change.send({ make: 'label', collection: c.id, base: c.revision!, label: (label ?? was.label).trim(), ...(f ? { field: f.id } : { plural: (plural ?? c.plural).trim() }) })}>
      <Text label={f ? 'New name' : 'What one is called'} value={label ?? was.label} onChange={e => setLabel(e.currentTarget.value)} {...change.wrong('label')} autoFocus />
      {!f && <Text label="What several are called" value={plural ?? c.plural} onChange={e => setPlural(e.currentTarget.value)} {...change.wrong('plural')} />}</Ask>}</>;
}

function AddField({ link, c, collections, onRead, after, onUnsure }: About & { collections: Collection[] }) {
  const { ready = [] } = c, [open, setOpen] = useState(false), [name, setName] = useState(''), [help, setHelp] = useState(''), [holds, setHolds] = useState('text'), [chosen, setChosen] = useState<string | null>(null), [who, setWho] = useState<'everyone' | 'owners'>('everyone');
  const [type, target] = holds.split(':') as ['text' | 'long-text' | 'date' | 'choice', string | undefined], places = ready.filter(r => r.type === type);
  // A place is used up for good, so it is offered by itself only to a field with its name.
  const place = places.some(r => r.id === chosen) || chosen === '' ? chosen! : places.find(r => lower(r.label) === lower(name.trim()))?.id ?? '';
  const change = useChange({ link, onRead }, async (_, now) => {
    setOpen(false); setName(''); setHelp(''); setHolds('text'); setChosen(null); setWho('everyone');
    await after(`${now.label} is now a field of ${lower(c.plural)}.`);
  }), { wrong } = change, does = `Add a field to ${lower(c.plural)}`;
  return <><button ref={change.opener} type="button" className="wb-button" onClick={() => setOpen(true)}>{does}</button>
    {open && <Ask title={does} detail="What it holds can’t be changed afterwards, and a field can’t be removed yet. Its name can change." does="Add the field" doing="Adding…" {...{ change, onUnsure }} onOpen={setOpen} onSubmit={() =>
      void change.send({ make: 'field', collection: c.id, base: c.revision!, label: name.trim(), ...(help.trim() ? { help: help.trim() } : {}), type, ...(target ? { target } : {}), ...(place ? { ready: place } : {}), shared: who === 'everyone' })}>
      <Text label="Name of the field" value={name} onChange={e => setName(e.currentTarget.value)} {...wrong('label')} autoFocus />
      <Text label="A line of help under it, if it needs one" value={help} onChange={e => setHelp(e.currentTarget.value)} {...wrong('help')} />
      <label>What it holds<select value={holds} onChange={e => { setHolds(e.currentTarget.value); setChosen(null); }}>
        {(['text', 'long-text', 'date'] as const).map(t => <option key={t} value={t}>{HOLDS[t]}</option>)}
        {collections.map(t => <option key={t.id} value={`choice:${t.id}`}>A link to {lower(t.plural)}</option>)}
      </select></label>
      {c.main && <label>Where the page shows it<select value={place} disabled={!places.length} onChange={e => setChosen(e.currentTarget.value)}><option value="">Nowhere yet</option>{places.map(r => <option key={r.id} value={r.id}>As “{r.label}”</option>)}</select>
        <small className="wb-two">{places.length ? 'The page has one place for each of these. The field that gets it keeps it.' : 'The page design has no place for this, so visitors won’t see it. A developer can add one.'}</small></label>}
      <label>Who gets it<select value={who} onChange={e => setWho(e.currentTarget.value as typeof who)}><option value="everyone">Everyone who can see what {a(c.label)} is called</option><option value="owners">Only owners</option></select></label></Ask>}</>;
}

function NewCollection({ link, main, onRead, after, onUnsure }: Asking & { main: Collection | undefined; after(said: string): Promise<void> }) {
  const [open, setOpen] = useState(false), [one, setOne] = useState(''), [several, setSeveral] = useState<string | null>(null), [nameLabel, setNameLabel] = useState('Name'), [seenBy, setSeenBy] = useState<'everyone' | 'owners'>('everyone'), [keptBy, setKeptBy] = useState<'creators' | 'owners'>('creators');
  const change = useChange({ link, onRead }, async (_, now) => {
    setOpen(false); setOne(''); setSeveral(null); setNameLabel('Name'); setSeenBy('everyone'); setKeptBy('creators');
    if (now.make === 'collection') await after(`${now.plural} is under Content now, back at the site. To use ${lower(now.plural)} elsewhere, add a field that links to them.`);
  }), { wrong } = change;
  return <><button ref={change.opener} type="button" className="wb-button" data-main="" aria-label="New collection" onClick={() => setOpen(true)}><Icon name="add" /><span>New<span className="wb-wide"> collection</span></span></button>
    {open && <Ask title="New collection" detail="For something this site has several of, that entries can share. An artist with a name is one example." does="Make the collection" doing="Making it…" {...{ change, onUnsure }} onOpen={setOpen} onSubmit={() =>
      void change.send({ make: 'collection', label: one.trim(), plural: (several ?? (one.trim() && `${one.trim()}s`)).trim(), nameLabel: nameLabel.trim(), seenBy, keptBy: seenBy === 'owners' ? 'owners' : keptBy })}>
      <Text label="What one is called" value={one} onChange={e => setOne(e.currentTarget.value)} {...wrong('label')} hint="Such as Artist" autoFocus />
      <Text label="What several are called" value={several ?? (one.trim() && `${one.trim()}s`)} onChange={e => setSeveral(e.currentTarget.value)} {...wrong('plural')} />
      <Text label="What its first field is called" value={nameLabel} onChange={e => setNameLabel(e.currentTarget.value)} {...wrong('nameLabel')} />
      <label>Who can see and choose them<select value={seenBy} onChange={e => setSeenBy(e.currentTarget.value as typeof seenBy)}>
        <option value="everyone">Everyone who can see {main ? a(main.label) : 'the site’s entries'}</option><option value="owners">Only owners</option></select></label>
      <label>Who can add and correct them<select value={seenBy === 'owners' ? 'owners' : keptBy} disabled={seenBy === 'owners'} onChange={e => setKeptBy(e.currentTarget.value as typeof keptBy)}>
        <option value="creators">Everyone who can create {main ? lower(main.plural) : 'entries'}</option><option value="owners">Only owners</option></select>
        <small>Someone who can’t see one can’t approve a page that has it. These two choices can’t be changed yet.</small></label></Ask>}</>;
}
