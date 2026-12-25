import { useEffect, useMemo, useRef, useState } from 'react';
import { Caution, Dialog, Empty, Filters, Icon, Notice, Notices, PageHead, Said, Status, Waiting, Words, type Body, type RecordSchema } from '../src/index.ts';
import { columnsOf, found, lately, pictureField, pictureIn, sorted, usedIn, WORDS, type Column, type Line, type Order, type Show } from './collection-list.ts';
import type { Collection, Connection, Entry, LastChange } from './connection.ts';
import { draftAt } from './draft-address.ts';
import { templateOf } from './drawn-by.ts';
import { onSite, pagesByEntry, seesAll, showsField, untold, type NoPage, type OnSite } from './on-site.ts';
import { standing, type Site } from './pages.tsx';
import { libraryOf, Thumb } from './picture-library.tsx';
import type { Changes } from './release-area.tsx';
import type { SiteState } from './site-content.ts';
import { settled, titleOf, type Everything } from './site-preview.ts';
import { useAway, useKept, useWhole } from './use-site-code.ts';
import { goesOut, inWords, outOf, troubles } from './trouble.ts';
import { when } from './when.ts';
import { a, lower } from './words.ts';

/** One entry, with where it opens. */
export interface Listed { id: string; title: string; href: string; /** Sets it apart from another with the same title. */ mark?: string | undefined }
/** The rest of the site, for a server that gives all of it. */
export interface Around extends Site { collection: Collection; /** Where an owner changes a collection. Left out for anyone else. */ settings?: (collection: string) => string }
/** What someone chose in a list, for as long as they are signed in. */
export interface Seen { words: string; all: boolean }

interface EntryListProps {
  /** What one is called, and several. */
  kind: { id: string | null; label: string; plural: string; schema: RecordSchema };
  /** Undefined while that isn’t known, or where there is no list to add to. Its button’s place is kept until the list is there. */
  mayAdd: boolean | undefined;
  entries: Listed[] | undefined; unread: boolean; onRead(): void;
  /** Left out for a server that gives only names. */
  around?: Around | undefined;
  /** Where this list is, and which of its entries are shown. Each has its own address. */
  href: string; show: string;
  seen: Seen;
  /** What visitors don’t have. Undefined while that isn’t known, or where this person can’t compare. */
  changes: Changes | undefined; /** The answer is still on its way. */ comparing?: boolean;
  /** What `changes` is beside, on a site with several stages. */
  stage?: string | undefined;
  link: Pick<Connection, 'create' | 'lastChanges' | 'keep'>;
  busy: string; onBusy(title: string): void;
  unclear: ReadonlyMap<string, string>; onUnclear(change: (was: ReadonlyMap<string, string>) => ReadonlyMap<string, string>): void;
  onCreated(entry: Entry): void;
}

/** When each of them last changed. Undefined until the server has said, or has not. Asked for by itself, because it takes the server longer than the list does. Its place in each row is there from the start. */
function useLast(link: EntryListProps['link'], collection: string | undefined, mark: string | undefined): { [id: string]: LastChange } | undefined {
  const [last, setLast] = useState<{ [id: string]: LastChange }>(), ask = useRef<() => void>(() => {});
  useEffect(() => {
    if (collection === undefined) return;
    let here = true, turn = 0;
    ask.current = () => { if (document.visibilityState !== 'visible') return; const mine = ++turn; link.lastChanges(collection).then(now => { if (here && mine === turn) setLast(was => now ?? was ?? {}); }, () => { if (here) setLast(was => was ?? {}); }); };
    ask.current(); addEventListener('focus', ask.current);
    return () => { here = false; removeEventListener('focus', ask.current); };
  }, [link, collection]);
  // Something on the site was changed. It is asked again a little later, so that someone who types doesn’t have it asked at each save.
  const known = useRef<string>(undefined);
  useEffect(() => {
    if (mark === undefined || mark === known.current) return;
    if (known.current === undefined) { known.current = mark; return; }
    const soon = setTimeout(() => { known.current = mark; ask.current(); }, 5000);
    return () => clearTimeout(soon);
  }, [mark]);
  return last;
}

