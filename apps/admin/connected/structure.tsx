import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Empty, Icon, More, Notice, Notices, PageHead, room, Row, Rows, Status, Waiting, type Json } from '../src/index.ts';
import type { DrawnCollection } from '../src/contracts.ts';
import type { AwayField, Collection, CollectionField, Connection, SiteContent, Structure, StructureChange } from './connection.ts';
import { onSite, showsField, untold, type OnSite } from './on-site.ts';
import { outOf } from './trouble.ts';
import { addressesOf, templateOf } from './drawn-by.ts';
import type { SiteCode } from './site-code/site-code.ts';
import { settled, type Everything } from './site-preview.ts';
import { useAway, useWhole } from './use-site-code.ts';
import { filled, holdsOf, holdsWhat, linksTo, makeable, onPages, Still, StructureForm, useStill, waitedFor, type Asked, type Shown } from './structure-forms.tsx';
import { onDay } from './when.ts';
import { a, and, lower, several } from './words.ts';

export const STRUCTURE = '#/structure';
const at = (c: { id: string }, f?: { id: string }) => `${STRUCTURE}/${c.id}${f ? `/${f.id}` : ''}`;

export interface StructureProps {
  link: Pick<Connection, 'change'>; structure: Structure; onRead(): Promise<unknown>;
  /** The address that is open: the list, one collection, or one field of it. */
  at: string;
  /** How many entries this person has of one. Undefined until that is known. */
  count(c: Collection): number | undefined;
  /** Where its entries are listed. */
  listAt(c: Collection): string;
  /** The site’s own code, and what is on the site as this person may read it. Left out where the server gives neither. */
  site?: { code: SiteCode; content: SiteContent | null | undefined } | undefined;
  /** What each stage still serves of something, and where what differs from it is listed. */
  shown: Shown; changes?: string | undefined;
  /** Where people’s access is set, if there is such a screen. */
  people?: string | undefined;
}

