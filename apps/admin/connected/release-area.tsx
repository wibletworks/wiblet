import { ReleaseCommands } from './release-commands.tsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BringScreen, DraftLine, DraftSession, Empty, PAGE, PageHead, ReleaseList, ReleaseScreen, ReleaseSession, ReviewChanges, StageList, type Body, type Change, type Chosen, type DraftGateway, type DrawnCollection, type PageLink, type PreviewAdapter, type RecordSchema, type RecoveryStore, type Served } from '../src/index.ts';
import { onlyNamed } from '../src/compose.ts';
import { besideOf, bringAt, homeOf, inOrder, openAt, prepares, RELEASES, releasesOf, reviewAt, type ReleaseRoute } from './places.ts';
import type { Line, Place, Releases } from './release-connection.ts';

/** Asks again where each connection’s person takes part. */
const asks = new WeakMap<Releases, () => void>();
/** Reads anew where this person takes part, for whoever has seen that it changed. */
export const askPlaces = (releases: Releases) => asks.get(releases)?.();
/** Where this person takes part in publishing, in the order work moves through them. Undefined until known. Empty if this server doesn’t publish or they take no part. */
export function usePlaces(releases: Releases): Place[] | undefined {
  const [places, setPlaces] = useState<Place[] | undefined>(undefined);
  useEffect(() => {
    let here = true, known = false, wait = 1000, timer: ReturnType<typeof setTimeout>;
    const ask = () => releases.places().then(p => { known ||= !!p[0]; if (here) setPlaces(was => { const now = inOrder(p); return JSON.stringify(now) === JSON.stringify(was) ? was : now; }); },
      () => { if (here && !known) timer = setTimeout(ask, wait = Math.min(wait * 2, 15_000)); });
    // Publishing is set up in a terminal, and who may do what changes with who is here. So ask again on coming back.
    const back = () => { clearTimeout(timer); void ask(); };
    void ask(); addEventListener('focus', back); asks.set(releases, back);
    return () => { here = false; clearTimeout(timer); asks.delete(releases); removeEventListener('focus', back); };
  }, [releases]);
  return places;
}

/** What each destination has for one exhibition: undefined while reading, null when it can’t be read. */
export function useServed(releases: Releases, recordId: string, on: boolean): Served[] | null | undefined {
  const [served, setServed] = useState<Served[] | null | undefined>(undefined);
  useEffect(() => {
    setServed(undefined);
    if (!on || !recordId) return;
    let turn = 0, shown = 0;
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      const mine = ++turn;
      releases.served(recordId).then(s => { if (mine > shown) { shown = mine; setServed(s); } }, () => { if (mine > shown) { shown = mine; setServed(null); } });
    };
    look();
    const every = setInterval(look, 4000);
    addEventListener('focus', look); addEventListener('visibilitychange', look);
    return () => { turn = shown = Infinity; clearInterval(every); removeEventListener('focus', look); removeEventListener('visibilitychange', look); };
  }, [releases, recordId, on]);
  return served;
}

