import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, Icon, Row, Rows, Said, Words, type IconName, type Json } from '../src/index.ts';
import type { DrawnCollection, DrawnField } from '../src/contracts.ts';
import type { StillServed } from '../src/release-contracts.ts';
import type { AskedField, AwayField, Changed, Collection, CollectionField, Connection, SiteContent, Structure, StructureChange } from './connection.ts';
import { inOrder } from './places.ts';
import { a, and, lower, several } from './words.ts';

/** What a field can hold, in the order they are offered. */
export const HOLDS = {
  text: { label: 'One line of text', help: 'A name, place or price.', icon: 'text' },
  'long-text': { label: 'Longer text', help: 'Sentences and paragraphs.', icon: 'lines' },
  date: { label: 'A date', help: 'One day, from a calendar.', icon: 'calendar' },
  choice: { label: 'A link', help: 'An entry of a collection.', icon: 'link' },
  document: { label: 'A document', help: 'A PDF or another file.', icon: 'document' },
  video: { label: 'A film', help: 'One on YouTube or Vimeo.', icon: 'film' },
  image: { label: 'A picture', help: 'One picture, with a description of its own.', icon: 'picture' },
} as const satisfies { [type: string]: { label: string; help: string; icon: IconName } };
export const filled = (v: Json | undefined) => v !== null && v !== undefined && v !== '' && !(typeof v === 'object' && !Array.isArray(v) && ('asset' in v && !v.asset || 'file' in v && !v.file));
export const holdsOf = (f: Pick<CollectionField, 'type'>) => HOLDS[f.type as keyof typeof HOLDS] ?? HOLDS.text;