/** The site’s collections and their fields, for an owner. The server decides every change. This only asks. */
export function StructureScreen(p: StructureProps) {
  const { structure, link, onRead } = p;
  // The site’s own pages, menus and settings have screens of their own, and their fields come from its design.
  const collections = structure.collections.filter(c => !c.part), [, id, fieldId] = /^#\/structure\/([\w-]+)(?:\/([\w-]+))?$/.exec(p.at) ?? [], c = collections.find(c => c.id === id && !c.unused), away = structure.away ?? [], gone = away.find(c => c.id === id);
  /** Null when the template stopped. Then nothing can be said of any page. */
  const all = useWhole(p.site?.code, structure.collections, p.site?.content), isAway = useAway(p.site?.code);
  const places = useLater(all, collections.map(c => c.id), (all, id) => onSite(all, structure.collections, id, isAway), isAway);
  const [asks, setAsks] = useState<Asked[]>([]), [open, setOpen] = useState<string | null>(null), [unsure, setUnsure] = useState<{ key: string; title: string }[]>([]), [done, setDone] = useState(''), [made, setMade] = useState(''), where = useRef(p.at), opener = useRef<Element | null>(null);
  useEffect(() => { where.current = p.at; return () => { where.current = ''; }; }, [p.at]);
  const ask = (asked: Asked) => { opener.current = document.activeElement; setAsks(was => was.some(x => x.key === asked.key) ? was : [...was, asked]); setOpen(asked.key); };
  /** From a notice, which goes as the window opens. So the keyboard goes back to the window’s own button, or to the top. */
  const reopen = (key: string) => { const to = opener.current; (to instanceof HTMLElement && to.isConnected ? to : document.getElementById('wb-main'))?.focus(); setOpen(key); };
  const draws = p.site?.code.draws ?? [], waits = draws.filter(d => !structure.collections.concat(away).some(c => c.id === d.id));
  const say = { draws, collections, all, places, ask, ...p };
  /** What was put away or brought back has another place on the screen, and what was pressed can be gone with the old one. The keyboard goes to it there. */
  const [follows, setFollows] = useState<{ to: string } | null>(null);
  const follow = (x: Asked) => { const id = x.what === 'collection' ? x.drawn : x.collection; if (id !== undefined) setFollows({ to: at({ id }, 'field' in x && x.field ? { id: x.field } : undefined) }); };
  // Once that is drawn, which can be a read later. Until then, what was pressed can still be there and have the keyboard, and then go with it. Whoever goes on somewhere else meanwhile stays there.
  useEffect(() => {
    if (!follows) return;
    const had = document.activeElement, end = () => setFollows(null), left = (e: Event) => { if (e.target !== had) end(); }; // Coming back to the window gives it to the same again.
    if (had === document.body) {
      const open = fieldId !== undefined && follows.to === p.at; // Then its details have it, as they do when they open.
      (document.querySelector<HTMLElement>(open ? '.wb-field h2' : `.wb-body a[href="${follows.to}"],.wb-kindlist a[href="${follows.to}"]`) ?? document.getElementById('wb-main'))?.focus();
      return end();
    }
    for (const on of ['focusin', 'pointerdown']) document.addEventListener(on, left);
    return () => { for (const on of ['focusin', 'pointerdown']) document.removeEventListener(on, left); };
  }, [follows, structure]);
  return <>
    {c ? <KindScreen key={c.id} {...say} c={c} field={fieldId} notices={{ done, onClose: () => setDone('') }}>{notices()}</KindScreen> : gone ? <><AwayKind key={gone.id} {...say} c={gone} /><Notices done={done} onClose={() => setDone('')}>{notices()}</Notices></> : <>
      <PageHead title="Collections and fields" actions={<button type="button" className="wb-button" data-main="" aria-label="New collection" onClick={() => ask({ key: 'collection', what: 'collection' })}><Icon name="add" /><span>New<span className="wb-wide"> collection</span></span></button>} />
      <div className="wb-body wb-kinds">{id && id === made ? <Made /> : id ? <Empty whole spot="search" title="There is no such collection here." action={<a className="wb-button" href={STRUCTURE}>See them all</a>}>It may have another address, or belong to another site.</Empty> : <>
        {collections.every(c => c.unused) && !waits.length && <Empty whole spot="begin" title="This site has no collections yet.">Make one for anything that there are several of, such as workshops or people. A developer writes where the pages show them.</Empty>}
        <Rows>{collections.filter(c => !c.unused).map(c => { const n = p.count(c), place = places.get(c.id); return <Row key={c.id} title={c.plural} icon="entries" href={at(c)} detail={`${several(c.fields.length, 'field', 'fields')}${n === undefined ? '' : `, ${several(n, 'entry', 'entries')}`}`}
          status={<span className="wb-slot">{place && <Seen place={place} />}</span>} />; })}</Rows>
        {waits.length > 0 && <><Rows label="The site’s code asks for" count={waits.length}>{waits.map(d => <Row key={d.id} title={d.plural} icon="entries" detail={`Not here yet${d.path === undefined ? '' : `, with a page for each at ${d.path === '/' ? '' : d.path}/…`}`} actions={<button type="button" className="wb-button" aria-label={`Make ${lower(d.plural)}`} onClick={() => ask({ key: `asked ${d.id}`, what: 'collection', drawn: d.id })}>Make</button>} />)}</Rows></>}
        {away.length > 0 && <PutAwayList changes={p.changes}>{away.map(c => <AwayRow key={c.id} title={c.plural} icon="entries" href={at(c)} detail={`${several(c.fields.length, 'field', 'fields')}, ${several(c.entries!, 'entry', 'entries')}. Put away on ${onDay(c.at!)}`} shown={p.shown} collection={c.id} />)}</PutAwayList>}
        <p className="wb-after">Pages, menus, site details and design aren’t here. They have places of their own under the site’s name, and the site’s project says what they hold.</p></>}</div>
      <Notices done={done} onClose={() => setDone('')}>{notices()}</Notices></>}
    {asks.map(x => <StructureForm key={x.key} asked={x} {...{ link, onRead }} collections={collections.filter(c => !c.unused)} {...{ structure, draws, shown: p.shown, count: p.count, content: p.site?.content }} open={open === x.key} onOpen={now => setOpen(now ? x.key : null)}
      onUnsure={title => setUnsure(was => [...(title ? [{ key: x.key, title }] : []), ...was.filter(u => u.key !== x.key)])}
      onDone={(said, made) => { setAsks(was => was.filter(y => y.key !== x.key)); setDone(said); follow(x); if (made && where.current === STRUCTURE) { setMade(made); location.hash = at({ id: made }); } }} />)}</>;
  function notices() { return unsure.map(u => <Notice key={u.key} actions={<button type="button" className="wb-button" onClick={() => reopen(u.key)}>Open it again</button>}>No clear answer came back, so “{u.title}” may or may not have been done.</Notice>); }
}