/** So many rows are drawn first. The rest come when someone asks, or looks for one. */
const MANY = 200;
const SHOWS: { show: Show; label: string }[] = [{ show: '', label: 'All' }, { show: 'attention', label: 'Needs a look' }, { show: 'changed', label: 'To publish' }];

/** The entries of one collection, under what is so for all of it. `busy`, `unclear` and `seen` are kept by the host, because they outlast this screen. */
export function EntryList({ kind, mayAdd, entries, around, href, show: asked, seen, changes, comparing = false, stage, unread, onRead, link, busy, onBusy, unclear, onUnclear, onCreated }: EntryListProps) {
  /** What its first field is called, such as Title or Name. */
  const name = kind.schema.fields.find(f => f.id === kind.schema.titleField)?.label ?? 'Title', called = lower(name), one = lower(kind.label), many = lower(kind.plural);
  const [asking, setAsking] = useState(false), [problem, setProblem] = useState(''), [refused, setRefused] = useState('');
  /** Goes up when the window or this screen closes, so a late answer can tell that nobody is waiting for it there. */
  const visit = useRef(0), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; visit.current++; }; }, []);
  const shut = () => { visit.current++; setAsking(false); setProblem(''); };
  const create = async (title: string, inWindow: boolean) => {
    if (busy) return;
    const mine = visit.current, before = unclear.get(title), operationId = before ?? crypto.randomUUID();
    onBusy(title); setProblem(''); setRefused('');
    const said = await link.create(title, operationId, kind.id ?? undefined).catch(() => null); // Null when the session ended, which has its own screen.
    onBusy('');
    if (!said) return;
    // Being denied a repeat says nothing about the first try.
    const open = said.status === 'unknown' || (said.status === 'denied' && before !== undefined);
    onUnclear(was => { const now = new Map(was); if (open) now.set(title, operationId); else now.delete(title); return now; });
    const waiting = inWindow && mine === visit.current;
    if (!here.current) return onRead(); // They have moved on, so don’t take them anywhere. Nor if they closed the window.
    if (said.status === 'created') return waiting || !inWindow ? onCreated(said.entry) : onRead();
    if (said.status === 'unknown') { if (waiting) shut(); return onRead(); }
    (waiting ? setProblem : setRefused)(said.status === 'refused' ? `That ${called} wasn’t accepted. Change it and try again.` : `You don’t have permission to create ${a(kind.label)}.`);
  };
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const title = String(new FormData(e.currentTarget).get('title')).trim();
    if (title) void create(title, true); else if (!busy) setProblem(`Give it a ${called} first. You can change it later.`);
  };

  const { collection: c, collections = [], state } = around ?? {}, content = state?.content, owns = c?.owner !== undefined || !!around?.settings;
  const all = useWhole(around?.code, collections, content), away = useAway(around?.code);
  const last = useLast(link, c?.id, content?.mark);
  const site = useKept(useMemo(() => c && content && all !== undefined ? settled(all, () => onSite(all, collections, c.id, away))?.said : undefined, [all, collections, c?.id, !!content, away]), c?.id);
  /** Undefined until all of it is known. */
  const wrong = useKept(useMemo(() => c && content && all !== undefined ? settled(all, () => troubles(all, content, collections, c.id))?.said : undefined, [all, content, collections, c?.id]), c?.id);
  const used = useMemo(() => c && !c.main && content ? usedIn(content, collections, c.id) : undefined, [content, collections, c?.id]);
  /** What it goes out with. */
  const out = useMemo(() => c && !c.main && content ? usedIn(content, collections, c.id, x => goesOut(collections, x)) : undefined, [content, collections, c?.id]);
  const columns = useMemo((): Column[] => !c ? [] : [...columnsOf(c, content ?? { entries: {}, names: {} }, collections), ...(c.main ? [] : [{ key: '~used', label: 'Used in', first: 'down' as const, ways: ['fewest first', 'most first'] as const, by: (id: string) => used?.get(id)?.length ?? 0, of: (id: string) => usedWords(used?.get(id) ?? [], content, collections) }])], [c, content, collections, used]);
  const image = c && pictureField(c);
  const lines = useMemo(() => entries?.map((e): Line => {
    const body = content?.entries[e.id]?.body;
    return { id: e.id, title: e.title, ...(e.mark ? { mark: e.mark } : {}), cells: columns.map(x => body ? x.of(e.id, body) : ''), by: columns.map(x => body ? x.by ? x.by(e.id, body) : x.of(e.id, body) : ''), state: changes?.get(e.id) ?? (changes && nameless(c, body) && (c?.main || c?.drawn || out?.has(e.id)) ? 'new' : undefined), last: last?.[e.id], trouble: wrong?.get(e.id) ?? [] };
  }), [entries, content, columns, changes, last, wrong, out]);

  const keep = useMemo(() => link.keep('order'), [link]), [order, setOrder] = useState((): Order => { const [by = '', way] = (keep.load(kind.id ?? '') ?? '').split(' '); return { by: by || '~title', down: way === 'down' }; });
  const arrange = (next: Order) => { setOrder(next); try { keep.store(kind.id ?? '', `${next.by} ${next.down ? 'down' : 'up'}`); } catch { /* It is remembered until this list is left. */ } };
  const [text, setText] = useState(seen.words), [every, setEvery] = useState(seen.all), table = useRef<HTMLTableElement>(null);
  const look = (words: string) => { seen.words = words; setText(words); };
  const show = SHOWS.find(s => s.show === asked)?.show ?? '', by: Order = order.by === '~title' || order.by === '~last' || columns.some(x => x.key === order.by) ? order : { by: '~title', down: false };
  const some = useMemo(() => lines && sorted(found(lines, text, show), by, columns), [lines, text, show, by.by, by.down, columns]), rest = every || !some ? 0 : some.length - MANY, drawn = rest > 0 ? some!.slice(0, MANY) : some;
  /** What the order or the search goes by isn’t known yet. Rows that change places later would be worse than none. */
  const reading = !content && !state?.failed, waits = !!around && !!lines?.length && (reading && !!text.trim() || !!some?.length && (by.by === '~last' ? last === undefined : by.by !== '~title' && reading));
  // The button that showed the rest is gone, so whoever pressed it goes on at the first of those.
  const pressed = useRef(false);
  useEffect(() => { if (every && pressed.current) { pressed.current = false; table.current?.querySelectorAll<HTMLElement>('tbody a')[MANY]?.focus(); } }, [every]);
  const addresses = new Map(entries?.map(e => [e.id, e.href]));
  /** Something without a page is published by what uses it. Only an owner hears that nothing does, because anyone else may not see all that there is. */
  const status = (l: Line) => c?.main || c?.drawn || !c || changes === undefined || out?.has(l.id) || l.state ? c ? standing(l.state ? new Map([[l.id, l.state]]) : changes, l.id, stage) : l.state && <Status tone="draft">{stage && l.state === 'new' ? `Not on ${stage} yet` : 'Changed'}</Status> : owns && content ? <Status tone="none">Not in use</Status> : null;

  const again = <button type="button" className="wb-button" onClick={onRead}>Try again</button>, none = entries?.length === 0, failed = unread ? `Can’t read the list of ${many}` : '';
  /** Something beside the list says that it can’t be read or shown, so nobody stands there. */
  const amiss = unread || !!around?.state.failed || untold(site?.problem);
  const add = (mayAdd || !entries) && <button type="button" className="wb-button" data-main="" style={mayAdd ? undefined : { visibility: 'hidden' }} aria-disabled={!!busy} onClick={() => { if (!busy) setAsking(true); }}><Icon name="add" /><Words of={[`New ${one}`, 'Creating…']} show={busy ? 1 : 0} /></button>;
  const clear = <button type="button" className="wb-button" onClick={() => { look(''); document.querySelector<HTMLElement>('.wb-look-for')?.focus(); }}>Clear the search</button>;
  return <><PageHead title={kind.plural} actions={!none && add} />
    {around && <About {...around} all={all} site={site} lines={lines} changes={changes} stage={stage} />}
    {around && !none && <div className="wb-sift">
      <Filters label={`Which ${many}`} digits={lines && String(lines.length).length} items={SHOWS.filter(s => s.show !== 'changed' || changes !== undefined || show === 'changed').map(s => ({ label: s.label, href: s.show ? `${href}/~${s.show}` : href, current: s.show === show, ...(lines && (!s.show || (s.show === 'changed' ? content && changes : wrong)) ? { count: found(lines, '', s.show).length } : {}) }))} />
      <span className="wb-find"><select className="wb-by" aria-label="Order" value={`${by.by} ${by.down ? 'down' : 'up'}`} onChange={e => { const [k, way] = e.currentTarget.value.split(' '); arrange({ by: k!, down: way === 'down' }); }}>
        {[{ key: '~title', label: name, ways: WORDS }, ...columns, { key: '~last', label: 'Last change', first: 'down' as const, ways: ['oldest first', 'newest first'] as const }].flatMap(x => { const [up, down] = x.ways.map((way, n) => <option key={`${x.key} ${n}`} value={`${x.key} ${n ? 'down' : 'up'}`}>{x.label}, {way}</option>); return 'first' in x && x.first ? [down, up] : [up, down]; })}</select>
        <input type="search" className="wb-search wb-look-for" aria-label={`Search ${many}`} placeholder="Search" autoComplete="off" value={text} onChange={e => look(e.currentTarget.value)} /></span></div>}
    <div className="wb-body wb-entries">
      <p className="wb-vh" role="status">{text.trim() && some && !waits ? `${some.length} found` : ''}</p>
      {some?.length && !waits ? <table ref={table} role="table" className="wb-table" aria-label={kind.plural} data-stages={stage && ''} data-pictures={image && ''} data-used={c && !c.main ? '' : undefined}>
        <thead role="rowgroup"><tr role="row">
          <Head label={name} at="~title" by={by} onOrder={arrange} />
          {columns.map((x, n) => <Head key={x.key} label={x.label} at={x.key} by={by} first={x.first} n={x.key === '~used' ? undefined : n} long={x.long} onOrder={arrange} />)}
          <th role="columnheader" scope="col" data-col="state">{changes && stage ? <>On {stage}</> : 'State'}</th>
          {around && <Head label="Last change" at="~last" by={by} first="down" onOrder={arrange} />}</tr></thead>
        <tbody role="rowgroup">{drawn!.map(l => <tr key={l.id} role="row" onClick={e => { if (!(e.target as Element).closest('a,button,[popover]') && !getSelection()?.toString()) e.currentTarget.querySelector('a')!.click(); }}>
          <th role="rowheader" scope="row" data-col="title"><div>{image && <Small id={pictureIn(content?.entries[l.id]?.body, image)} link={link as Connection} />}
            <span className="wb-named"><a href={addresses.get(l.id)}>{l.title}</a>{l.mark && <small>{l.mark}</small>}</span><Caution id={`wb-row-${l.id}`} about={l.title}>{l.trouble.length > 0 && inWords(l.trouble)}</Caution></div></th>
          {columns.map((x, n) => <td key={x.key} role="cell" data-col={x.key === '~used' ? 'used' : 'field'} data-n={x.key === '~used' ? undefined : n} data-long={x.long && ''} title={l.cells[n] || undefined}>{l.cells[n] && <><span className="wb-vh">{x.label} </span>{l.cells[n]}</>}</td>)}
          <td role="cell" data-col="state"><span className="wb-slot" data-stages={stage && ''}>{status(l)}</span></td>
          {around && <td role="cell" data-col="last" title={l.last && when(l.last.at)}>{lately(l.last)}</td>}</tr>)}</tbody></table>
        : waits ? <Waiting label="Reading the list…" rows={Math.min(lines!.length, 8)} />
        : some ? none ? <Empty whole away={amiss} spot={mayAdd === false || around && !seesAll(collections) ? undefined : 'nothing'} title={`There are no ${many} yet.`} action={add}>{mayAdd !== false ? 'What you add starts as a draft. Visitors see it once a release includes it.' : `You can’t add ${a(kind.label)}. Ask a site administrator if you need to.`}</Empty>
          : show === 'attention' && (reading || content && !wrong) || show === 'changed' && comparing && !changes ? <Waiting label="Looking through them…" rows={4} />
          : show === 'attention' && !content || show === 'changed' && !changes ? <Empty title={show === 'changed' ? 'Can’t tell now what visitors have.' : `Can’t look through the ${many} now.`} action={<a className="wb-button" href={href}>See all {many}</a>}>{show === 'changed' ? 'The server hasn’t said, or you take no part in publishing.' : 'The server hasn’t said. It is asked again by itself.'}</Empty>
          : text.trim() ? <Empty whole away={amiss} spot="search" title={`No ${many} have “${text.trim()}”${show && ' here'}.`} action={clear}>{show ? 'Look through all of them, or search for something else.' : content || !around ? 'It looks through each name and the fields beside it. Try fewer words.' : 'Only their names could be searched, because the rest can’t be read now.'}</Empty>
            : <Empty whole away={amiss} spot="search" title={show === 'changed' ? `Nothing here differs from ${stage ?? 'what visitors have'}.` : `None of the ${many} needs a look.`} action={<a className="wb-button" href={href}>See all {many}</a>}>{show === 'changed' ? 'What you change next is listed here until it is published.' : 'Missing descriptions, empty names and dates the wrong way round are listed here.'}</Empty>
          : failed ? <div role="alert"><Empty title={`${failed}.`} action={again}>The server didn’t answer. Nothing has been lost.</Empty></div> : <Waiting label="Reading the list…" rows={4} />}
      {rest > 0 && <p className="wb-after"><button type="button" className="wb-button" onClick={() => { pressed.current = true; seen.all = true; setEvery(true); }}>Show {rest} more</button></p>}
      {!!entries?.length && mayAdd === false && <p className="wb-after">You can’t add {a(kind.label)}. Ask a site administrator if you need to.</p>}
    </div>
    <Notices>{refused && <Notice>{refused}</Notice>}{[...unclear.keys()].reverse().map(title => <Notice key={title} actions={<button type="button" className="wb-button" aria-disabled={!!busy} onClick={() => void create(title, false)}><Words of={['Try again', 'Trying again…']} show={busy === title ? 1 : 0} /></button>}>
      The server didn’t give a clear answer, so “{title}” may or may not have been created. Trying again can’t make a second one.</Notice>)}
      {entries && failed ? <Notice actions={again}>{failed}. What you see may be out of date.</Notice> : around?.state.failed && <Notice actions={<button type="button" className="wb-button" onClick={() => void around.store.read()}>Try again</button>}>{content ? `Can’t read the ${many} again. What you see may be out of date.` : `Can’t read what is in the ${many}. Their names are here, and each one still opens.`}</Notice>}</Notices>
    {asking && <Dialog title={`New ${one}`} onClose={shut}><form className="wb-create" onSubmit={submit}>
      <label>{name} of the new {one}<input name="title" autoComplete="off" autoFocus aria-describedby="wb-new-said" aria-invalid={problem ? true : undefined} /></label>
      <Said id="wb-new-said">{problem}</Said>
      <div className="wb-actions"><button type="button" className="wb-button" onClick={shut}>Cancel</button><button className="wb-button" data-main="" aria-disabled={!!busy}><Words of={[`Create ${one}`, 'Creating…']} show={busy ? 1 : 0} /></button></div></form></Dialog>}</>;
}