/** Entries that differ from what is served: `new` for one that visitors don’t have, such as a page without an address there. */
export type Changes = ReadonlyMap<string, 'new' | 'changed'>;
/** What `useChanges` last heard, and which place that was about. It stays while the answer for another place is on its way, so whoever shows it names the place from here. */
export interface Compared { of: string; label: string; changes: Changes; records: { [recordId: string]: Body } }
/** The rest of what a comparison with `of` said: whether the last one didn’t come, whether a newer page design waits, and which release was served. After one that didn’t come, the last two stand. */
export interface Answered { of: string; lost: boolean; design: boolean; serving?: number | undefined }
/** With several stages it also counts as new if the stage has nothing of it. Then what it goes by there, one of `heads`, is empty. A page goes by its address instead. */
export const onStage = ({ changes, records }: Compared, heads: string[]): Changes => new Map([...changes].map(([id, state]) => {
  const live = records[id] ?? {}, blank = (f: string) => Object.hasOwn(live, f) && (live[f] === null || live[f] === '' || Array.isArray(live[f]) && !live[f].length);
  return [id, !Object.hasOwn(live, PAGE.path) && heads.some(blank) ? 'new' : state];
}));
const standing = (live: Body | undefined) => !live || !Object.keys(live).length || (Object.hasOwn(live, PAGE.path) && !live[PAGE.path]) ? 'new' as const : 'changed' as const;
/** The entries that differ from what is served, as far as this person can see. Undefined until it is known, and while there is nowhere to send them. Asked again on coming back, when `when` changes, and now and then. */
export function useChanges(releases: Releases, destinationId: string | null, when: string, tell?: (say: (was: Answered | undefined) => Answered) => void): Compared | undefined {
  const [changed, setChanged] = useState<Compared>(), look = useRef<() => unknown>(() => {});
  useEffect(() => {
    if (!destinationId) return setChanged(undefined);
    let here = true, asking = false, missed = false;
    look.current = async () => {
      if (!here || document.visibilityState !== 'visible') return;
      if (asking) return void (missed = true); // The whole site is compared, and a large one takes a moment, so never ask twice at once.
      asking = true;
      const said = await releases.compare({ destinationId }).catch(() => undefined);
      asking = false;
      if (here) tell?.(was => said === undefined ? { design: false, ...(was?.of === destinationId ? was : {}), of: destinationId, lost: true } : { of: destinationId, lost: false, design: !!said?.design, serving: said?.serving.generation });
      if (here && said !== undefined) setChanged(said ? { of: destinationId, label: said.destination.label, changes: new Map(said.differences.map(({ recordId: id }) => [id, standing(said.records[id])])), records: said.records } : undefined); // Without an answer the last one stands.
      if (missed) { missed = false; look.current(); } // Something happened while that was being compared.
    };
    const again = () => { look.current(); }, every = setInterval(again, 30_000);
    addEventListener('focus', again);
    return () => { here = false; clearInterval(every); removeEventListener('focus', again); };
  }, [releases, destinationId]);
  useEffect(() => { look.current(); }, [releases, destinationId, when]);
  return changed;
}

/** Counts up when the comparison on screen is no longer what the server would answer, also when only what this person may see has changed. */
function useWatch(releases: Releases, recordId: string | null, destinationId: string): { gateway: Releases; changed: number } {
  const [changed, setChanged] = useState(0);
  const last = useRef<string | null>(null);
  const gateway = useMemo<Releases>(() => { last.current = null; return { ...releases, async compare(asked) { const said = await releases.compare(asked); last.current = JSON.stringify(said); return said; } }; }, [releases, destinationId]);
  useEffect(() => {
    let here = true;
    const look = async () => {
      const was = last.current;
      if (was === null || document.visibilityState !== 'visible') return;
      const said = await releases.compare({ ...(recordId === null ? {} : { recordId }), destinationId }).then(JSON.stringify, () => was); // No answer isn’t news.
      if (here && last.current === was && said !== was) { last.current = said; setChanged(n => n + 1); }
    };
    const every = setInterval(look, 4000);
    addEventListener('focus', look);
    return () => { here = false; clearInterval(every); removeEventListener('focus', look); };
  }, [releases, recordId, destinationId]);
  return { gateway, changed };
}

/** A finished page. It has no marks, so nothing on it can be chosen. */
export async function servedPreview(releases: Releases, path: string, destinationId: string) {
  const html = await releases.servedPage(path, destinationId);
  if (html === null) throw new Error('What is served can’t be read');
  return { html, occurrences: [] };
}

export interface ReleaseAreaProps {
  route: ReleaseRoute;
  releases: Releases;
  line: Line;
  /** Where they take part, and which of those their changes go to unless they choose. */
  places: Place[];
  place: Place;
  /** They chose where their changes go. */
  onPlace(id: string): void;
  schema: RecordSchema;
  /** What the site’s code draws of collections made here. */
  draws?: DrawnCollection[] | undefined;
  /** The record’s own page. Undefined while that isn’t known yet. */
  own(recordId: string): PageLink | undefined;
  /** Where one entry is edited. Left out, that is an exhibition’s address. An entry of another collection has its own. */
  address?(recordId: string): string;
  /** What the lists call an entry. */
  title?(recordId: string): string | undefined;
  open(recordId: string): { gateway: DraftGateway; recovery: RecoveryStore };
  /** Where the status line goes. */
  frame(content: React.ReactNode, status: React.ReactNode): React.ReactNode;
}

