import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, Empty, Notice, Notices, PageHead, PreviewFrame, Row, Rows, Status, Waiting, type IconName, type PreviewAdapter, type PreviewSource, type WaitingCopy } from '../src/index.ts';
import type { Person } from './connection.ts';
import { needsOf, recentOf } from './home.ts';
import { standing, whole, type Site } from './pages.tsx';
import type { Answered, Changes } from './release-area.tsx';
import type { Place, Releases } from './release-connection.ts';
import { listed, titleOf } from './site-preview.ts';

export const HOME = '#/home';
/** So many of what waits is listed. The rest is where it always is. */
const FEW = 8, nothing = () => {};
const ICONS: { [part: string]: IconName } = { pages: 'page', menus: 'menu', details: 'details', design: 'design' };

export interface HomeProps extends Site {
  person: Person; releases: Releases; owns: boolean;
  /** Undefined until that is known. `late` once that has taken too long. */ place: Place | null | undefined; late: boolean;
  /** What visitors don’t have. Undefined while that isn’t known, or where this person can’t compare. */ changes: Changes | undefined; compared: Answered | undefined;
}
/** Where someone begins: what can go out beside what visitors see, then what needs them, then what they had open last. */
export function Home(p: HomeProps) {
  const { collections, state: { content, failed }, address, place, releases, changes, compared, person, owns, late } = p, all = useMemo(() => content ? whole(p) : undefined, [p.template, collections, content]);
  const copies = useCopies(releases, place, late), recent = useMemo(() => recentOf(person.id), [person.id]), [every, setEvery] = useState(false), lists = useRef<HTMLDivElement>(null);
  // The button that showed the rest is gone, so whoever pressed it goes on at the first of those.
  useEffect(() => { if (every) lists.current?.querySelectorAll<HTMLElement>('.wb-rows a')[FEW]?.focus(); }, [every]);
  const off = useMemo(() => new Set(all ? listed(all).off.map(r => r.entry) : []), [all]);
  const again = <button type="button" className="wb-button" onClick={() => void p.store.read()}>Try again</button>;
  if (!content) return <><PageHead title="Home" /><div className="wb-body wb-home">{failed ? <div role="alert"><Empty title="Can’t read the site." action={again}>The server didn’t answer. Nothing you wrote is lost.</Empty></div> : <Waiting label="Reading the site…" rows={4} />}</div></>;
  const named = { entries: content.entries, collections }, kindOf = (id: string) => collections.find(c => c.id === content.entries[id]?.collection);
  const needs = needsOf({ all: all ?? null, content, collections, copies: copies || [], place: place ?? null, owns, address }), last = recent.filter(id => content.entries[id]), rest = every ? 0 : needs.length - FEW;
  /** Never say that nothing is there before that is known. */
  const unknown = all === null ? 'The site’s template stopped, so its pages and menus can’t be looked through. Whoever looks after its code has to correct that.' : copies === null ? 'The server didn’t say which copies wait for someone. It is asked again by itself.' : undefined;
  /** As their own lists have it: a page can be off the site, and an artist is somewhere only where an exhibition names them. */
  const state = (id: string) => { const kind = kindOf(id); return kind?.part === 'pages' && !all ? null : kind?.part === 'pages' && off.has(id) ? <Status tone="none">Off the site</Status> : kind?.menus && !kind.menus.includes(id) ? <Status tone="none">Not on any page now</Status> : kind?.main || kind?.part ? standing(changes, id) : changes?.has(id) && <Status tone="draft">Changed</Status>; };
  return <><PageHead title="Home" />
    <div className="wb-body wb-home" ref={lists}>
      {place !== null && <Out {...{ place, late, releases, changes, compared }} name={id => content.entries[id] ? titleOf(named, id) : undefined} />}
      {/* Both lists come together, so that the second never moves. */}
      {copies === undefined ? <Waiting label="Looking for what needs you…" rows={4} /> : <>
        <Rows label="Needs you" count={needs.length || undefined}>{needs.slice(0, every ? undefined : FEW).map(n => <Row key={`${n.href} ${n.detail}`} title={n.title} detail={n.detail} icon={n.icon} href={n.href} status={<span className="wb-slot"><Status tone={n.tone}>{n.status}</Status></span>} />)}
          {unknown ? <Row title="Can’t tell all that needs you now." detail={unknown} /> : !needs.length && <Row title="Nothing needs you now." />}</Rows>
        {rest > 0 && <p className="wb-after"><button type="button" className="wb-button" onClick={() => setEvery(true)}>Show {rest} more</button></p>}
        {last.length > 0 && <Rows label="Where you left off">{last.map(id => <Row key={id} title={titleOf(named, id)} detail={kindOf(id)?.label} icon={ICONS[kindOf(id)?.part ?? ''] ?? 'entries'} href={address(id)} status={<span className="wb-slot">{state(id)}</span>} />)}</Rows>}</>}
    </div>
    <Notices>{failed && <Notice actions={again}>Can’t read the site. What you see may be out of date.</Notice>}</Notices></>;
}