/** Someone may read its name, and it has none. Then nothing of it can be out, unless the comparison says so. */
const nameless = (c: Collection | undefined, body: Body | undefined) => { const v = c?.nameField === undefined || !body || !Object.hasOwn(body, c.nameField) ? undefined : body[c.nameField]; return v === null || typeof v === 'string' && !v.trim(); };
/** Up to two of what uses it, by name. */
function usedWords(by: string[], content: SiteState['content'], collections: Collection[]): string {
  if (!content || !by.length) return '';
  const names = by.map(id => titleOf({ entries: content.entries, collections }, id));
  return names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' and ');
}

/** The name of a column, which puts the list in its order, and then the other way round. */
function Head({ label, at, by, first, n, long, onOrder }: { label: string; at: string; by: Order; first?: 'down' | undefined; n?: number; long?: true | undefined; onOrder(o: Order): void }) {
  const on = by.by === at;
  return <th role="columnheader" scope="col" data-col={n === undefined ? at.slice(1) : 'field'} data-n={n} data-long={long && ''} aria-sort={on ? by.down ? 'descending' : 'ascending' : undefined}><button type="button" onClick={() => onOrder({ by: at, down: on ? !by.down : first === 'down' })}>{label}<Icon name="down" /></button></th>;
}

/** The entry’s picture, small. Its box is there without one too, so that names stand under each other. */
const Small = ({ id, link }: { id: string | undefined; link: Connection }) => <span className="wb-pic">{id ? <Thumb id={id} pictures={libraryOf(link).pictures} /> : <Icon name="picture" />}</span>;