/** What someone chose on each review and hasn’t sent, for each place apart. It ends with their connection, and is never written anywhere. */
const reviews = new WeakMap<Line, Map<string, Chosen>>();
function memoryOf(line: Line, placeId: string, recordId: string | null, fieldId: string | undefined) {
  const all = reviews.get(line) ?? new Map<string, Chosen>(), key = `${placeId}:${recordId ?? ''}/${fieldId ?? ''}`;
  reviews.set(line, all);
  return { load: () => all.get(key) ?? null, store: (c: Chosen | null) => { if (c) all.set(key, c); else all.delete(key); } };
}
/** “Just this change” means just that, also after an earlier look at it with more ticked, wherever it goes. */
export const justThis = (line: Line, recordId: string, fieldId: string) => { const all = reviews.get(line); for (const key of [...all?.keys() ?? []]) if (key.endsWith(`:${recordId}/${fieldId}`)) all!.delete(key); };

/** What an outdated copy hands to the next comparison. */
type Again = { current: { changes: Change[]; design: string | undefined } | null };
type Straight = { current: string | null };
const go = (hash: string) => { location.hash = hash; };
const addressOf = (address: ReleaseAreaProps['address'], recordId: string) => address?.(recordId) ?? `#/exhibitions/${recordId}`;
const toCopy = (id: string) => go(`#/releases/${id}`);

export function ReleaseArea(p: ReleaseAreaProps) {
  const again: Again = useRef(null);
  /** The copy someone asked to have published when it was made. It is acted on once, by the screen that opens straight after. */
  const straight: Straight = useRef(null);
  /** They pressed one of the places, so the keyboard belongs on it when the screen for that place is there. */
  const pressed = useRef(false);
  switch (p.route.at) {
    case 'review': {
      const { recordId, fieldId, to } = p.route, able = p.places.filter(prepares), place = to === undefined ? p.place : p.places.find(x => x.id === to);
      if (!place || !prepares(place)) return p.frame(<><PageHead title={recordId === null ? 'Changes' : 'Review changes'} /><Empty title={`You can’t prepare a release ${place ? `for ${place.label}` : 'there'}`} action={to !== undefined && able.length > 0 && <a className="wb-button" href={reviewAt(recordId, fieldId)}>Choose another place</a>}>Ask a site administrator if you need to.</Empty></>, <span>{place?.label ?? 'Changes'}</span>);
      const where = able.length > 1 ? <Where places={able} place={place} pressed={pressed} onPlace={id => { p.onPlace(id); go(reviewAt(recordId, fieldId, id)); }} /> : undefined;
      return recordId === null ? <Everything {...p} place={place} where={where} straight={straight} /> : <Reviewing key={`${recordId}/${fieldId ?? ''}`} {...p} place={place} where={where} again={again} straight={straight} recordId={recordId} fieldId={fieldId} />;
    }
    case 'copy': return <Releasing key={p.route.candidateId} {...p} again={again} straight={straight} candidateId={p.route.candidateId} />;
    case 'bring': {
      const { from, to } = p.route, [a, b] = [from, to].map(id => p.places.find(x => x.id === id));
      if (!a || !b || a === b || !prepares(b)) return p.frame(<><PageHead crumb={{ label: 'Releases', href: RELEASES }} title="Bring" /><Empty title={b && a !== b && !prepares(b) ? `You can’t prepare a release for ${b.label}` : 'You don’t take part there'} action={<a className="wb-button" href={RELEASES}>All releases</a>}>Ask a site administrator if you need to.</Empty></>, <span>Releases</span>);
      return p.frame(<BringScreen key={`${from}>${to}`} from={a} to={b} schema={p.schema} gateway={p.releases} draws={p.draws} back={{ label: 'Releases', href: RELEASES }} recovery={p.line.keep('bring')} onFrozen={toCopy} />, <span>From <b>{a.label}</b> to <b>{b.label}</b></span>);
    }
    case 'history': {
      const { of } = p.route, several = p.places.length > 1, place = of === undefined ? several ? undefined : p.place : p.places.find(x => x.id === of);
      if (place) return p.frame(<>
        {place.id === 'test' && place.commands === true && <ReleaseCommands line={p.line} />}
        <ReleaseList key={place.id} destination={place} back={several ? { label: 'Releases', href: RELEASES } : undefined} gateway={p.releases} mayPrepare={prepares(place)} recovery={p.line.keep('restore')} onFrozen={toCopy} /></>, <span>Releases of <b>{place.label}</b></span>);
      if (of !== undefined) return p.frame(<><PageHead title="Releases" /><Empty title="You don’t take part there" action={<a className="wb-button" href={RELEASES}>All releases</a>}>Ask a site administrator if you need to.</Empty></>, <span>Releases</span>);
      return p.frame(<StageList stages={p.places.map((x, n) => { const next = p.places[n + 1]; return { destination: x, private: x.private, open: openAt(x), releases: releasesOf(x.id), bring: next && prepares(next) ? bringAt(x.id, next.id) : undefined }; })} gateway={p.releases} />, <span>{p.places.length} stages</span>);
    }
  }
}

