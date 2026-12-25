import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, Icon, Said, Words, type IconName } from '../src/index.ts';
import type { Changed, Collection, CollectionField, Connection, StructureChange } from './connection.ts';
import { a, lower } from './words.ts';

/** What a field can hold, in the order they are offered. A picture can’t be added here yet. */
export const HOLDS = {
  text: { label: 'One line of text', help: 'A name, place or price.', icon: 'text' },
  'long-text': { label: 'Longer text', help: 'Sentences and paragraphs.', icon: 'lines' },
  date: { label: 'A date', help: 'One day, from a calendar.', icon: 'calendar' },
  choice: { label: 'A link', help: 'An entry of a collection.', icon: 'link' },
  image: { label: 'A picture', help: 'One picture, with a description of its own.', icon: 'picture' },
} as const satisfies { [type: string]: { label: string; help: string; icon: IconName } };
export const holdsOf = (f: Pick<CollectionField, 'type'>) => HOLDS[f.type as keyof typeof HOLDS] ?? HOLDS.text;

/** One change someone asked to make, in a window of its own. What was typed in it stays while the screen does, also when it is closed. */
export type Asked = { key: string } & ({ what: 'collection' } | { what: 'field'; collection: string; /** The collection it should link to. */ target?: string } | { what: 'names'; collection: string } | { what: 'field-words'; collection: string; field: string });
interface Host {
  link: Pick<Connection, 'change'>; collections: Collection[]; onRead(): Promise<unknown>;
  open: boolean; onOpen(open: boolean): void;
  /** It was closed on a change that may have been done. Null once it is open again. */
  onUnsure(title: string | null): void;
  /** It is done, and read. The window is gone by then. */
  onDone(said: string, made?: string): void;
}
const STALE = 'Someone changed this meanwhile, so nothing was done.';
type Saved = Extract<Changed, { status: 'saved' }>;

/** One change at a time. After no clear answer the same request can be sent again, and only that one. */
function useChange({ link, onRead, onOpen, onDone }: Host, says: (change: StructureChange) => string, /** What a colleague made of the words meanwhile, once those have been read. */ meanwhile = () => '', /** Takes what is there now as seen. */ look = async () => {}) {
  const [busy, setBusy] = useState(false), [issues, setIssues] = useState<{ [part: string]: string }>({}), [problem, setProblem] = useState('');
  const [open, setOpen] = useState<{ operationId: string; change: StructureChange } | null>(null), here = useRef(true), saidId = useId();
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const send = async (change: StructureChange) => {
    if (busy) return;
    const asked = open && JSON.stringify(open.change) === JSON.stringify(change) ? open : { operationId: crypto.randomUUID(), change };
    setBusy(true); setIssues({}); setProblem('');
    const said = await link.change(asked.operationId, change).catch(() => null); // Null when the session ended, which has its own screen.
    if (!said) return;
    if (!here.current) return void onRead(); // They went on meanwhile, and the list beside the next screen should have it.
    setOpen(said.status === 'unknown' ? asked : null);
    if (said.status === 'saved') { onOpen(false); await onRead(); return onDone(says(change), change.make === 'collection' ? (said as Saved).collection : undefined); }
    if (said.status === 'stale') { await onRead(); await look(); }
    if (!here.current) return;
    setBusy(false);
    if (said.status === 'invalid') { setIssues(said.issues); if (!Object.keys(said.issues).length) setProblem('That wasn’t accepted. Check it and try again.'); }
    else if (said.status === 'stale') setProblem(STALE);
    else if (said.status === 'denied') setProblem('You can’t change this now. Nothing was done.');
    else if (said.status === 'mismatch') setProblem('That wasn’t accepted. Try again.');
  };
  const said = <Said id={saidId}>{open ? <>No clear answer came back, so this may or may not have been done. Trying again can’t do it twice.{' '}
    <button type="button" className="wb-link" aria-disabled={busy} onClick={() => void send(open.change)}><Words of={['Try again', 'Trying again…']} show={busy ? 1 : 0} /></button></> : problem === STALE ? `${STALE} ${meanwhile() || 'Look at it again, then repeat what you wanted.'}` : problem || Object.values(issues).join(' ')}</Said>;
  /** For an input: marks it, and points at the words, where this part of the change was refused. */
  const wrong = (part: string) => issues[part] ? { 'aria-invalid': true, about: saidId } : {};
  return { busy, wrong, send, said, clear: () => { setIssues({}); setProblem(''); }, unsure: !!open };
}