/** Copies that wait for someone. Undefined until the first answer, and null while there was none, or publishing says nothing. */
function useCopies(releases: Releases, place: Place | null | undefined, late: boolean): WaitingCopy[] | null | undefined {
  const [copies, setCopies] = useState<WaitingCopy[] | null | undefined>(place === undefined && late ? null : undefined), id = place?.id;
  useEffect(() => {
    if (place === undefined) return late ? setCopies(null) : undefined;
    if (!id) return setCopies([]);
    // The server says null to someone who has no part in it, so nothing waits for them.
    return often(async () => { const said = await releases.waiting(id).then(c => c ?? [], () => undefined); return () => setCopies(was => said ?? was ?? null); });
  }, [releases, id, place === undefined, late && place === undefined]);
  return copies;
}
/** Asks now, every 30 seconds and on coming back to the window. Only the newest answer counts. */
function often(ask: () => Promise<() => void>): () => void {
  let turn = 0;
  const look = async () => { if (document.visibilityState !== 'visible') return; const mine = ++turn, use = await ask(); if (mine === turn) use(); };
  void look();
  const every = setInterval(look, 30_000);
  addEventListener('focus', look);
  return () => { turn = Infinity; clearInterval(every); removeEventListener('focus', look); };
}

/** What can go out, beside the front page as visitors have it. It keeps its room while nothing is known yet. */
function Out({ place, late, releases, changes, compared, name }: { place: Place | undefined; late: boolean; releases: Releases; changes: Changes | undefined; compared: Answered | undefined; name(id: string): string | undefined }) {
  const id = place?.id, where = place?.label ?? '', prepares = !!place?.may.includes('prepare'), ids = [...changes?.keys() ?? []], names = ids.flatMap(id => name(id) ?? []), few = names.slice(0, 3), more = ids.length - few.length;
  /** The front page visitors have. Undefined until it is read, and false while it can’t be. It is read again once something has gone out, and no oftener, because the server reads the whole release for it. */
  const [page, setPage] = useState<string | false | undefined>(undefined), first = useRef<number>(undefined);
  // What is served when the first comparison comes is what the first reading got. After one that didn’t come nobody knows, so it is read again.
  if (first.current === undefined) first.current = compared?.serving ?? (compared?.lost ? -1 : undefined);
  const sent = compared?.serving === first.current ? undefined : compared?.serving;
  useEffect(() => {
    if (id === undefined) return;
    let read = false;
    return often(async () => { const said = read ? null : await releases.servedPage('/', id).catch(() => null); return () => { if (said) { read = true; setPage(said); } else if (!read) setPage(was => was || false); }; });
  }, [releases, id, sent]);
  const adapter = useMemo((): PreviewAdapter => ({ pages: () => [], showing: async () => [], render: async () => ({ html: page || '', occurrences: [] }) }), [page]);
  const source = useMemo<PreviewSource>(() => ({ kind: 'served', destinationId: id ?? '' }), [id]), goes = ids.length > 0 || !!compared?.design;
  return <div className="wb-out"><Card title={!place || prepares ? 'Ready to publish' : where}>
    <div className="wb-ready">{!place ? <p role="status">{late ? 'The server didn’t say what is published. Publishing may not be running.' : 'Reading what is published…'}</p>
      : !prepares ? <p>Others make the copies that go out. One that needs you is in the list below.</p>
        : changes === undefined ? <p role="status">{compared?.lost ? `Can’t compare the draft with ${where} now. This tries again by itself.` : `Comparing the draft with ${where}…`}</p>
          : ids.length ? <><p><b>{ids.length === 1 ? '1 thing isn’t' : `${ids.length} things aren’t`} on {where} yet, or {ids.length === 1 ? 'has' : 'have'} changed since.</b></p><p className="wb-few">{compared?.design && 'The site’s code has a newer page design too. '}{few.join(', ')}{more > 0 && `${few.length ? ' and ' : ''}${more} more`}.</p></>
            : compared?.design ? <p><b>The site’s code has a newer page design.</b> {where} has everything else.</p>
              : <p><b>{where} has everything.</b> What you change next shows here.</p>}
      {(!place || prepares) && <a className="wb-button" data-main={goes ? '' : undefined} href="#/changes" style={goes ? undefined : { visibility: 'hidden' }}>{place?.alone ? 'Review and publish' : 'Review changes'}</a>}</div></Card>
    <figure><figcaption><span>What visitors see{place && ` on ${where}`}</span>{place && <a href={place.url} target="_blank" rel="noreferrer">Open the site</a>}</figcaption>
      <div className="wb-live">{page ? <div inert>{/* Only to look at, so the keyboard and a click go past it. */}<PreviewFrame adapter={adapter} recordId="" path="/" source={source} mode="browse" fit="desktop" title={`The front page on ${where}`} pointing={null} label="" nameFields={() => ''} reveal={0} focus={0} onPoint={nothing} onKey={nothing} onBrowse={nothing} /></div>
        : page === false && <p>Can’t show the front page now.</p>}</div></figure></div>;
}