/** Where the changes go, for someone who may prepare in several places. Each has an address of its own, and what was ticked for one waits there. */
function Where({ places, place, pressed, onPlace }: { places: Place[]; place: Place; pressed: { current: boolean }; onPlace(id: string): void }) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (pressed.current) row.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus(); pressed.current = false; }, []);
  return <div className="wb-tools" ref={row}><span aria-hidden="true">To</span><div className="wb-segment" role="group" aria-label="Where the changes go">
    {places.map(p => <button key={p.id} type="button" aria-pressed={p.id === place.id} onClick={() => { if (p.id !== place.id) { pressed.current = true; onPlace(p.id); } }}>{p.label}</button>)}</div></div>;
}

/** All of someone’s changes, wherever they are. No draft is open here, so an entry with unsent work in this tab is left to its own screen. */
function Everything({ straight, releases, line, place, where, schema, draws, address, title, frame }: ReleaseAreaProps & { straight: Straight; where: React.ReactNode }) {
  const recovery = useMemo(() => line.keep('review'), [line]), memory = useMemo(() => memoryOf(line, place.id, null, undefined), [line, place.id]);
  const { gateway, changed } = useWatch(releases, null, place.id), [kept] = useState(() => line.keptIn().map(id => { const name = title?.(id); return name === undefined ? { recordId: id, name: 'something you can’t open now' } : { recordId: id, name, href: addressOf(address, id) }; }));
  return frame(<ReviewChanges key={place.id} where={where} recordId={null} destinationId={place.id} schema={schema} gateway={gateway} draws={draws} recovery={recovery} memory={memory} unsettled={{}} kept={kept} draftRevision={changed}
    onFrozen={(id, publish) => { straight.current = publish ? id : null; toCopy(id); }} />, <span>Changes for <b>{place.label}</b></span>);
}