function Ask({ host, change, title, detail, does, doing, long, onSubmit, children }: { host: Host; change: ReturnType<typeof useChange>; title: string; detail?: string; does: string; doing: string; /** Its buttons stay in sight on a small screen. */ long?: boolean; onSubmit(): void; children: React.ReactNode }) {
  const shut = () => { change.clear(); host.onOpen(false); if (change.unsure) host.onUnsure(title); };
  useEffect(() => { if (host.open) host.onUnsure(null); }, [host.open]);
  if (!host.open) return null;
  const foot = <>{change.said}<div className="wb-actions"><button type="button" className="wb-button" aria-disabled={change.busy} onClick={() => { if (!change.busy) shut(); }}>Cancel</button><button className="wb-button" data-main="" aria-disabled={change.busy}><Words of={[does, doing]} show={change.busy ? 1 : 0} /></button></div></>;
  return <Dialog title={title} detail={detail} busy={change.busy} onClose={shut}><form className="wb-create" onSubmit={e => { e.preventDefault(); onSubmit(); }}>{children}{long ? <div className="wb-stay">{foot}</div> : foot}</form></Dialog>;
}

function Text({ label, about, hint, ...more }: { label: string; about?: string; hint?: string } & React.ComponentProps<'input'>) {
  const id = useId();
  return <label>{label}<input autoComplete="off" aria-describedby={[about, hint && id].filter(Boolean).join(' ') || undefined} {...more} />{hint && <small id={id}>{hint}</small>}</label>;
}

/** The window of one request. It stays, unseen, while it is closed. */
export function StructureForm({ asked, ...host }: Host & { asked: Asked }) {
  const c = 'collection' in asked ? host.collections.find(c => c.id === asked.collection) : undefined;
  if (asked.what === 'collection') return <NewCollection {...host} />;
  if (!c) return null;
  if (asked.what === 'field') return <AddField {...host} c={c} target={asked.target} />;
  const f = asked.what === 'field-words' ? c.fields.find(f => f.id === asked.field) : undefined;
  return asked.what === 'names' ? <Names {...host} c={c} /> : f ? <FieldWords {...host} c={c} f={f} /> : null;
}

/**
 * Words that are there already, for someone to correct. What they don’t touch follows the server. `base` is the revision to send:
 * the newest, unless a colleague changed the very words that are being typed over. Then it is the one those were read in, so the
 * server refuses once, and `theirs` says what they are now.
 */
function useWords<K extends string>(there: { [part in K]: string }, revision: number) {
  const [typed, setTyped] = useState<{ [part in K]?: string }>({}), [from, setFrom] = useState<{ [part in K]?: { words: string; revision: number } }>({}), [theirs, setTheirs] = useState<string[]>([]);
  /** Those a colleague changed under what is typed here. Not if both made the same of it. */
  const changed = (there: { [part in K]: string }) => (Object.keys(typed) as K[]).filter(part => there[part] !== from[part]!.words && there[part] !== typed[part]!.trim()), over = changed(there), now = useRef({ there, revision }); now.current = { there, revision };
  return { of: (part: K) => typed[part] ?? there[part], touched: (part: K) => typed[part] !== undefined, base: over.length ? Math.min(...over.map(part => from[part]!.revision)) : revision,
    type: (part: K, words: string) => { if (typed[part] === undefined) setFrom(was => ({ ...was, [part]: { words: there[part], revision } })); setTyped(was => ({ ...was, [part]: words })); },
    /** For a refusal: from here on they have seen what is there. What they began to type while it was asked keeps its own. */
    look: async () => { await new Promise(ok => setTimeout(ok)); const is = now.current; setTheirs(changed(is.there).map(part => is.there[part])); setFrom(was => ({ ...was, ...Object.fromEntries(Object.keys(typed).map(part => [part, { words: is.there[part as K], revision: is.revision }])) as typeof from })); },
    theirs: () => theirs.length ? `It says ${theirs.map(words => words ? `“${words}”` : 'nothing').join(' and ')} now. Save again to put your words in its place.` : '' };
}

