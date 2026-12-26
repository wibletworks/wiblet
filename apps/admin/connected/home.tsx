import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, Empty, Notice, Notices, PageHead, PreviewFrame, Row, Rows, Status, Waiting, type PreviewAdapter, type PreviewSource } from '../src/index.ts';
import type { Person } from './connection.ts';
import { FirstVisit, stepsOf, useFirstVisit } from './first-visit.tsx';
import { ICONS, needsOf, recentOf, type Copy } from './home.ts';
import { standing, type Site } from './pages.tsx';
import type { Answered, Changes } from './release-area.tsx';
import { openAt, prepares } from './places.ts';
import type { Place, Releases } from './release-connection.ts';
import { listed, settled, titleOf } from './site-preview.ts';
import { useAway, useKept, useWhole } from './use-site-code.ts';

export const HOME = '#/home';
/** So many of what waits is listed. The rest is where it always is. */
const FEW = 8, nothing = () => {};

export interface HomeProps extends Site {
  person: Person; releases: Releases; owns: boolean; /** What the site is called. */ name: string; /** The addresses of the settings that this person has. */ settings: string[];
  /** Where they take part, and which of those their changes go to. Undefined until that is known, and for an owner without any also until it is known whether publishing is on. `late` once that has taken too long. */ places: Place[] | undefined; place: Place | null | undefined; late: boolean; /** Publishing is on, though this owner takes part in no stage. */ published?: boolean | undefined;
  /** Which stage the states are about. Left out on a site with one. */ stage?: string | undefined;
  /** What visitors don’t have. Undefined while that isn’t known, or where this person can’t compare. */ changes: Changes | undefined; compared: Answered | undefined;
}
/** Where someone begins: what can go out beside what visitors see, then what needs them, then what they had open last. */
export function Home(p: HomeProps) {
  const { collections, state: { content, failed }, address, places, place, stage, releases, changes, compared, person, owns, late } = p, all = useWhole(p.code, collections, content), away = useAway(p.code);
  const copies = useCopies(releases, places, late), recent = useMemo(() => recentOf(person.id), [person.id]), [every, setEvery] = useState(false), lists = useRef<HTMLDivElement>(null), visit = useFirstVisit({ person: person.id, owns: owns && !p.published, place, ready: !!content });
  // The button that showed the rest is gone, so whoever pressed it goes on at the first of those.
  useEffect(() => { if (every) lists.current?.querySelectorAll<HTMLElement>('.wb-rows a')[FEW]?.focus(); }, [every]);
  /** Undefined until all of it is known, because one that came later would push the rest down. */
  const needs = useKept(useMemo(() => content && all !== undefined ? settled(all, () => needsOf({ all, content, collections, copies: copies?.known ?? [], several: !!stage, owns, address }))?.said : undefined, [all, content, collections, copies, !!stage, owns, address]));
  const off = useMemo(() => new Set(all ? listed(all).off.map(r => r.entry) : []), [all]);
  const again = <button type="button" className="wb-button" onClick={() => void p.store.read()}>Try again</button>;
  if (!content) return <><PageHead title="Home" /><div className="wb-body wb-home">{failed ? <div role="alert"><Empty title="Can’t read the site." action={again}>The server didn’t answer. Nothing you wrote is lost.</Empty></div> : <Waiting label="Reading the site…" rows={4} />}</div></>;
  const named = { entries: content.entries, collections }, kindOf = (id: string) => collections.find(c => c.id === content.entries[id]?.collection);
  const last = recent.filter(id => content.entries[id]), rest = every || !needs ? 0 : needs.length - FEW;
  /** Never say that nothing is there before that is known. */
  const unknown = all === null ? away ? 'The site’s pages and menus can’t be looked through just now. This is tried again by itself.' : 'The site’s template stopped, so its pages and menus can’t be looked through. Whoever looks after its code has to correct that.' : copies?.all === false ? 'The server didn’t say which copies wait for someone. It is asked again by itself.' : undefined;
  /** As their own lists have it: a page can be off the site, and an artist without a page is somewhere only where an exhibition names them. */
  const state = (id: string) => { const kind = kindOf(id); return kind?.part === 'pages' && !all ? null : kind?.part === 'pages' && off.has(id) ? <Status tone="none">Off the site</Status> : kind?.menus && !kind.menus.includes(id) ? <Status tone="none">Not on any page now</Status> : kind?.main || kind?.part || kind?.drawn ? standing(changes, id, stage) : changes?.has(id) && <Status tone="draft">{stage && changes.get(id) === 'new' ? `Not on ${stage} yet` : 'Changed'}</Status>; };
  return <><PageHead title="Home" />
    <div className="wb-body wb-home" ref={lists}>
      {place !== null && <Out key={place?.id ?? ''} several={!!stage} {...{ place, late, releases, changes, compared }} name={id => content.entries[id] ? titleOf(named, id) : undefined} />}
      {visit.shown && <FirstVisit name={p.name} steps={stepsOf({ content, collections, recent, settings: p.settings })} kept={visit.kept} away={failed || !!unknown} onHide={visit.hide} />}
      {/* Both lists come together, so that the second never moves. */}
      {copies === undefined || !needs ? <Waiting label="Looking for what needs you…" rows={4} /> : <>
        {/* While there are first steps to take, it isn’t said that there is nothing to do. */}
        {(needs.length > 0 || unknown || !visit.shown) && <Rows label="Needs you" count={needs.length || undefined}>{needs.slice(0, every ? undefined : FEW).map(n => <Row key={`${n.href} ${n.detail}`} title={n.title} detail={n.detail} icon={n.icon} href={n.href} status={<span className="wb-slot"><Status tone={n.tone}>{n.status}</Status></span>} />)}
          {unknown ? <Row title="Can’t tell all that needs you now." detail={unknown} /> : !needs.length && <Row title="Nothing needs you now." />}</Rows>}
        {rest > 0 && <p className="wb-after"><button type="button" className="wb-button" onClick={() => setEvery(true)}>Show {rest} more</button></p>}
        {last.length > 0 && <Rows label="Where you left off">{last.map(id => <Row key={id} title={titleOf(named, id)} detail={kindOf(id)?.label} icon={ICONS[kindOf(id)?.part ?? ''] ?? 'entries'} href={address(id)} status={<span className="wb-slot" data-stages={stage && ''}>{state(id)}</span>} />)}</Rows>}</>}
    </div>
    <Notices>{failed && <Notice actions={again}>Can’t read the site. What you see may be out of date.</Notice>}</Notices></>;
}