function Reviewing({ again, straight, recordId, fieldId, releases, line, place, where, schema, draws, address, open, frame }: ReleaseAreaProps & { again: Again; straight: Straight; where: React.ReactNode; recordId: string; fieldId: string | undefined }) {
  const session = useMemo(() => new DraftSession({ draftId: recordId, ...open(recordId), merges: schema.fields.filter(f => f.type === 'long-text').map(f => f.id) }), [recordId]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const served = useServed(releases, recordId, true);
  const recovery = useMemo(() => line.keep('review'), [line]);
  // Starting a copy again brings its own choices, for the place that copy was for.
  const [started] = useState(() => { const was = again.current; again.current = null; if (was) memoryOf(line, place.id, recordId, fieldId).store(null); return was && { ...was, to: place.id }; });
  const from = started?.to === place.id ? started : { changes: fieldId ? [{ recordId, fieldId }] : undefined, design: undefined };
  const memory = useMemo(() => memoryOf(line, place.id, recordId, fieldId), [line, place.id, recordId, fieldId]);
  const { gateway, changed } = useWatch(releases, recordId, place.id);
  useEffect(() => {
    void session.open();
    const look = () => { if (document.visibilityState === 'visible') void session.refresh(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', look); addEventListener('visibilitychange', look);
    return () => { session.close(); clearInterval(every); removeEventListener('focus', look); removeEventListener('visibilitychange', look); };
  }, [session]);
  const unsettled = { [recordId]: Object.fromEntries(state.unsaved.map(f => [f, state.conflicts[f] ? 'conflict' as const : 'unsaved' as const])) };
  return frame(state.phase === 'loading' ? <p className="wb-loading" role="status">Opening the draft…</p>
    : <ReviewChanges key={place.id} where={where} recordId={recordId} destinationId={place.id} schema={schema} gateway={gateway} draws={draws} recovery={recovery} memory={memory} initial={from.changes} initialDesign={from.design} unsettled={unsettled} draftRevision={state.revision + changed}
      back={{ label: 'Back to the draft', href: addressOf(address, recordId) }} onFrozen={(id, publish) => { straight.current = publish ? id : null; toCopy(id); }} />, <DraftLine state={state} served={served} beside={place.id} />);
}

function Releasing({ again, straight, candidateId, releases, line, places, place, schema, own, address, frame }: ReleaseAreaProps & { again: Again; straight: Straight; candidateId: string }) {
  const session = useMemo(() => new ReleaseSession({ candidateId, gateway: releases, recovery: line.keep('copy') }), [candidateId, releases, line]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  useEffect(() => {
    const publish = straight.current === candidateId;
    straight.current = null;
    void session.open().then(() => { if (publish) return session.publishNow(); });
    const look = () => { if (document.visibilityState === 'visible') void session.look(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', look);
    return () => { session.close(); clearInterval(every); removeEventListener('focus', look); };
  }, [session]);
  const preview = useMemo<PreviewAdapter>(() => ({
    pages: recordId => { const page = recordId ? own(recordId) : undefined; return page ? [page] : []; },
    async render({ path, source }) {
      if (source.kind !== 'candidate') throw new Error('Only a fixed copy can be shown here');
      const html = await releases.page(source.candidateId, source.side, path);
      if (html === null) throw new Error('This page can’t be shown');
      return { html, occurrences: [] };
    },
    showing: async () => [],
  }), [releases, own]);
  const c = state.candidate, from = c?.included.find(i => !onlyNamed(i))?.recordId; // One with pages, if there is any.
  const { place: its, to } = homeOf(places, c?.destination, place), source = c?.brings && 'from' in c.brings ? c.brings.from : undefined, able = prepares(its), strange = c && !its ? c.destination.id : null;
  // Someone may have been let in there since this page asked, as when a colleague sends them the address of a copy.
  useEffect(() => { if (strange) asks.get(releases)?.(); }, [releases, strange]);
  return frame(<ReleaseScreen session={session} schema={schema} preview={preview} finding={from !== undefined && own(from) === undefined} open={its?.private ? openAt(its) : undefined} stage={its?.private === undefined ? undefined : { look: () => releases.preview({ candidateId }), end: () => releases.endPreview({ candidateId }) }} beside={its && besideOf(places, its.id)} again={source && its && able ? { label: `Bring ${source.label} to ${its.label}`, href: bringAt(source.id, its.id) } : undefined} back={from && !c?.brings ? { label: 'Back to the draft', href: addressOf(address, from) } : to ? { label: `Releases of ${to.label}`, href: to.href } : { label: 'Releases', href: RELEASES }}
    {...(able ? { onRebuild: (changes: Change[], design: string | undefined) => { again.current = { changes, design }; go(reviewAt(from ?? changes[0]!.recordId, undefined, to?.id)); } } : {})} />,
    c?.serving ? <span><b>{c.destination.label}</b> serves {c.serving.releaseId}{state.fresh ? '' : ', last time we looked'}</span> : <span>Fixed copy</span>);
}
