import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { DraftLine, DraftSession, Empty, PAGE, PageHead, ReleaseList, ReleaseScreen, ReleaseSession, ReviewChanges, type Body, type Change, type Chosen, type DraftGateway, type PageLink, type PreviewAdapter, type RecordSchema, type RecoveryStore, type Served } from '../src/index.ts';
import type { Line, Place, Releases } from './release-connection.ts';

/** Addresses in this area. Null for one that belongs to the rest of the Workbench. */
export type ReleaseRoute = { at: 'review'; /** Null for all of someone’s changes. */ recordId: string | null; fieldId: string | undefined } | { at: 'copy'; candidateId: string } | { at: 'history' };
export function releaseRoute(hash: string): ReleaseRoute | null {
  if (hash === '#/changes') return { at: 'review', recordId: null, fieldId: undefined };
  const review = /^#\/review\/([\w-]{1,100})(?:\/([\w-]{1,100}))?$/.exec(hash);
  if (review) return { at: 'review', recordId: review[1]!, fieldId: review[2] };
  const copy = /^#\/releases\/([\w-]{1,100})$/.exec(hash);
  return copy ? { at: 'copy', candidateId: copy[1]! } : hash === '#/releases' ? { at: 'history' } : null;
}

/** Where this person may publish. Undefined until known, null if this server doesn’t publish or they take no part. */
export function usePlace(releases: Releases): Place | null | undefined {
  const [place, setPlace] = useState<Place | null | undefined>(undefined);
  useEffect(() => {
    let here = true, known = false, wait = 1000, timer: ReturnType<typeof setTimeout>;
    const ask = () => releases.places().then(p => { known ||= !!p[0]; if (here) setPlace(was => { const now = p[0] ?? null; return JSON.stringify(now) === JSON.stringify(was) ? was : now; }); },
      () => { if (here && !known) timer = setTimeout(ask, wait = Math.min(wait * 2, 15_000)); });
    // Publishing is set up in a terminal, and who may do what changes with who is here. So ask again on coming back.
    const back = () => { clearTimeout(timer); void ask(); };
    void ask(); addEventListener('focus', back);
    return () => { here = false; clearTimeout(timer); removeEventListener('focus', back); };
  }, [releases]);
  return place;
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
/** The rest of what a comparison said: whether the last one didn’t come, whether a newer page design waits, and which release was served. After one that didn’t come, the last two stand. */
export interface Compared { lost: boolean; design: boolean; serving?: number | undefined }
const standing = (live: Body | undefined) => !live || !Object.keys(live).length || (Object.hasOwn(live, PAGE.path) && !live[PAGE.path]) ? 'new' as const : 'changed' as const;
/** The entries that differ from what is served, as far as this person can see. Undefined until it is known, and while there is nowhere to send them. Asked again on coming back, when `when` changes, and now and then. */
export function useChanges(releases: Releases, destinationId: string | null, when: string, tell?: (say: (was: Compared | undefined) => Compared) => void): Changes | undefined {
  const [changed, setChanged] = useState<Changes>(), look = useRef<() => unknown>(() => {});
  useEffect(() => {
    if (!destinationId) return setChanged(undefined);
    let here = true, asking = false, missed = false;
    look.current = async () => {
      if (!here || document.visibilityState !== 'visible') return;
      if (asking) return void (missed = true); // The whole site is compared, and a large one takes a moment, so never ask twice at once.
      asking = true;
      const said = await releases.compare({ destinationId }).catch(() => undefined);
      asking = false;
      if (here) tell?.(was => said === undefined ? { lost: true, design: !!was?.design, serving: was?.serving } : { lost: false, design: !!said?.design, serving: said?.serving.generation });
      if (here && said !== undefined) setChanged(said ? new Map(said.differences.map(({ recordId: id }) => [id, standing(said.records[id])])) : undefined); // Without an answer the last one stands.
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
  const gateway = useMemo<Releases>(() => ({ ...releases, async compare(asked) { const said = await releases.compare(asked); last.current = JSON.stringify(said); return said; } }), [releases]);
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
  place: Place;
  schema: RecordSchema;
  /** The record’s own page. */
  own(recordId: string): PageLink;
  /** Where one entry is edited. Left out, that is an exhibition’s address. An entry of another collection has its own. */
  address?(recordId: string): string;
  /** What the lists call an entry. */
  title?(recordId: string): string | undefined;
  open(recordId: string): { gateway: DraftGateway; recovery: RecoveryStore };
  /** Where the status line goes. */
  frame(content: React.ReactNode, status: React.ReactNode): React.ReactNode;
}

/** What someone chose on each review and hasn’t sent. It ends with their connection, and is never written anywhere. */
const reviews = new WeakMap<Line, Map<string, Chosen>>();
function memoryOf(line: Line, recordId: string | null, fieldId: string | undefined) {
  const all = reviews.get(line) ?? new Map<string, Chosen>(), key = `${recordId ?? ''}/${fieldId ?? ''}`;
  reviews.set(line, all);
  return { load: () => all.get(key) ?? null, store: (c: Chosen | null) => { if (c) all.set(key, c); else all.delete(key); } };
}
/** “Just this change” means just that, also after an earlier look at it with more ticked. */
export const justThis = (line: Line, recordId: string, fieldId: string) => memoryOf(line, recordId, fieldId).store(null);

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
  switch (p.route.at) {
    case 'review': return !p.place.may.includes('prepare') ? p.frame(<><PageHead title={p.route.recordId === null ? 'Changes' : 'Review changes'} /><Empty title={`You can’t prepare a release for ${p.place.label}`}>Ask a site administrator if you need to.</Empty></>, <span>{p.place.label}</span>)
      : p.route.recordId === null ? <Everything {...p} straight={straight} /> : <Reviewing key={`${p.route.recordId}/${p.route.fieldId ?? ''}`} {...p} again={again} straight={straight} recordId={p.route.recordId} fieldId={p.route.fieldId} />;
    case 'copy': return <Releasing key={p.route.candidateId} {...p} again={again} straight={straight} candidateId={p.route.candidateId} />;
    case 'history': return p.frame(<ReleaseList destination={p.place} gateway={p.releases} mayPrepare={p.place.may.includes('prepare')} recovery={p.line.keep('restore')} onFrozen={toCopy} />, <span>Releases of <b>{p.place.label}</b></span>);
  }
}

/** All of someone’s changes, wherever they are. No draft is open here, so an entry with unsent work in this tab is left to its own screen. */
function Everything({ straight, releases, line, place, schema, address, title, frame }: ReleaseAreaProps & { straight: Straight }) {
  const recovery = useMemo(() => line.keep('review'), [line]), memory = useMemo(() => memoryOf(line, null, undefined), [line]);
  const { gateway, changed } = useWatch(releases, null, place.id), [kept] = useState(() => line.keptIn().map(id => { const name = title?.(id); return name === undefined ? { recordId: id, name: 'something you can’t open now' } : { recordId: id, name, href: addressOf(address, id) }; }));
  return frame(<ReviewChanges recordId={null} destinationId={place.id} schema={schema} gateway={gateway} recovery={recovery} memory={memory} unsettled={{}} kept={kept} draftRevision={changed}
    onFrozen={(id, publish) => { straight.current = publish ? id : null; toCopy(id); }} />, <span>Changes for <b>{place.label}</b></span>);
}

function Reviewing({ again, straight, recordId, fieldId, releases, line, place, schema, address, open, frame }: ReleaseAreaProps & { again: Again; straight: Straight; recordId: string; fieldId: string | undefined }) {
  const session = useMemo(() => new DraftSession({ draftId: recordId, ...open(recordId), merges: schema.fields.filter(f => f.type === 'long-text').map(f => f.id) }), [recordId]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const served = useServed(releases, recordId, true);
  const recovery = useMemo(() => line.keep('review'), [line]);
  const [from] = useState(() => { const was = again.current; again.current = null; return was ?? { changes: fieldId ? [{ recordId, fieldId }] : undefined, design: undefined }; });
  const memory = useMemo(() => { const m = memoryOf(line, recordId, fieldId); if (from.changes && !fieldId) m.store(null); return m; }, []); // Starting a copy again brings its own choices.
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
    : <ReviewChanges recordId={recordId} destinationId={place.id} schema={schema} gateway={gateway} recovery={recovery} memory={memory} initial={from.changes} initialDesign={from.design} unsettled={unsettled} draftRevision={state.revision + changed}
      back={{ label: 'Back to the draft', href: addressOf(address, recordId) }} onFrozen={(id, publish) => { straight.current = publish ? id : null; toCopy(id); }} />, <DraftLine state={state} served={served} />);
}

function Releasing({ again, straight, candidateId, releases, line, place, schema, own, address, frame }: ReleaseAreaProps & { again: Again; straight: Straight; candidateId: string }) {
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
    pages: recordId => recordId ? [own(recordId)] : [],
    async render({ path, source }) {
      if (source.kind !== 'candidate') throw new Error('Only a fixed copy can be shown here');
      const html = await releases.page(source.candidateId, source.side, path);
      if (html === null) throw new Error('This page can’t be shown');
      return { html, occurrences: [] };
    },
    showing: async () => [],
  }), [releases, own]);
  const c = state.candidate, from = c?.included.find(i => !i.kind)?.recordId; // One with pages, if there is any.
  return frame(<ReleaseScreen session={session} schema={schema} preview={preview} back={from ? { label: 'Back to the draft', href: addressOf(address, from) } : { label: 'Releases', href: '#/releases' }}
    {...(place.may.includes('prepare') ? { onRebuild: (changes: Change[], design: string | undefined) => { again.current = { changes, design }; go(`#/review/${from ?? changes[0]!.recordId}`); } } : {})} />,
    c?.serving ? <span><b>{c.destination.label}</b> serves {c.serving.releaseId}{state.fresh ? '' : ', last time we looked'}</span> : <span>Fixed copy</span>);
}