const both = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
/** What is so for the whole collection: which page design shows it and where, how many there are, and its settings. Every part has its room from the start. */
function About({ collection: c, collections, all, settings, site, lines, changes, stage }: Around & { all: Everything | null | undefined; site: OnSite | undefined; lines: Line[] | undefined; changes: Changes | undefined; stage: string | undefined }) {
  const [open, setOpen] = useState(false), problem = site?.problem ?? null, many = lower(c.plural);
  const example = useMemo(() => { if (!all || !c.main && !c.drawn || !lines) return undefined; const pages = pagesByEntry(all); for (const l of lines) { const path = pages.get(l.id); if (path) return path; } return undefined; }, [all, c, lines]);
  const fresh = lines?.filter(l => l.state === 'new').length ?? 0, changed = lines?.filter(l => l.state === 'changed').length ?? 0;
  const state = !lines?.length || !changes ? '' : c.main || c.drawn ? fresh || changed ? [fresh && (stage ? `${fresh} not on ${stage}` : `${fresh} not published`), changed && `${changed} changed`].filter(Boolean).join(', ') : stage ? `all on ${stage}` : 'all published' : '';
  /** Fields that no visitor sees, for whoever can do something about it. */
  const hidden = useKept(useMemo(() => all && settings && site && site.own !== 'unknown' ? settled(all, () => c.fields.filter(f => f.id !== c.nameField && (c.drawn ? !outOf(c).includes(f) : c.main ? site.own !== 'none' && showsField(all, f.id) === false : !site.problem)).map(f => f.label))?.said : [], [all, settings, site, c]), c.id) ?? [];
  const template = templateOf(c, site, !!settings);
  return <section className="wb-about" aria-label={`About ${many}`}>
    <dl>
      <div><dt>Template <Caution id="wb-about-page" about="Template">{problem && problem.says}</Caution></dt><dd>{template}</dd></div>
      <div><dt>Address</dt><dd>{example ? <a href={draftAt(example)} target="_blank" rel="noopener" title="Opens the draft of this page in a new tab">{example}</a> : site && template === 'None' ? 'None' : ''}</dd></div>
      <div><dt>Entries</dt><dd title={state || undefined}>{lines && <>{lines.length}{state && `, ${state}`}</>}</dd></div>
      <div><dt>Fields <Caution id="wb-about-fields" about="Fields" tone={c.main ? 'caution' : 'help'}>{hidden.length > 0 && (c.drawn ? `Visitors don’t see ${both(hidden)}. The site’s code doesn’t ask for ${hidden.length > 1 ? 'them, or only owners can see them' : 'it, or only owners can see it'}.` : c.main ? `No page seems to show ${both(hidden)}, so visitors don’t see ${hidden.length > 1 ? 'them' : 'it'}. A developer can make the site’s template show ${hidden.length > 1 ? 'them' : 'it'}.` : `Visitors can only see the name of ${a(c.label)}. What is in ${both(hidden)} stays with whoever works on the site.`)}</Caution></dt><dd>{c.fields.length}{(c.main || c.drawn) && hidden.length > 0 && `, ${hidden.length} on no page`}</dd></div>
    </dl>
    {settings && <a className="wb-button" href={settings(c.id)} aria-label={`Settings of ${many}`}><Icon name="settings" /><span className="wb-wide">Settings</span></a>}
    <p data-trouble={problem ? '' : undefined}><span title={problem ? problem.says : site?.where}>{problem ? problem.says : site?.where}</span>{problem && <> <button type="button" className="wb-link" onClick={() => setOpen(true)}>What to do</button></>}</p>
    {open && problem && <WhatToDo {...{ problem, c, collections, settings }} onClose={() => setOpen(false)} />}
  </section>;
}
/** What stands in the way of a page, and who can put it right. */
export function WhatToDo({ problem, c, collections, settings, onClose }: { problem: NoPage; c: Collection; collections: Collection[]; settings?: Around['settings'] | undefined; onClose(): void }) {
  /** Where an owner puts it right: a field that leads here is added to the site’s own collection. */
  const at = problem.why === 'unlinked' ? collections.find(x => x.main) ?? c : c;
  return <Dialog title={problem.why === 'stopped' ? 'The site’s template stopped' : untold(problem) ? 'The site’s pages can’t be shown now' : `No page shows ${lower(c.plural)}`} onClose={onClose}>
    <div className="wb-todo"><p>{problem.says}</p><p><b>{problem.by === 'developer' ? 'For whoever looks after the site’s code' : 'What to do'}</b><br />{problem.fix}</p>
      <div className="wb-actions"><button type="button" className="wb-button" autoFocus onClick={onClose}>Close</button>{settings && problem.by === 'owner' && <a className="wb-button" data-main="" href={settings(at.id)}>Open settings of {lower(at.plural)}</a>}</div></div></Dialog>;
}