function Names({ c, ...host }: Host & { c: Collection }) {
  const words = useWords({ label: c.label, plural: c.plural }, c.revision!), change = useChange(host, now => `${c.plural} are now called ${(now as { plural: string }).plural}.`, words.theirs, words.look);
  return <Ask {...{ host, change }} title={`Rename ${lower(c.plural)}`} detail="Only the names change. Everything that uses them stays as it is." does="Save the names" doing="Saving…" onSubmit={() =>
    void change.send({ make: 'label', collection: c.id, base: words.base, label: words.of('label').trim(), plural: words.of('plural').trim() })}>
    <Text label="What one is called" value={words.of('label')} onChange={e => words.type('label', e.currentTarget.value)} {...change.wrong('label')} autoFocus />
    <Text label="What several are called" value={words.of('plural')} onChange={e => words.type('plural', e.currentTarget.value)} {...change.wrong('plural')} /></Ask>;
}

const HELP = { label: 'A line of help', hint: 'Shown beside the field to whoever fills it in. You can leave it empty.' };
function FieldWords({ c, f, ...host }: Host & { c: Collection; f: CollectionField }) {
  const words = useWords({ label: f.label, help: f.help ?? '' }, c.revision!), change = useChange(host, now => now.make === 'label' && now.label !== f.label ? `${f.label} is now called ${now.label}.` : `The help of ${f.label} is saved.`, words.theirs, words.look);
  return <Ask {...{ host, change }} title={`Change ${f.label}`} detail="Only the words change. What is written in it stays as it is." does="Save the words" doing="Saving…" onSubmit={() =>
    void change.send({ make: 'label', collection: c.id, base: words.base, field: f.id, label: words.of('label').trim(), ...(words.touched('help') ? { help: words.of('help').trim() } : {}) })}>
    <Text label="Name of the field" value={words.of('label')} onChange={e => words.type('label', e.currentTarget.value)} {...change.wrong('label')} autoFocus />
    <Text {...HELP} value={words.of('help')} onChange={e => words.type('help', e.currentTarget.value)} {...change.wrong('help')} /></Ask>;
}

function AddField({ c, target: wanted, ...host }: Host & { c: Collection; target: string | undefined }) {
  const { collections } = host, main = collections.find(c => c.main), { ready = [] } = c, name_ = c.fields.find(f => f.id === c.nameField);
  const [name, setName] = useState(''), [help, setHelp] = useState(''), [type, setType] = useState<'text' | 'long-text' | 'date' | 'choice'>(wanted ? 'choice' : 'text'), [to, setTo] = useState(wanted ?? collections.find(x => x.id !== c.id)?.id ?? c.id), [chosen, setChosen] = useState<string | null>(null), [who, setWho] = useState<'everyone' | 'owners'>('everyone');
  const places = ready.filter(r => r.type === type), id = useId();
  // A place is used up for good, so it is offered by itself only to a field with its name.
  const place = places.some(r => r.id === chosen) || chosen === '' ? chosen! : places.find(r => lower(r.label) === lower(name.trim()))?.id ?? '';
  const change = useChange(host, now => `${'label' in now ? now.label : 'It'} is now a field of ${lower(c.plural)}.`), { wrong } = change;
  return <Ask {...{ host, change }} long title={`Add a field to ${lower(c.plural)}`} detail="A field can’t be removed yet. Its name, its help and its place in the order can be changed." does="Add the field" doing="Adding…" onSubmit={() =>
    void change.send({ make: 'field', collection: c.id, base: c.revision!, label: name.trim(), ...(help.trim() ? { help: help.trim() } : {}), type, ...(type === 'choice' ? { target: to } : {}), ...(place ? { ready: place } : {}), shared: who === 'everyone' })}>
    <Text label="Name of the field" value={name} onChange={e => setName(e.currentTarget.value)} {...wrong('label')} autoFocus />
    <fieldset className="wb-holds"><legend>What it holds <small>You can’t change this later.</small></legend>
      {(['text', 'long-text', 'date', 'choice'] as const).map(t => <label key={t} className="wb-pick"><input type="radio" name={id} value={t} checked={type === t} aria-describedby={`${id}-${t}`} aria-label={HOLDS[t].label} onChange={() => { setType(t); setChosen(null); }} />
        <span><b>{HOLDS[t].label}</b><small id={`${id}-${t}`}>{HOLDS[t].help}</small></span><Icon name={HOLDS[t].icon} /></label>)}<small>A picture field comes only with the site’s project.</small></fieldset>
    {type === 'choice' && <label>What it links to<select value={to} onChange={e => setTo(e.currentTarget.value)}>{collections.map(t => <option key={t.id} value={t.id}>{t.plural}</option>)}</select></label>}
    {c.main ? <label>Where the page shows it<select value={place} disabled={!places.length} onChange={e => setChosen(e.currentTarget.value)}><option value="">Nowhere yet</option>{places.map(r => <option key={r.id} value={r.id}>As “{r.label}”</option>)}</select>
      <small className="wb-two">{places.length ? 'The page has one place for each of these. The field that gets it keeps it.' : 'The page design has no place for this, so visitors won’t see it. A developer can add one.'}</small></label>
      : <p>Visitors won’t see it. Only {a(c.label)}’s {lower(name_?.label ?? 'name')} goes to the site{main ? `, where ${lower(main.plural)} link to it` : ''}.</p>}
    <label>Who gets it<select value={who} onChange={e => setWho(e.currentTarget.value as typeof who)}><option value="everyone">Everyone who can see {a(c.label)}</option><option value="owners">Only owners</option></select><small>You can’t change this later.</small></label>
    <Text {...HELP} value={help} onChange={e => setHelp(e.currentTarget.value)} {...wrong('help')} /></Ask>;
}