/** Works something out for each of these, one at a time. What was known stays until something newer is. What has to be asked first comes with the next `all`. */
function useLater<T>(all: Everything | null | undefined, ids: string[], work: (all: Everything | null, id: string) => T, /** What else it hangs on. */ on?: unknown): ReadonlyMap<string, T> {
  const [known, setKnown] = useState<ReadonlyMap<string, T>>(new Map());
  useEffect(() => {
    if (all === undefined) return;
    let timer: ReturnType<typeof setTimeout>, left = ids;
    const next = () => { const [id, ...rest] = left; if (id === undefined) return; left = rest; const now = settled(all, () => work(all, id)); if (now) setKnown(was => new Map(was).set(id, now.said)); timer = setTimeout(next); };
    timer = setTimeout(next);
    return () => clearTimeout(timer);
  }, [all, ids.join(), on]);
  return known;
}

/** For a moment, until the collection someone just made has been read. */
const Made = () => useLate(false) ? <Empty title="It is made, but can’t be read yet." action={<a className="wb-button" href={STRUCTURE}>See them all</a>}>It opens here as soon as the server answers.</Empty> : <Waiting label="Reading the new collection…" />;

/** Whether something is taking longer than a moment. From then on it stays so, and whatever comes has its own room. */
function useLate(known: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => { if (known || late) return; const timer = setTimeout(() => setLate(true), 1500); return () => clearTimeout(timer); }, [known, late]);
  return late;
}

/** What visitors have of a collection, in a word. Nothing while that isn’t known. */
function Seen({ place: { own, problem, named } }: { place: OnSite }) {
  const [through] = named.filter(n => n.shown);
  return own === 'all' ? <Status tone="ok">Has pages</Status> : own === 'none' && !problem && !named.length ? <Status tone="ok">On the site’s pages</Status> : own === 'some' ? <Status tone="draft">Some have pages</Status> : untold(problem) ? null : through ? <Status tone="ok">In {lower(through.collection.plural)}</Status> : problem ? <Status tone="draft">Not on the site</Status> : null;
}

type Kinds = StructureProps & { draws: DrawnCollection[]; collections: Collection[]; all: Everything | null | undefined; places: ReadonlyMap<string, OnSite>; ask(asked: Asked): void };
/** Those an owner added, but for the one that names an entry. The others stay before them. */
const movable = (c: Collection) => c.fields.filter(f => f.owner === 'site' && f.id !== c.nameField);