/** For an entry without a page, in place of the button that publishes one: how it does get out, or why it can’t. */
export function Publishing({ collection: c, settings, id, ...site }: Around & { id: string }) {
  const [open, setOpen] = useState(false), one = lower(c.label), { content } = site.state, all = useWhole(site.code, site.collections, open ? content : undefined), away = useAway(site.code);
  const known = useKept(open && all !== undefined ? settled(all, () => onSite(all, site.collections, c.id, away))?.said : undefined, `${open}`), used = open && content ? usedIn(content, site.collections, c.id, x => goesOut(site.collections, x)).get(id) ?? [] : [];
  return <><button type="button" className="wb-button" onClick={() => setOpen(true)}><Icon name="details" />Publishing</button>
    {open && (known || !content) && (known?.problem ? <WhatToDo problem={known.problem} c={c} collections={site.collections} settings={settings} onClose={() => setOpen(false)} />
      : <Dialog title={`How ${a(c.label)} is published`} onClose={() => setOpen(false)}><div className="wb-todo"><p>{known?.where || `${c.plural} have no pages of their own.`}</p>
        <p>{!content ? 'The site couldn’t be read, so nobody can tell now what uses it. Close this and try again.' : used.length ? `This ${one} is used in ${usedWords(used, content, site.collections)}. Its name goes out with what it is used in. Changes has it once it differs from what is published.` : `Nothing you can see that goes out uses this ${one}${settings ? ', so there is nothing to publish' : ''}. Choose it in ${a(site.collections.find(x => x.main)?.label ?? 'Entry')}, and it goes out together with that.`}</p>
        <div className="wb-actions"><button type="button" className="wb-button" autoFocus onClick={() => setOpen(false)}>Close</button>{used.length > 0 && <a className="wb-button" data-main="" href="#/changes">See the changes</a>}</div></div></Dialog>)}</>;
}