/** One change someone asked to make, in a window of its own. What was typed in it stays while the screen does, also when it is closed. */
export type Asked = { key: string } & ({ what: 'collection'; /** The one that the site’s code asks for, by its ID there. */ drawn?: string } | { what: 'asked'; collection: string } | { what: 'field'; collection: string; /** The collection it should link to. */ target?: string } | { what: 'names'; collection: string } | { what: 'field-words'; collection: string; field: string } | { what: 'away' | 'back'; collection: string; /** Left out for the whole collection. */ field?: string });
interface Host {
  link: Pick<Connection, 'change'>; collections: Collection[]; /** What the site’s code asks for of collections made here. */ draws?: DrawnCollection[] | undefined; /** All of it, with what was put away. */ structure: Structure; onRead(): Promise<unknown>;
  /** What visitors have of something, which is told before it is put away. */
  shown: Shown; count(c: Collection): number | undefined; content?: SiteContent | null | undefined;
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

function Ask({ host, change, title, detail, does, doing, long, wait, onSubmit, children }: { host: Host; change: ReturnType<typeof useChange>; title: string; detail?: string; does: string; doing: string; /** Its buttons stay in sight on a small screen. */ long?: boolean; /** Something they should know first is still being read. */ wait?: boolean; onSubmit(): void; children: React.ReactNode }) {
  const shut = () => { change.clear(); host.onOpen(false); if (change.unsure) host.onUnsure(title); };
  useEffect(() => { if (host.open) host.onUnsure(null); }, [host.open]);
  if (!host.open) return null;
  const foot = <>{change.said}<div className="wb-actions"><button type="button" className="wb-button" aria-disabled={change.busy} onClick={() => { if (!change.busy) shut(); }}>Cancel</button><button className="wb-button" data-main="" aria-disabled={change.busy || wait}><Words of={[does, doing]} show={change.busy ? 1 : 0} /></button></div></>;
  return <Dialog title={title} detail={detail} busy={change.busy} onClose={shut}><form className="wb-create" onSubmit={e => { e.preventDefault(); if (!wait) onSubmit(); }}>{children}{long ? <div className="wb-stay">{foot}</div> : foot}</form></Dialog>;
}

function Text({ label, about, hint, ...more }: { label: string; about?: string; hint?: string } & React.ComponentProps<'input'>) {
  const id = useId();
  return <label>{label}<input autoComplete="off" aria-describedby={[about, hint && id].filter(Boolean).join(' ') || undefined} {...more} />{hint && <small id={id}>{hint}</small>}</label>;
}

/** The window of one request. It stays, unseen, while it is closed. */
export function StructureForm({ asked, ...host }: Host & { asked: Asked }) {
  const { structure: { away = [] } } = host, id = 'collection' in asked ? asked.collection : undefined, c = host.collections.find(c => c.id === id), gone = away.find(c => c.id === id);
  if (asked.what === 'collection') {
    const { drawn } = asked, d = host.draws?.find(d => d.id === drawn);
    if (drawn !== undefined && host.structure.collections.concat(away).some(c => c.id === drawn)) return <Over {...host} title="They are here now">There is nothing left to do here.</Over>;
    return drawn !== undefined && !d ? null : <NewCollection {...host} drawn={d} />;
  }
  if (asked.what === 'away' || asked.what === 'back') {
    const whole = c ?? gone, in_ = whole?.fields.find(f => f.id === asked.field), out = whole?.away?.find(f => f.id === asked.field);
    if (!whole || asked.field && !in_ && !out) return null;
    // A colleague did the same meanwhile, or this person did and the answer was lost.
    const isAway = asked.field ? !!gone || !!out : !!gone, name = asked.field ? (in_ ?? out)!.label : whole.plural, are = asked.field ? 'is' : 'are';
    if (isAway === (asked.what === 'away')) return <Over {...host} title={isAway ? `${name} ${are} put away now` : `${name} ${are} back now`}>There is nothing left to do here.</Over>;
    return asked.what === 'away' ? <PutAway {...host} c={whole} f={in_} /> : <BringBack {...host} c={whole} f={out} />;
  }
  if (gone || c && asked.what === 'field-words' && c.away?.some(f => f.id === asked.field)) return <Over {...host} title={`${gone ? gone.plural : c!.away!.find(f => 'field' in asked && f.id === asked.field)!.label} ${gone ? 'were' : 'was'} put away meanwhile`}>Nothing more can be saved here. To change {gone ? 'them' : 'it'}, bring {gone ? 'them' : 'it'} back first.</Over>;
  if (!c) return null;
  if (asked.what === 'asked') return <AddAsked {...host} c={c} />;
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

/** The fields that the site’s code asks for of a collection made here, and that it hasn’t. One that is put away isn’t waited for. */
export const waitedFor = (c: Pick<Collection, 'drawn' | 'fields' | 'away'>): DrawnField[] => c.drawn?.fields.filter(d => ![...c.fields, ...c.away ?? []].some(f => f.id === d.id)) ?? [];
/** Those that can be made now. A link needs what it goes to, which can be the very collection that is being made. */
export const makeable = (fields: DrawnField[], collections: Collection[], itself: string) => fields.filter(f => f.type !== 'choice' || f.target === itself || collections.some(c => c.id === f.target));
/** As the server takes them: with the ID that the code has, and a name that nothing beside them has. Names can be changed later, and IDs can’t. */
export function withNames(fields: DrawnField[], there: string[]): AskedField[] {
  const taken = new Set(there.map(t => t.toLowerCase())), cut = (words: string, most: number) => { const all = [...words.trim()]; return all.length > most ? `${all.slice(0, most - 1).join('').trim()}…` : all.join(''); };
  return fields.map(({ id, label, type, target }) => {
    let name = cut(label, 60); for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${cut(label, 50)} (${n})`;
    taken.add(name.toLowerCase());
    return { id, label: name, type, ...(type === 'choice' ? { target: target! } : {}) };
  });
}
/** What each holds, in words. `draws` has the names of collections that aren’t here yet either. */
export const holdsWhat = (f: DrawnField, all: { id: string; plural: string }[]) => f.type === 'choice' ? `A link to ${lower(all.find(c => c.id === f.target)?.plural ?? f.target ?? 'an entry')}` : holdsOf(f as CollectionField).label;

/** Adds what the code asks for, with the IDs it has there. */
function AddAsked({ c, ...host }: Host & { c: Collection }) {
  const fields = makeable(waitedFor(c), host.collections, c.id), many = fields.length > 1, change = useChange(host, now => { const n = (now as { fields: AskedField[] }).fields; return `${and(n.map(f => f.label))} ${n.length > 1 ? 'are now fields' : 'is now a field'} of ${lower(c.plural)}.`; });
  if (!fields.length) return <Over {...host} title="Nothing is missing here now">{c.plural} have every field that the site’s code asks for and that can be made.</Over>;
  return <Ask {...{ host, change }} title={many ? `Add ${fields.length} fields to ${lower(c.plural)}` : `Add ${fields[0]!.label} to ${lower(c.plural)}`} detail={`The site’s code asks for ${many ? 'them' : 'it'}, so visitors see what is written there once it is published. You can change ${many ? 'their names' : 'its name'} later, but not what ${many ? 'they hold' : 'it holds'}.`} does={many ? 'Add them' : 'Add it'} doing="Adding…" onSubmit={() =>
    void change.send({ make: 'fields', collection: c.id, base: c.revision!, fields: withNames(fields, c.fields.map(f => f.label)) })}><Asks fields={fields} all={host.collections} /></Ask>;
}
const Asks = ({ fields, all }: { fields: DrawnField[]; all: { id: string; plural: string }[] }) => <Rows>{fields.map(f => <Row key={f.id} title={f.label} icon={holdsOf(f as CollectionField).icon} detail={holdsWhat(f, all)} />)}</Rows>;

function AddField({ c, target: wanted, ...host }: Host & { c: Collection; target: string | undefined }) {
  const { collections } = host, main = collections.find(c => c.main), { ready = [] } = c, name_ = c.fields.find(f => f.id === c.nameField), waits = makeable(waitedFor(c), collections, c.id);
  const [name, setName] = useState(''), [help, setHelp] = useState(''), [type, setType] = useState<keyof typeof HOLDS>(wanted ? 'choice' : 'text'), [to, setTo] = useState(wanted ?? collections.find(x => x.id !== c.id)?.id ?? c.id), [chosen, setChosen] = useState<string | null>(null), [who, setWho] = useState<'everyone' | 'owners'>('everyone');
  // What it was to link to can be put away while this window waits. What they chose themselves is never changed without a word.
  const [chose, setChose] = useState(!!wanted), target = collections.some(x => x.id === to) ? to : chose ? '' : collections.find(x => x.id !== c.id)?.id ?? c.id, places = ready.filter(r => r.type === type), id = useId();
  // A place is used up for good, so it is offered by itself only to a field with its name.
  const place = places.some(r => r.id === chosen) || chosen === '' ? chosen! : places.find(r => lower(r.label) === lower(name.trim()))?.id ?? '';
  const change = useChange(host, now => `${'label' in now ? now.label : 'It'} is now a field of ${lower(c.plural)}.`), { wrong } = change;
  return <Ask {...{ host, change }} long wait={type === 'choice' && !target} title={`Add a field to ${lower(c.plural)}`} detail="You can change its name, its help and its place later, or put it away." does="Add the field" doing="Adding…" onSubmit={() =>
    void change.send({ make: 'field', collection: c.id, base: c.revision!, label: name.trim(), ...(help.trim() ? { help: help.trim() } : {}), type, ...(type === 'choice' ? { target } : {}), ...(place ? { ready: place } : {}), shared: who === 'everyone' })}>
    <Text label="Name of the field" value={name} onChange={e => setName(e.currentTarget.value)} {...wrong('label')} autoFocus />
    <fieldset className="wb-holds"><legend>What it holds <small>You can’t change this later.</small></legend>
      {(Object.keys(HOLDS) as (keyof typeof HOLDS)[]).filter(t => t !== 'image' || !c.main).map(t => <label key={t} className="wb-pick"><input type="radio" name={id} value={t} checked={type === t} aria-describedby={`${id}-${t}`} aria-label={HOLDS[t].label} onChange={() => { setType(t); setChosen(null); }} />
        <span><b>{HOLDS[t].label}</b><small id={`${id}-${t}`}>{HOLDS[t].help}</small></span><Icon name={HOLDS[t].icon} /></label>)}{c.main && <small>A picture field here comes only with the site’s project.</small>}</fieldset>
    {type === 'choice' && <label>What it links to<select value={target} onChange={e => { setTo(e.currentTarget.value); setChose(true); }}>{!target && <option value="">Choose one</option>}{collections.map(t => <option key={t.id} value={t.id}>{t.plural}</option>)}</select>{!target && <small role="alert">What was chosen here was put away meanwhile.</small>}</label>}
    {c.main ? <label>Where the page shows it<select value={place} disabled={!places.length} onChange={e => setChosen(e.currentTarget.value)}><option value="">Nowhere yet</option>{places.map(r => <option key={r.id} value={r.id}>As “{r.label}”</option>)}</select>
      <small className="wb-two">{places.length ? 'The page has one place for each of these. The field that gets it keeps it.' : 'The page design has no place for this, so visitors won’t see it. A developer can add one.'}</small></label>
      : c.drawn ? <p>Visitors see it if the site’s code asks for it, unless only owners get it.{waits.length > 0 && ` It asks for ${and(waits.map(f => f.label))} already. To add ${waits.length > 1 ? 'those' : 'that'}, close this and choose ${waits.length > 1 ? 'Add them' : 'Add it'}.`}</p>
      : <p>Visitors won’t see it. Only {a(c.label)}’s {lower(name_?.label ?? 'name')} goes to the site{main ? `, where ${lower(main.plural)} link to it` : ''}.</p>}
    <label>Who gets it<select value={who} onChange={e => setWho(e.currentTarget.value as typeof who)}><option value="everyone">Everyone who can see {a(c.label)}</option><option value="owners">Only owners</option></select><small>You can’t change this later.</small></label>
    <Text {...HELP} value={help} onChange={e => setHelp(e.currentTarget.value)} {...wrong('help')} /></Ask>;
}

function NewCollection({ drawn, ...host }: Host & { /** The site’s code asks for this one. */ drawn?: DrawnCollection | undefined }) {
  const main = host.collections.find(c => c.main), fields = drawn ? makeable(drawn.fields, host.collections, drawn.id) : [];
  const [one, setOne] = useState(drawn?.label ?? ''), [several, setSeveral] = useState<string | null>(drawn?.plural ?? null), [nameLabel, setNameLabel] = useState('Name'), [seenBy, setSeenBy] = useState<'everyone' | 'owners'>('everyone'), [keptBy, setKeptBy] = useState<'creators' | 'owners'>('creators');
  const change = useChange(host, now => drawn ? `${(now as { plural: string }).plural} are made, and are under Content back at the site.` : `${'plural' in now ? now.plural : 'It'} is made, and is under Content back at the site. Add the fields that each one needs.`), { wrong } = change, id = useId();
  const plural = (several ?? (one.trim() && `${one.trim()}s`)).trim();
  return <Ask {...{ host, change }} long title={drawn ? `Make ${lower(drawn.plural)}` : 'New collection'} detail={drawn ? `The site’s code asks for ${drawn.path === undefined ? 'them' : 'them, and gives each a page'}. Visitors see what is written there once it is published.` : `For something this site has several of, such as artists or venues. Visitors see one’s name where ${main ? a(main.label) : 'a page'} links to it. For more than that, the site’s code can give each a page of its own. You can put a collection away later.`} does="Make the collection" doing="Making it…" onSubmit={() =>
    void change.send({ make: 'collection', label: one.trim(), plural, nameLabel: nameLabel.trim(), seenBy, keptBy: seenBy === 'owners' ? 'owners' : keptBy, ...(drawn ? { id: drawn.id, fields: withNames(fields, [nameLabel.trim()]) } : {}) })}>
    <Text label="What one is called" value={one} onChange={e => setOne(e.currentTarget.value)} {...wrong('label')} hint="Such as Artist" autoFocus />
    <Text label="What several are called" value={several ?? (one.trim() && `${one.trim()}s`)} onChange={e => setSeveral(e.currentTarget.value)} {...wrong('plural')} />
    <Text label="What its first field is called" value={nameLabel} onChange={e => setNameLabel(e.currentTarget.value)} {...wrong('nameLabel')} hint="The name of each one goes here. The site can show it." />
    {fields.length > 0 && <fieldset><legend>What the code asks for <small>You can change these names later.</small></legend><Asks fields={fields} all={[...host.collections, ...drawn ? [drawn] : []]} /></fieldset>}
    {drawn && fields.length < drawn.fields.length && <p>{and(drawn.fields.filter(f => !fields.includes(f)).map(f => f.label))} can be added later, once there is something to link to.</p>}
    <fieldset className="wb-who"><legend>Who can use them <small id={id}>You can’t change this later. Someone who can’t see one can’t approve a page that has it.</small></legend>
    {!drawn && <label>Who can see and choose them<select value={seenBy} aria-describedby={id} onChange={e => setSeenBy(e.currentTarget.value as typeof seenBy)}>
      <option value="everyone">Everyone who can see {main ? a(main.label) : 'the site’s entries'}</option><option value="owners">Only owners</option></select></label>}
    <label>Who can add and correct them<select value={seenBy === 'owners' ? 'owners' : keptBy} disabled={seenBy === 'owners'} aria-describedby={id} onChange={e => setKeptBy(e.currentTarget.value as typeof keptBy)}>
      <option value="creators">Everyone who can create {main ? lower(main.plural) : 'entries'}</option><option value="owners">Only owners</option></select></label></fieldset></Ask>;
}

/** What the window was for is settled, or can’t be done any more. */
function Over({ title, children, ...host }: Host & { title: string; children: React.ReactNode }) {
  const shut = () => { host.onOpen(false); host.onUnsure(null); host.onDone(''); };
  return host.open ? <Dialog title={title} onClose={shut}><p>{children}</p><div className="wb-actions"><button type="button" className="wb-button" onClick={shut}>Close</button></div></Dialog> : null;
}

/** What visitors have of something an owner puts away. `stages` are those they know of, before the answer is there. `ask` is left out where nothing is published. */
export interface Shown { /** Undefined until they are known. */ stages: { id: string; label: string }[] | undefined; ask?(what: { collection: string; field?: string }): Promise<StillServed[] | null> }
/** One line for each stage, from the start, so that the answer pushes nothing. `served` is undefined while that is read, and null when it can’t be. */
export function useStill({ stages, ask }: Shown, on: boolean, collection: string, field?: string) {
  const [served, setServed] = useState<StillServed[] | null | undefined>(undefined);
  useEffect(() => {
    if (!on || !ask) return;
    let here = true; setServed(undefined);
    const settle = (said: StillServed[] | null) => { if (here) setServed(said); }, enough = setTimeout(() => settle(null), 10_000); // No answer mustn’t hold them up for good.
    ask({ collection, ...(field === undefined ? {} : { field }) }).catch(() => null).then(said => { clearTimeout(enough); settle(said); });
    return () => { here = false; clearTimeout(enough); };
  }, [on, !!ask, collection, field]);
  const lines = !ask ? [] : served ? inOrder(served.map(s => ({ id: s.destination.id, label: s.destination.label, on: s }))) : stages?.length ? inOrder(stages.map(s => ({ ...s, on: served as null | undefined }))) : served === undefined ? [{ id: '', label: 'The site', on: undefined }] : [];
  return { lines, /** Nothing should be drawn that the lines would push when they come. */ known: !ask || !!stages || served !== undefined, reading: !!ask && served === undefined, on: (served ?? []).filter(s => s.count).map(s => s.destination.label) };
}
/** How much one stage has of it, in a few words. */
const stillSays = (on: StillServed | null | undefined, main: Collection | undefined, many = false) => on === undefined ? 'Looking…' : !on || on.count === null ? 'That can’t be told now.' : !on.count ? many ? 'Nothing shows them.' : 'Nothing shows it.' : `On ${main ? several(on.count, lower(main.label), lower(main.plural)) : several(on.count, 'page', 'pages')}.`;
/** One stage with the names of the first few that show it. Their room is there from the start. */
export const Still = ({ label, on, main, many }: { label: string; on: StillServed | null | undefined; main: Collection | undefined; /** It is about a whole collection. */ many?: boolean }) => <div><dt>{label}</dt><dd>{stillSays(on, main, many)}<small className="wb-few">{on?.count ? and(on.count > on.titles.length ? [...on.titles, `${on.count - on.titles.length} more`] : on.titles) : ''}</small></dd></div>;

/** Every field elsewhere that links to this collection. They go with it, and come back with it. */
export const linksTo = ({ collections, away = [] }: Structure, c: Collection) => [...collections, ...away].filter(x => x.id !== c.id).flatMap(x => x.fields.filter(f => f.type === 'choice' && f.target === c.id).map(f => ({ c: x, f })));
/** Whether what still shows a collection, or one field of it, can be a page of an entry that the site’s code draws. Then it can’t be counted in exhibitions. */
export const onPages = ({ collections, away = [] }: Structure, c: Collection, f?: CollectionField): boolean => !!c.drawn || !f && [...collections, ...away].some(x => x.drawn && [...x.fields, ...x.away ?? []].some(l => l.target === c.id));
const inside = (links: { c: Collection; f: CollectionField }[]) => and(links.map(l => `${l.f.label} in ${lower(l.c.plural)}`));

function PutAway({ c, f, ...host }: Host & { c: Collection; f: CollectionField | undefined }) {
  const main = host.collections.find(c => c.main), links = f ? [] : linksTo(host.structure, c), name = f?.label ?? lower(c.plural), { lines, reading, on } = useStill(host.shown, host.open, c.id, f?.id), n = host.count(c), it = f ? 'it' : 'them';
  const change = useChange(host, () => `${f?.label ?? c.plural} ${f ? 'is' : 'are'} put away.${on.length ? ` ${and(on)} still ${on.length === 1 ? 'has' : 'have'} ${it}, until you publish that under Changes.` : ''}`);
  const all = f && host.content ? Object.values(host.content.entries).filter(e => e.collection === c.id) : undefined, has = all?.filter(e => filled(e.body[f!.id])).length;
  return <Ask {...{ host, change }} wait={reading} title={`Put ${name} away?`} detail={f ? 'Nobody can see or fill in this field any more. Everything written in it is kept, and you can bring it back.' : 'Nobody can open, choose or add these any more. All of them are kept as they are, and you can bring them back.'} does="Put away" doing={f ? 'Putting it away…' : 'Putting them away…'} onSubmit={() =>
    void change.send({ make: 'away', collection: c.id, base: c.revision!, ...(f ? { field: f.id } : { links: links.map(l => l.f.id) }) })}>
    <dl className="wb-facts">
      {f ? <div><dt>Filled in</dt><dd>{!all ? 'That can’t be told now.' : all.length ? `In ${has} of ${several(all.length, lower(c.label), lower(c.plural))}` : `There are no ${lower(c.plural)} yet`}</dd></div>
        : <><div><dt>Kept</dt><dd>{n === undefined ? 'Every one' : several(n, lower(c.label), lower(c.plural))}</dd></div>{links.length > 0 && <div><dt>{links.length === 1 ? 'Goes along' : 'Go along'}</dt><dd>{inside(links)}, because {links.length === 1 ? 'it links' : 'they link'} to these</dd></div>}</>}
      {lines.map(l => <Still key={l.id} {...l} main={onPages(host.structure, c, f) ? undefined : main} many={!f} />)}</dl>
    {lines.length > 0 && <p>The site doesn’t change now. What it still shows is listed under Changes, and goes once you publish that.</p>}</Ask>;
}

function BringBack({ c, f, ...host }: Host & { c: Collection; f: AwayField | undefined }) {
  const { structure: { collections, away = [] } } = host, [label, setLabel] = useState((f ?? c).label), [plural, setPlural] = useState(c.plural);
  const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase(), taken = (name: string) => f ? c.fields.some(x => same(x.label, name)) : collections.some(x => same(x.label, name) || same(x.plural, name));
  const links = f ? [] : [...collections, ...away].flatMap(x => (x.away ?? []).filter(l => l.with === c.id).map(l => ({ c: x, f: l }))), stay = links.filter(l => l.c.fields.some(x => same(x.label, l.f.label))), back = links.filter(l => !stay.includes(l));
  const change = useChange(host, now => `${'field' in now ? label.trim() : plural.trim()} ${f ? 'is' : 'are'} back, with everything in ${f ? 'it' : 'them'}.`), hint = (was: string) => taken(was) ? { hint: `Something else here is called ${was} now, so this needs another name.` } : {}; // It stays while they type, so that nothing moves.
  const renamed = f ? label.trim() !== f.label : label.trim() !== c.label || plural.trim() !== c.plural;
  return <Ask {...{ host, change }} title={`Bring ${f?.label ?? lower(c.plural)} back?`} detail={f ? 'It goes back to where it was, with everything that was written in it.' : 'All of them come back as they were, with their fields.'} does="Bring back" doing={f ? 'Bringing it back…' : 'Bringing them back…'} onSubmit={() =>
    void change.send({ make: 'back', collection: c.id, base: c.revision!, ...(f ? { field: f.id } : {}), ...(renamed ? { label: label.trim(), ...(f ? {} : { plural: plural.trim() }) } : {}) })}>
    <Text label={f ? 'Name of the field' : 'What one is called'} value={label} onChange={e => setLabel(e.currentTarget.value)} {...change.wrong('label')} {...hint((f ?? c).label)} autoFocus />
    {!f && <Text label="What several are called" value={plural} onChange={e => setPlural(e.currentTarget.value)} {...change.wrong('plural')} {...hint(c.plural)} />}
    {back.length > 0 && <p>{inside(back)} {back.length === 1 ? 'comes' : 'come'} back too.</p>}
    {stay.length > 0 && <p>{inside(stay)} {stay.length === 1 ? 'stays' : 'stay'} put away, because another field there has the name now. You can bring {stay.length === 1 ? 'it' : 'them'} back under another name.</p>}
    <p>Visitors see {f ? 'it' : 'them'} again only where that is published.</p></Ask>;
}