/** One collection: its fields in order, and beside them the collection itself, or the field that the address names. */
function KindScreen({ c, field, notices, children, ...p }: Kinds & { c: Collection; field: string | undefined; notices: { done: string; onClose(): void }; children: React.ReactNode }) {
  const { collections, all, places, ask } = p, main = collections.find(c => c.main && !c.unused), order = useOrder(p.link, c, p.onRead), place = places.get(c.id);
  const shown = useLater(all, c.main ? c.fields.map(f => f.id) : [], (all, id) => all ? showsField(all, id) : undefined);
  const fields = order.fields, away = c.away ?? [], waits = waitedFor(c), can = makeable(waits, collections, c.id), out = away.find(f => f.id === field), one = fields.find(f => f.id === field) ?? out, side = useRef<HTMLHeadingElement>(null), last = useRef('');
  // The keyboard goes to the field’s details, and back to its row. After the screen’s own move to the top. One that is put away while it is open keeps its address: then whoever is elsewhere on the screen stays there.
  useEffect(() => {
    const from = last.current; last.current = one?.id ?? '';
    if (!one && !from) return;
    const frame = requestAnimationFrame(() => { const on = document.activeElement; if (one?.id !== from || !on || on === document.body || on.id === 'wb-main' || on.closest('.wb-field,dialog')) (one ? side.current : document.querySelector<HTMLElement>(`.wb-kindlist a[href="${at(c, { id: from })}"]`))?.focus(); });
    return () => cancelAnimationFrame(frame);
  }, [one?.id, !!out]);
  // From below, a field’s details can cover its row. Then the list goes up as far as needed, so that it is seen where the field is.
  // Its details can also come, and grow, after it has opened.
  useEffect(() => {
    const pane = one && document.querySelector('.wb-field');
    if (!pane) return;
    const clear = () => {
      const row = document.querySelector(`.wb-kindlist a[href="${at(c, one)}"]`)?.getBoundingClientRect(), over = pane.getBoundingClientRect(), list = document.querySelector('.wb-kindin');
      if (row && list && over.left < row.right && row.bottom > over.top) list.scrollTop += row.bottom - over.top + 8;
    }, grown = new ResizeObserver(clear);
    clear(); grown.observe(pane);
    return () => grown.disconnect();
  }, [one?.id, order.places.join()]);
  const words = (f: CollectionField) => ask({ key: `words ${f.id}`, what: 'field-words', collection: c.id, field: f.id });
  const put = (f: CollectionField) => ask({ key: `away ${f.id}`, what: 'away', collection: c.id, field: f.id }), bring = (f: CollectionField) => ask({ key: `back ${f.id}`, what: 'back', collection: c.id, field: f.id });
  /** Undefined while it isn’t known. */
  const sees = (f: CollectionField) => !p.site || all === null ? undefined : c.main ? shown.get(f.id) : c.drawn ? outOf(c).includes(f) : f.id !== c.nameField || place?.problem?.why === 'unlinked' || place?.problem?.why === 'unshown' || place?.problem?.why === 'closed' && !place.named.length ? false : place?.named.some(n => n.shown) || undefined, row = (f: CollectionField) => {
    const on = sees(f), n = order.places.indexOf(f.id);
    return <Row key={f.id} title={f.label} icon={holdsOf(f).icon} detail={holds(f, collections)} href={at(c, f)} current={f === one} status={<span className="wb-slot">{on !== undefined && <Status tone={on ? 'ok' : 'none'}>{on ? 'On the site' : 'Not on the site'}</Status>}</span>}
      actions={f.owner === 'site' ? <More label={f.label} items={[{ label: 'Change its name or help', onSelect: () => words(f) }, ...(n < 0 ? [] : [{ label: 'Move up', disabled: n === 0, onSelect: () => order.move(f, -1) }, { label: 'Move down', disabled: n === order.places.length - 1, onSelect: () => order.move(f, 1) }]), ...(f.id === c.nameField ? [] : [{ label: 'Put away', onSelect: () => put(f) }])]} /> : <i className="wb-gap" />} />;
  };
  const came = fields.filter(f => f.owner === 'project'), added = fields.filter(f => f.owner !== 'project');
  return <><PageHead crumb={{ label: 'Collections and fields', href: STRUCTURE }} title={c.plural} state={order.state} actions={<button type="button" className="wb-button" data-main="" aria-label="Add a field" onClick={() => ask({ key: `field ${c.id}`, what: 'field', collection: c.id })}><Icon name="add" /><span>Add<span className="wb-wide"> a field</span></span></button>} />
    <div className="wb-kind" data-one={field ? '' : undefined}>
      <div className="wb-kindin">
        <div className="wb-kindlist">
          {came.length > 0 && <Rows label="Came with the site’s project" count={came.length}>{came.map(row)}</Rows>}
          {added.length > 0 && <Rows label={came.length ? 'Added here' : 'Fields'} count={added.length}>{added.map(row)}</Rows>}
          {waits.length > 0 && <><Rows label="The site’s code asks for" count={waits.length}>{waits.map(f => <Row key={f.id} title={f.label} icon={holdsOf(f as CollectionField).icon} detail={`${holdsWhat(f, [...collections, ...p.structure.away ?? [], ...p.draws])}${can.includes(f) ? '' : p.structure.away?.some(x => x.id === f.target) ? ', which are put away' : ', which aren’t here yet'}`} />)}</Rows>
            {can.length > 0 && <p className="wb-after"><button type="button" className="wb-button" onClick={() => ask({ key: `asked ${c.id}`, what: 'asked', collection: c.id })}>{can.length > 1 ? 'Add them' : 'Add it'}</button></p>}</>}
          {away.length > 0 && <PutAwayList changes={p.changes}>{away.map(f => { const kept = keptWith(f, p.structure); return <AwayRow key={f.id} title={f.label} icon={holdsOf(f).icon} href={at(c, f)} current={f === one} detail={kept ?? `${holds(f, collections)}. Put away on ${onDay(f.at)}`} shown={p.shown} collection={c.id} field={f.id}
            actions={kept ? <i className="wb-gap" /> : <More label={f.label} items={[{ label: 'Bring back', onSelect: () => bring(f) }]} />} />; })}</PutAwayList>}
          {!came.length && !away.length && !waits.length && added.length === 1 && <p className="wb-after">Each {lower(c.label)} has only a {lower(added[0]!.label)} so far. Add a field for whatever else you keep about one.</p>}
        </div>
        <aside className="wb-beside" aria-label={`About ${lower(c.plural)}`}><AboutKind {...p} {...{ c, main, place }} /></aside>
      </div>
      {field && <aside className="wb-beside wb-field" aria-label="The chosen field">{out ? <AboutAway key={out.id} {...p} {...{ c, main, heading: side }} f={out} onBring={() => bring(out)} /> : one ? <AboutField key={one.id} {...p} {...{ c, main, place, order, heading: side }} f={one} on={sees(one)} known={c.main ? shown.has(one.id) : !!place} onWords={() => words(one)} onPut={() => put(one)} />
        : <p>There is no such field here. <a href={at(c)}>Close</a></p>}</aside>}
    </div>
    <p className="wb-vh" role="status">{order.said}</p>
    <Notices {...notices}>{order.trouble && <Notice actions={<button type="button" className="wb-button" onClick={order.trouble === 'unknown' ? order.again : order.settle}>{order.trouble === 'unknown' ? 'Try again' : 'Close'}</button>}>
      {order.trouble === 'unknown' ? <><strong>The new order may not be saved.</strong> The server gave no clear answer. Trying again is safe.</> : order.trouble === 'stale' ? <><strong>The order wasn’t saved.</strong> These fields changed meanwhile. Look at them again, then move what you wanted.</> : <><strong>The order wasn’t saved.</strong> You can’t change this now.</>}</Notice>}{children}</Notices></>;
}

