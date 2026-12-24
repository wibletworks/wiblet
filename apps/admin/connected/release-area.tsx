import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { DraftLine, DraftSession, ReleaseList, ReleaseScreen, ReleaseSession, ReviewChanges, type Change, type DraftGateway, type PageLink, type PreviewAdapter, type RecordSchema, type RecoveryStore, type Served } from '../src/index.ts';
import type { Line, Place, Releases } from './release-connection.ts';

/** Addresses in this area. Null for one that belongs to the rest of the Workbench. */
export type ReleaseRoute = { at: 'review'; recordId: string; fieldId: string | undefined } | { at: 'copy'; candidateId: string } | { at: 'history' };
export function releaseRoute(hash: string): ReleaseRoute | null {
  const review = /^#\/review\/([\w-]{1,100})(?:\/([\w-]{1,100}))?$/.exec(hash);
  if (review) return { at: 'review', recordId: review[1]!, fieldId: review[2] };
  const copy = /^#\/releases\/([\w-]{1,100})$/.exec(hash);
  return copy ? { at: 'copy', candidateId: copy[1]! } : hash === '#/releases' ? { at: 'history' } : null;
}

/** Where this person may publish. Undefined until known, null if this server doesn’t publish or they take no part. */
export function usePlace(releases: Releases): Place | null | undefined {
  const [place, setPlace] = useState<Place | null | undefined>(undefined);
  useEffect(() => {
    let here = true, wait = 1000, timer: ReturnType<typeof setTimeout>;
    const ask = () => releases.places().then(p => { if (here) setPlace(p[0] ?? null); }, () => { if (here) timer = setTimeout(ask, wait = Math.min(wait * 2, 15_000)); });
    void ask();
    return () => { here = false; clearTimeout(timer); };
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

/** A finished page. It has no marks, so nothing on it can be chosen. */
export async function servedPreview(releases: Releases, path: string) {
  const html = await releases.servedPage(path);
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
  open(recordId: string): { gateway: DraftGateway; recovery: RecoveryStore };
  /** Where the status line goes. */
  frame(content: React.ReactNode, status: React.ReactNode): React.ReactNode;
}

/** Values handed from an outdated copy to the next comparison. */
let rebuild: Change[] | null = null;
const go = (hash: string) => { location.hash = hash; };
const toCopy = (id: string) => go(`#/releases/${id}`);

export function ReleaseArea(p: ReleaseAreaProps) {
  switch (p.route.at) {
    case 'review': return <Reviewing key={`${p.route.recordId}/${p.route.fieldId ?? ''}`} {...p} recordId={p.route.recordId} fieldId={p.route.fieldId} />;
    case 'copy': return <Releasing key={p.route.candidateId} {...p} candidateId={p.route.candidateId} />;
    case 'history': return p.frame(<ReleaseList destination={p.place} gateway={p.releases} mayPrepare={p.place.may.includes('prepare')} recovery={p.line.keep('restore')} onFrozen={toCopy} />, <span>Releases of <b>{p.place.label}</b></span>);
  }
}

function Reviewing({ recordId, fieldId, releases, line, place, schema, open, frame }: ReleaseAreaProps & { recordId: string; fieldId: string | undefined }) {
  const session = useMemo(() => new DraftSession({ draftId: recordId, ...open(recordId), merges: schema.fields.filter(f => f.type === 'long-text').map(f => f.id) }), [recordId]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  const served = useServed(releases, recordId, true);
  const recovery = useMemo(() => line.keep('review'), [line]);
  const [initial] = useState(() => { const from = rebuild; rebuild = null; return from ?? (fieldId ? [{ recordId, fieldId }] : []); });
  useEffect(() => {
    void session.open();
    const look = () => { if (document.visibilityState === 'visible') void session.refresh(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', look); addEventListener('visibilitychange', look);
    return () => { session.close(); clearInterval(every); removeEventListener('focus', look); removeEventListener('visibilitychange', look); };
  }, [session]);
  const unsettled = { [recordId]: Object.fromEntries(state.unsaved.map(f => [f, state.conflicts[f] ? 'conflict' as const : 'unsaved' as const])) };
  return frame(state.phase === 'loading' ? <p className="wb-loading" role="status">Opening the draft…</p>
    : <ReviewChanges recordId={recordId} destinationId={place.id} schema={schema} gateway={releases} recovery={recovery} initial={initial} unsettled={unsettled} draftRevision={state.revision}
      back={{ label: 'Back to the draft', href: `#/exhibitions/${recordId}` }} onFrozen={toCopy} />, <DraftLine state={state} served={served} />);
}

function Releasing({ candidateId, releases, line, schema, own, frame }: ReleaseAreaProps & { candidateId: string }) {
  const session = useMemo(() => new ReleaseSession({ candidateId, gateway: releases, recovery: line.keep('copy') }), [candidateId, releases, line]);
  const state = useSyncExternalStore(session.subscribe, session.get);
  useEffect(() => {
    void session.open();
    const look = () => { if (document.visibilityState === 'visible' && !session.get().doing && !session.get().uncertain) void session.refresh(); };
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
  const c = state.candidate, from = c?.included[0]?.recordId;
  return frame(<ReleaseScreen session={session} schema={schema} preview={preview} back={from ? { label: 'Back to the draft', href: `#/exhibitions/${from}` } : { label: 'Releases', href: '#/releases' }}
    onRebuild={changes => { rebuild = changes; go(`#/review/${changes[0]!.recordId}`); }} />,
    c?.serving ? <span><b>{c.destination.label}</b> serves {c.serving.releaseId}{state.fresh ? '' : ', last time we looked'}</span> : <span>Fixed copy</span>);
}