function NewCollection(host: Host) {
  const main = host.collections.find(c => c.main);
  const [one, setOne] = useState(''), [several, setSeveral] = useState<string | null>(null), [nameLabel, setNameLabel] = useState('Name'), [seenBy, setSeenBy] = useState<'everyone' | 'owners'>('everyone'), [keptBy, setKeptBy] = useState<'creators' | 'owners'>('creators');
  const change = useChange(host, now => `${'plural' in now ? now.plural : 'It'} is made, and is under Content back at the site. Add the fields that each one needs.`), { wrong } = change, id = useId();
  const plural = (several ?? (one.trim() && `${one.trim()}s`)).trim();
  return <Ask {...{ host, change }} long title="New collection" detail={`For something this site has several of, such as artists or venues. They get no pages of their own. Visitors see one’s name where ${main ? a(main.label) : 'a page'} links to it. A collection can’t be removed yet.`} does="Make the collection" doing="Making it…" onSubmit={() =>
    void change.send({ make: 'collection', label: one.trim(), plural, nameLabel: nameLabel.trim(), seenBy, keptBy: seenBy === 'owners' ? 'owners' : keptBy })}>
    <Text label="What one is called" value={one} onChange={e => setOne(e.currentTarget.value)} {...wrong('label')} hint="Such as Artist" autoFocus />
    <Text label="What several are called" value={several ?? (one.trim() && `${one.trim()}s`)} onChange={e => setSeveral(e.currentTarget.value)} {...wrong('plural')} />
    <Text label="What its first field is called" value={nameLabel} onChange={e => setNameLabel(e.currentTarget.value)} {...wrong('nameLabel')} hint="The name of each one goes here. The site can show it." />
    <fieldset className="wb-who"><legend>Who can use them <small id={id}>You can’t change this later. Someone who can’t see one can’t approve a page that has it.</small></legend>
    <label>Who can see and choose them<select value={seenBy} aria-describedby={id} onChange={e => setSeenBy(e.currentTarget.value as typeof seenBy)}>
      <option value="everyone">Everyone who can see {main ? a(main.label) : 'the site’s entries'}</option><option value="owners">Only owners</option></select></label>
    <label>Who can add and correct them<select value={seenBy === 'owners' ? 'owners' : keptBy} disabled={seenBy === 'owners'} aria-describedby={id} onChange={e => setKeptBy(e.currentTarget.value as typeof keptBy)}>
      <option value="creators">Everyone who can create {main ? lower(main.plural) : 'entries'}</option><option value="owners">Only owners</option></select></label></fieldset></Ask>;
}