/** What a field holds, for its row. A list that came with the project has no name of its own. */
const holds = (f: CollectionField, collections: Collection[]) => { const to = f.type === 'choice' && collections.find(c => c.id === f.target); return to ? `A link to ${lower(to.plural)}` : holdsOf(f).label; };

/** Why a field can’t come back on its own, if it can’t: what it links to is put away. */
const keptWith = (f: AwayField, { away = [] }: Structure) => { const to = away.find(c => c.id === f.target); return to && (f.with ? `Comes back with ${lower(to.plural)}` : `Links to ${lower(to.plural)}, so those come back first`); };
/** What an owner put away, after everything else. Its own line stays out of the way of what is in use. */
const PutAwayList = ({ changes, children }: { changes: string | undefined; children: React.ReactNode[] }) => <><Rows label="Put away" count={children.length}>{children}</Rows>
  <p className="wb-after">Only owners see these, and everything in them is kept.{changes && <> What the site still shows of them goes once you publish that under <a href={changes}>Changes</a>.</>}</p></>;
function AwayRow({ shown, collection, field, ...row }: { shown: Shown; collection: string; field?: string } & Omit<React.ComponentProps<typeof Row>, 'status'>) {
  const { on, lines, reading } = useStill(shown, true, collection, field);
  return <Row {...row} status={<span className="wb-slot">{on.length ? <Status tone="draft">Still on the site</Status> : !reading && lines.length > 0 && lines.every(l => l.on?.count === 0) && <Status tone="none">Not on the site</Status>}</span>} />;
}
/** A collection that is put away, at the address it had. */
function AwayKind({ c, collections, structure, shown, ask }: Kinds & { c: Collection }) {
  const { lines, known } = useStill(shown, true, c.id), main = collections.find(c => c.main && !c.unused), links = [...collections, ...structure.away ?? []].flatMap(x => (x.away ?? []).filter(f => f.with === c.id).map(f => `${f.label} in ${lower(x.plural)}`));
  return <><PageHead crumb={{ label: 'Collections and fields', href: STRUCTURE }} title={c.plural} /><div className="wb-body">{known && <Empty title={`${c.plural} are put away`} action={<button type="button" className="wb-button" data-main="" onClick={() => ask({ key: `back ${c.id}`, what: 'back', collection: c.id })}>Bring them back</button>}>
    Since {onDay(c.at!)}. {!c.entries ? 'There were no entries in it, and nobody can add one.' : c.entries === 1 ? 'Its one entry is kept as it was, but nobody can open or choose it.' : `All ${c.entries} entries are kept as they were, but nobody can open or choose them.`}{links.length > 0 && ` ${and(links)} went away with them.`}
    {lines.map(l => <span key={l.id} className="wb-line" style={{ minHeight: room(1, 2) }}>{l.on === undefined ? `Looking at ${l.label}…` : !l.on || l.on.count === null ? `What ${l.label} shows can’t be told now.` : !l.on.count ? `${l.label} doesn’t show them.` : `${l.label} still shows them on ${main && !onPages(structure, c) ? several(l.on.count, lower(main.label), lower(main.plural)) : several(l.on.count, 'page', 'pages')}.`}</span>)}</Empty>}</div></>;
}
function AboutAway({ c, f, main, collections, structure, shown, changes, heading, onBring }: AboutProps & { f: AwayField; heading: React.RefObject<HTMLHeadingElement | null>; onBring(): void }) {
  const { lines, known } = useStill(shown, true, c.id, f.id), kept = keptWith(f, structure);
  return <><header><h2 ref={heading} tabIndex={-1}>{f.label}</h2><a className="wb-square" href={at(c)} aria-label={`Close ${f.label}`}><Icon name="close" /></a></header>
    {known && <><dl><div><dt>Put away</dt><dd>{onDay(f.at)}<small>Nobody can see it or fill it in, and everything in it is kept.</small></dd></div>
      <div><dt>What it holds</dt><dd>{holds(f, [...collections, ...structure.away ?? []])}</dd></div>
      <div><dt>ID in code</dt><dd><code>{f.id}</code></dd></div>
      {lines.map(l => <Still key={l.id} label={l.label} on={l.on} main={onPages(structure, c, f) ? undefined : main} />)}</dl>
    {kept ? <p>{kept}.</p> : <div className="wb-actions"><button type="button" className="wb-button" onClick={onBring}>Bring back</button></div>}
    {lines.length > 0 && changes && <p>What the site still shows of it goes once you publish that under <a href={changes}>Changes</a>.</p>}</>}</>;
}