/** Copies that wait for someone, and whether every place said so. Undefined until the first answers. */
function useCopies(releases: Releases, places: Place[] | undefined, late: boolean): { known: Copy[]; all: boolean } | undefined {
  /** What each place said last, or null while it said nothing. */
  const [said, setSaid] = useState<{ [place: string]: Copy[] | null } | undefined>(places === undefined && late ? { '': null } : undefined);
  useEffect(() => {
    if (places === undefined) return late ? setSaid({ '': null }) : undefined;
    // The server says null to someone who has no part in it, so nothing waits for them.
    return often(async () => { const now = await Promise.all(places.map(place => releases.waiting(place.id).then(c => (c ?? []).map(x => ({ ...x, place })), () => undefined))); return () => setSaid(was => Object.fromEntries(places.map(({ id }, n) => [id, now[n] ?? was?.[id] ?? null]))); });
  }, [releases, places, late && places === undefined]);
  return useMemo(() => { const all = said && Object.values(said); return all && { known: all.flatMap(c => c ?? []), all: !all.includes(null) }; }, [said]);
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
function Out({ place, several, late, releases, changes, compared, name }: { place: Place | undefined; several: boolean; late: boolean; releases: Releases; changes: Changes | undefined; compared: Answered | undefined; name(id: string): string | undefined }) {
  const id = place?.id, where = place?.label ?? '', able = prepares(place), ids = [...changes?.keys() ?? []], names = ids.flatMap(id => name(id) ?? []), few = names.slice(0, 3), more = ids.length - few.length;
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
  return <div className="wb-out"><Card title={place && !able ? where : several ? `Ready for ${where}` : 'Ready to publish'}>
    <div className="wb-ready">{!place ? <p role="status">{late ? 'The server didn’t say what is published. Publishing may not be running.' : 'Reading what is published…'}</p>
      : !able ? <p>Others make the copies that go out. One that needs you is in the list below.</p>
        : changes === undefined ? <p role="status">{compared?.lost ? `Can’t compare the draft with ${where} now. This tries again by itself.` : `Comparing the draft with ${where}…`}</p>
          : ids.length ? <><p><b>{ids.length === 1 ? '1 thing isn’t' : `${ids.length} things aren’t`} on {where} yet, or {ids.length === 1 ? 'has' : 'have'} changed since.</b></p><p className="wb-few">{compared?.design && 'The site’s code has a newer page design too. '}{few.join(', ')}{more > 0 && `${few.length ? ' and ' : ''}${more} more`}.</p></>
            : compared?.design ? <p><b>The site’s code has a newer page design.</b> {where} has everything else.</p>
              : <p><b>{where} has everything.</b> What you change next shows here.</p>}
      {(!place || able) && <a className="wb-button" data-main={goes ? '' : undefined} href="#/changes" style={goes ? undefined : { visibility: 'hidden' }}>{place?.alone ? 'Review and publish' : 'Review changes'}</a>}</div></Card>
    <figure><figcaption>{/* Only people with a part in it are let into a private stage, so it has no visitors. */}<span>{place?.private ? `The front page on ${where}` : <>What visitors see{place && ` on ${where}`}</>}</span>{place && <a href={openAt(place)} target="_blank" rel="noreferrer">{several ? `Open ${where}` : 'Open the site'}</a>}</figcaption>
      <div className="wb-live">{page ? <div inert>{/* Only to look at, so the keyboard and a click go past it. */}<PreviewFrame adapter={adapter} recordId="" path="/" source={source} mode="browse" fit="desktop" title={`The front page on ${where}`} pointing={null} label="" nameFields={() => ''} reveal={0} focus={0} onPoint={nothing} onKey={nothing} onBrowse={nothing} /></div>
        : page === false && <p>Can’t show the front page now.</p>}</div></figure></div>;
}
