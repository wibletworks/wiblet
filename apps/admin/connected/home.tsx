import { useEffect, useMemo, useState } from 'react';
import { Card, Empty, Notice, Notices, PageHead, PreviewFrame, Row, Rows, Status, Waiting, type IconName, type PreviewAdapter, type PreviewSource, type WaitingCopy } from '../src/index.ts';
import type { Person } from './connection.ts';
import { needsOf, recentOf } from './home.ts';
import { standing, whole, type Site } from './pages.tsx';
import type { Changes } from './release-area.tsx';
import type { Place, Releases } from './release-connection.ts';
import { titleOf } from './site-preview.ts';

export const HOME = '#/home';
/** So many of what waits is listed. The rest is where it always is. */
const FEW = 8, nothing = () => {};
const ICONS: { [part: string]: IconName } = { pages: 'page', menus: 'menu', details: 'details', design: 'design' };

export interface HomeProps extends Site {
  person: Person; releases: Releases; /** Undefined until that is known. */ place: Place | null | undefined;
  /** What visitors don’t have. Undefined while that isn’t known, or where this person can’t compare. */ changes: Changes | undefined;
}
/** Where someone begins: what can go out beside what visitors see, then what needs them, then what they had open last. */
export function Home(p: HomeProps) {
  const { collections, state: { content, failed }, address, place, releases, changes, person } = p, all = useMemo(() => content ? whole(p) : undefined, [p.template, collections, content]);
  const copies = useCopies(releases, place), recent = useMemo(() => recentOf(person.id), [person.id]);
  const again = <button type="button" className="wb-button" onClick={() => void p.store.read()}>Try again</button>;
  if (!content) return <><PageHead title="Home" /><div className="wb-body wb-home">{failed ? <div role="alert"><Empty title="Can’t read the site." action={again}>The server didn’t answer. Nothing you wrote is lost.</Empty></div> : <Waiting label="Reading the site…" rows={4} />}</div></>;
  const named = { entries: content.entries, collections }, kind = (id: string) => collections.find(c => c.id === content.entries[id]?.collection)?.label;
  const needs = copies === undefined ? undefined : needsOf({ all: all ?? null, content, collections, copies: copies ?? [], place: place ?? null, me: person.name, address });
  const last = recent.filter(id => content.entries[id]);
  return <><PageHead title="Home" />
    <div className="wb-body wb-home">
      {place && <Out {...{ place, releases, changes }} name={id => content.entries[id] ? titleOf(named, id) : undefined} />}
      {/* Both lists come together, so that the second never moves. */}
      {needs === undefined ? <Waiting label="Looking for what needs you…" rows={4} /> : <>
        <Rows label="Needs you" count={needs.length || undefined}>{needs.length ? needs.slice(0, FEW).map(n => <Row key={`${n.href} ${n.detail}`} title={n.title} detail={n.detail} icon={n.icon} href={n.href} status={<span className="wb-slot"><Status tone={n.tone}>{n.status}</Status></span>} />) : <Row title="Nothing needs you now." />}</Rows>
        {needs.length > FEW && <p className="wb-after">{needs.length - FEW === 1 ? '1 more is' : `${needs.length - FEW} more are`} marked in the lists on the left.</p>}
        {last.length > 0 && <Rows label="Where you left off">{last.map(id => <Row key={id} title={titleOf(named, id)} detail={kind(id)} icon={ICONS[collections.find(c => c.id === content.entries[id]!.collection)?.part ?? ''] ?? 'entries'} href={address(id)} status={<span className="wb-slot">{standing(changes, id)}</span>} />)}</Rows>}</>}
    </div>
    <Notices>{failed && <Notice actions={again}>Can’t read the site. What you see may be out of date.</Notice>}</Notices></>;
}

/** Copies that wait for someone. Undefined until the first answer, and null when there was none. */
function useCopies(releases: Releases, place: Place | null | undefined): WaitingCopy[] | null | undefined {
  const [copies, setCopies] = useState<WaitingCopy[] | null | undefined>(undefined), id = place?.id;
  useEffect(() => {
    if (place === undefined) return;
    if (!id) return setCopies([]);
    let turn = 0;
    const look = () => { if (document.visibilityState !== 'visible') return; const mine = ++turn; releases.waiting(id).then(c => { if (mine === turn) setCopies(c); }, () => { if (mine === turn) setCopies(was => was ?? null); }); };
    look();
    const every = setInterval(look, 30_000);
    addEventListener('focus', look);
    return () => { turn = Infinity; clearInterval(every); removeEventListener('focus', look); };
  }, [releases, id, place === undefined]);
  return copies;
}

/** What can go out, beside the front page as visitors have it. */
function Out({ place, releases, changes, name }: { place: Place; releases: Releases; changes: Changes | undefined; name(id: string): string | undefined }) {
  const prepares = place.may.includes('prepare'), ids = [...changes?.keys() ?? []], names = ids.flatMap(id => name(id) ?? []), few = names.slice(0, 3), more = ids.length - few.length;
  /** The front page visitors have. Undefined until it is read, and null when there is none. It is read again once something has gone out. */
  const [page, setPage] = useState<string | null | undefined>(undefined), sent = changes?.size;
  useEffect(() => { let here = true; releases.servedPage('/', place.id).then(html => { if (here) setPage(html); }, () => { if (here) setPage(was => was ?? null); }); return () => { here = false; }; }, [releases, place.id, sent]);
  const adapter = useMemo((): PreviewAdapter => ({ pages: () => [], showing: async () => [], render: async () => ({ html: page!, occurrences: [] }) }), [page]);
  const source = useMemo<PreviewSource>(() => ({ kind: 'served', destinationId: place.id }), [place.id]);
  return <div className="wb-out"><Card title={prepares ? 'Ready to publish' : place.label}>
    <div className="wb-ready">{!prepares ? <><p>Someone else publishes to {place.label}. What you save waits in the draft until they do.</p></>
      : changes === undefined ? <p role="status">Comparing the draft with {place.label}…</p>
        : ids.length ? <><p><b>{ids.length === 1 ? '1 thing isn’t' : `${ids.length} things aren’t`} on {place.label} yet, or {ids.length === 1 ? 'has' : 'have'} changed since.</b></p><p>{few.join(', ')}{more > 0 && `${few.length ? ' and ' : ''}${more} more`}.</p></>
          : <p><b>{place.label} has everything.</b> What you change next shows here.</p>}
      {prepares && <a className="wb-button" data-main={ids.length ? '' : undefined} href="#/changes" style={ids.length ? undefined : { visibility: 'hidden' }}>{place.alone ? 'Review and publish' : 'Review changes'}</a>}</div></Card>
    <figure><figcaption><span>What visitors see on {place.label}</span><a href={place.url} target="_blank" rel="noreferrer">Open the site</a></figcaption>
      {/* Only to look at, so the keyboard and a click go past it. */}
      <div className="wb-live" inert>{page ? <PreviewFrame adapter={adapter} recordId="" path="/" source={source} mode="browse" fit="desktop" title={`The front page on ${place.label}`} pointing={null} label="" nameFields={() => ''} reveal={0} focus={0} onPoint={nothing} onKey={nothing} onBrowse={nothing} /> : page === null && <p>Nothing is at its front page yet.</p>}</div></figure></div>;
}