type AboutProps = Kinds & { c: Collection; main: Collection | undefined; place: OnSite | undefined };
function AboutKind({ c, main, all, place, site, count, listAt, people, ask, structure }: AboutProps) {
  const fixed = linksTo(structure, c).filter(l => l.f.owner === 'project');
  const n = count(c), one = lower(c.label), many = lower(c.plural), theirs = main ? lower(main.plural) : '', { problem, where } = place ?? {}, template = templateOf(c, place, true), address = useMemo(() => addressesOf(c, all), [c.id, all]), late = useLate(!site || !!place);
  // All of it comes together. What takes longer goes last, so that nothing makes way for it when it comes.
  if (site && !place && !late) return null;
  const seen = site && <section key="seen"><h2>What visitors see</h2>{!place || !where && !problem ? <p>That can’t be told now.</p> : <>{!untold(problem) && <p><Seen place={place} /></p>}{problem ? <><p>{problem.says}</p><p>{problem.fix}</p></> : <p>{where}</p>}
      {problem?.why === 'unlinked' && main && <button type="button" className="wb-button" onClick={() => ask({ key: `field ${main.id} ${c.id}`, what: 'field', collection: main.id, target: c.id })}>Link to them from {theirs}</button>}
      {template && <dl><div><dt>Template</dt><dd>{template}</dd></div>{address && <div><dt>Address</dt><dd>{address}</dd></div>}</dl>}</>}</section>;
  return <>{!late && seen}
    <section><h2>Entries</h2><p>{n === undefined ? '' : n === 0 ? `There are no ${many} yet. ` : `${several(n, one, many)}. `}<a href={listAt(c)}>Open {many}</a></p></section>
    <section><h2>Who can use them</h2>{c.main ? <p>This is set for each person{people ? <>, under <a href={people}>People</a></> : ''}.</p> : <><dl>
      <div><dt>See and choose</dt><dd>{c.seenBy === 'owners' ? 'Only owners' : `Everyone who can see ${main ? a(main.label) : 'the site’s entries'}`}</dd></div>
      <div><dt>Add and correct</dt><dd>{c.keptBy === 'owners' ? 'Only owners' : `Everyone who can create ${theirs || 'entries'}`}</dd></div></dl>
      <p>This was chosen when the collection was made. It can’t be changed yet.</p></>}</section>
    <section><h2>Names</h2><dl><div><dt>One</dt><dd>{c.label}</dd></div><div><dt>Several</dt><dd>{c.plural}</dd></div><div><dt>ID in code</dt><dd><code>{c.id}</code></dd></div></dl>
      {c.owner === 'site' ? <button type="button" className="wb-button" onClick={() => ask({ key: `names ${c.id}`, what: 'names', collection: c.id })}>Rename</button> : <p>They came with the site’s project. Only a developer can change them or take them out, in the project.</p>}</section>
    {c.owner === 'site' && <section><h2>Put away</h2>{fixed.length ? <p>{and(fixed.map(l => `${l.f.label} in ${lower(l.c.plural)}`))} came with the site’s project and {fixed.length === 1 ? 'links' : 'link'} to these, so they have to stay.</p>
      : <><p>Hides {many} from everyone but keeps all of them, so that you can bring them back.</p><button type="button" className="wb-button" aria-label={`Put ${many} away`} onClick={() => ask({ key: `away ${c.id}`, what: 'away', collection: c.id })}>Put away</button></>}</section>}{late && seen}</>;
}

function AboutField({ c, f, main, collections, all: drawn, place: on_, site, order, on, known, heading, onWords, onPut }: AboutProps & { f: CollectionField; order: Order; on: boolean | undefined; /** Whether that has been worked out. */ known: boolean; heading: React.RefObject<HTMLHeadingElement | null>; onWords(): void; onPut(): void }) {
  const { content } = site ?? {}, all = useMemo(() => content ? Object.values(content.entries).filter(e => e.collection === c.id) : undefined, [content, c.id]), n = all?.filter(e => filled(e.body[f.id])).length;
  const place = order.places.indexOf(f.id), named = f.id === c.nameField, theirs = and([...new Set(on_?.named.filter(n => n.shown).map(n => lower(n.collection.plural)))]), target = collections.find(x => x.id === f.target);
  // All of it is there from the start, because this panel hangs from the foot of a small screen: what came later would push its top up. What isn’t known yet has its room.
  const ready = !site || known && !!all, late = useLate(ready), [kept] = useState(!ready);
  const where = !known || drawn === null ? 'That can’t be told now.' : on === undefined ? 'That can’t be told from the site’s pages.' : c.main ? on ? target ? `What the ${lower(target.label)} is called.` : 'The site’s pages show it.' : 'Nothing. No page of the site seems to show it. A developer can make the site’s template do that.'
    : c.drawn ? on ? named ? c.drawn.path === undefined ? `The site’s pages show it where they list ${lower(c.plural)}.` : `It is on each of its pages${c.fields.some(x => x.id === c.drawn!.address && x.shared !== false) ? '' : ', and their address is made from it'}.` : 'The site’s code shows it.' : f.shared === false ? 'Nothing. Only owners can see it, so it never goes out.' : `Nothing. The site’s code doesn’t ask for it. A developer can, with the ID ${f.id}.`
    : on ? `They see it where ${theirs} link to ${a(c.label)}.` : named ? `Nothing, because no page of the site shows ${lower(c.plural)}.` : `Nothing. Only ${a(c.label)}’s ${lower(c.fields.find(x => x.id === c.nameField)?.label ?? 'name')} can go to the site.`;
  return <><header><h2 ref={heading} tabIndex={-1}>{f.label}</h2><a className="wb-square" href={at(c)} aria-label={`Close ${f.label}`}><Icon name="close" /></a></header>
    <dl>
      <div><dt>What it holds</dt><dd>{holds(f, collections)}<small>{holdsOf(f).help} It can’t be changed.</small></dd></div>
      {site && <div><dt>What visitors see</dt><dd style={kept ? { minHeight: room(4, 3) } : undefined}>{(ready || late) && where}</dd></div>}
      <div><dt>Who gets it</dt><dd>{f.shared === false ? 'Only owners' : `Everyone who can see ${a(c.label)}`}</dd></div>
      <div><dt>Line of help</dt><dd>{f.help || 'None'}</dd></div>
      {site && <div><dt>Filled in</dt><dd>{!all ? late ? 'That can’t be told now.' : '\u00a0' : all.length ? `${n} of ${several(all.length, lower(c.label), lower(c.plural))}` : `There are no ${lower(c.plural)} yet`}</dd></div>}
      <div><dt>ID in code</dt><dd><code>{f.id}</code></dd></div>
    </dl>
    {f.owner === 'site' ? <><div className="wb-actions"><button type="button" className="wb-button" onClick={onWords}>Change its name or help</button>
      {place >= 0 && order.places.length > 1 && <span className="wb-order"><button type="button" className="wb-square" data-what="up" aria-label={`Move ${f.label} up`} aria-disabled={place === 0} onClick={() => { if (place > 0) order.move(f, -1); }}><Icon name="down" /></button><button type="button" className="wb-square" data-what="down" aria-label={`Move ${f.label} down`} aria-disabled={place === order.places.length - 1} onClick={() => { if (place < order.places.length - 1) order.move(f, 1); }}><Icon name="down" /></button></span>}</div>
      {named ? <p>It says what {a(c.label)} is called, so it always comes first and can’t be put away.</p> : <><button type="button" className="wb-button" onClick={onPut}>Put away</button><p className="wb-under">That hides it from everyone but keeps everything in it, so that you can bring it back.</p></>}</>
      : <p>It came with the site’s project. Only a developer can change it or take it out, in the project.</p>}</>;
}

type Trouble = '' | 'unknown' | 'stale' | 'denied';
type Order = ReturnType<typeof useOrder>;
/** The fields in the order someone wants. It shows at once, and goes back with a reason if the server says no. */
function useOrder(link: StructureProps['link'], c: Collection, onRead: StructureProps['onRead']) {
  const [want, setWant] = useState<string[] | null>(null), [state, setState] = useState(''), [trouble, setTrouble] = useState<Trouble>(''), [said, setSaid] = useState('');
  const wanted = useRef<string[] | null>(null), newest = useRef(c), known = useRef(0), saving = useRef(false), lost = useRef<{ operationId: string; change: StructureChange } | null>(null), here = useRef(true), moved = useRef('');
  /** The orders this move goes on from: the one that was on screen, and any this screen sent without hearing what became of it. */
  const ours = useRef<string[][]>([]), kept = useRef<string[] | null>(null);
  newest.current = c;
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const now = movable(c), places = want ? [...want.filter(id => now.some(f => f.id === id)), ...now.map(f => f.id).filter(id => !want.includes(id))] : now.map(f => f.id);
  const fields = [...c.fields.filter(f => !places.includes(f.id)), ...places.map(id => now.find(f => f.id === id)!)];
  const put = (order: string[] | null) => { wanted.current = order; if (here.current) setWant(order); };
  /** Reads the structure until this screen has at least this revision. One read can fail, or be overtaken by a later one. False if it doesn’t come. */
  const read = async (revision: number) => {
    for (let n = 0; n < 6; n++) { await onRead(); await new Promise(ok => setTimeout(ok, n * 250)); if (newest.current.revision! >= revision) return true; if (!here.current) break; }
    return false;
  };
  // What was saved shows until the server’s own answer has it. Going back to what this screen read before would show, and then save, the order from before.
  useEffect(() => { if (want && !wanted.current && c.revision! >= known.current) setWant(null); }, [want, c.revision]);
  /** Whether the newest order read is still one this goes on from, with the same fields. One that this person added themselves meanwhile changes nothing about the rest. */
  const still = (order: string[]) => {
    const now = movable(newest.current).map(f => f.id), both = (a: string[], b: string[]) => a.filter(id => b.includes(id)).join();
    return [...now].sort().join() === [...order].sort().join() && ours.current.some(was => both(was, now) === both(now, was));
  };
  const save = async () => {
    if (saving.current) return;
    saving.current = true; setTrouble(''); setState('Saving');
    /** Never back past what was saved, if reading that is still to come. */
    const refused = (why: Trouble) => { wanted.current = null; if (here.current) { setWant(newest.current.revision! < known.current ? kept.current : null); setState('Not saved'); setTrouble(why); } void onRead(); };
    for (let again = false; wanted.current;) {
      const order = wanted.current, before = lost.current, same = before?.change.make === 'order' && before.change.fields.join() === order.join();
      // Someone else’s order may have been read since this began. The server would take what comes after it.
      if (!same && newest.current.revision! > known.current && !still(order)) { refused('stale'); break; }
      const asked = same ? before : { operationId: crypto.randomUUID(), change: { make: 'order' as const, collection: c.id, base: Math.max(known.current, newest.current.revision!), fields: order } };
      const answer = await link.change(asked.operationId, asked.change).catch(() => null);
      if (!answer) return; // The session ended, which has its own screen.
      lost.current = answer.status === 'unknown' ? asked : null;
      if (answer.status === 'saved') {
        known.current = Math.max(known.current, answer.revision ?? asked.change.base + 1); ours.current = [order]; kept.current = order; again = false;
        if (wanted.current !== order) continue; // They moved something meanwhile.
        wanted.current = null; if (here.current) { setWant([...order]); setState('Saved'); }
        void onRead();
      } else if (answer.status === 'unknown') {
        ours.current.push(order); if (here.current) { setState('Not saved'); setTrouble('unknown'); }
      } else {
        // An answer that was lost can have made it newer, or a colleague renamed something. If the fields are still in the order this began with, it means what it did.
        if (answer.status === 'stale' && !again && await read(asked.change.base + 1) && still(order)) { again = true; continue; }
        refused(answer.status === 'denied' ? 'denied' : 'stale');
      }
      break;
    }
    saving.current = false;
  };
  const move = (f: CollectionField, by: -1 | 1) => {
    const order = [...places], n = order.indexOf(f.id);
    if (n < 0 || !order[n + by]) return;
    if (!wanted.current) ours.current = [places];
    order.splice(n + by, 0, ...order.splice(n, 1)); moved.current = f.id;
    // Counted as the list has it, where the field that names an entry comes first.
    const first = c.fields.filter(x => x.owner === 'site').length - order.length;
    setSaid(`${f.label} is now ${first + n + by + 1} of ${first + order.length}.`); put(order); void save();
  };
  // A row that moved in the page can lose the keyboard on the way.
  useLayoutEffect(() => { if (moved.current && document.activeElement === document.body) document.querySelector<HTMLElement>(`.wb-kindlist .wb-row:has(a[href="${at(c, { id: moved.current })}"]) .wb-more>button`)?.focus(); moved.current = ''; }, [want]);
  return { fields, places, state, trouble, said, move, again: () => void save(), settle: () => { setTrouble(''); setState(''); } };
}
