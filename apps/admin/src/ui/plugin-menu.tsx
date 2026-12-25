import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addressOf, asksMenu, asksPage, hasMenu, nearest, onStage, placeWithout, readNavigation, readPage, trailOf, viewOf, withoutNumbers, type Asks, type Navigation, type Offer, type Place, type Route, type Stage } from '../plugin-navigation.ts';
import { Icon } from './icons.tsx';
import { Caution, Empty, Waiting } from './parts.tsx';

// Where one can go in a plugin, drawn from what the server says it has: ../plugin-navigation.ts. A plugin draws none of this and can’t change
// how it looks. ../../plugin-parts.md is for whoever writes one.

export const STAGE_NAMES: { [stage in Stage]: string } = { production: 'Production', test: 'Test', dev: 'Development' };
/** More entries than this and there is a field to find one in. */
const LONG = 12;

/** Which stage everything here is about. With one there is nothing to choose: Production goes without saying, and another is only named. */
function StagePick({ of, at, onPick, quiet, held }: { of: Stage[]; at: Stage; onPick(stage: Stage): void; quiet?: boolean; /** Someone just chose with it, and another screen has it now. */ held: React.RefObject<Stage | null> }) {
  const pick = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => { if (held.current && document.activeElement === document.body) pick.current?.focus(); }, []);
  return of.length < 2 ? at === 'production' ? null : <span className="wb-stage-name">{STAGE_NAMES[at]}</span> :
  <select ref={pick} className={quiet ? undefined : 'wb-by'} aria-label="Stage" value={at} data-other={at === of[0] ? undefined : ''} onChange={e => onPick(e.currentTarget.value as Stage)}>{of.map(s => <option key={s} value={s}>{STAGE_NAMES[s]}</option>)}</select>;
}

const Second = createContext<{ name: string; here: string; menu: boolean; open: boolean; toggle(): void; button: React.RefObject<HTMLButtonElement | null>; alone: React.ReactNode; /** The way back, before the title. */ crumb: { label: string; href: string } | null } | null>(null);

interface MenuProps {
  at: Route; /** What the plugin is called in the sidebar, for as long as there is no menu to say it. */ name: string;
  /** Sends this for the plugin of `at` and gives back what the server answered, or fails when it didn’t. */ ask(what: Asks): Promise<unknown>;
  /** A number that goes up when the menu is to be read again, such as after something was moved. */ again?: number;
  /** `instead` puts the address in the place of the one that is there, so that Back doesn’t lead to where nothing is. */ onGo(address: string, instead?: boolean): void;
  /** What was just done, which can name people. It is there for as long as they may see the page. */ notices?: React.ReactNode; /** Open at first, where it opens over the screen. */ start?: boolean;
  /** Draws the screen, for where someone is and the page there. Without a page it is the settings of all. */ children(at: Route, place: Place | null): React.ReactNode;
}

/**
 * What the server says someone has here. It is undefined while it is asked, and null when there is nothing for them or no answer. An answer belongs to the stage, or to the
 * page, that was asked for: one that comes late is for nobody. This is never handed in from outside, because then something from before could be.
 *
 * No answer isn’t the same as a no. What was there stays then, and only the numbers go, because they would be a guess. It never keeps out an answer that is still to come.
 */
function useAnswers({ at, ask, again = 0 }: Pick<MenuProps, 'at' | 'ask' | 'again'>) {
  const [got, setGot] = useState<{ stage: Stage; nav: Navigation | null } | null>(null), [one, setOne] = useState<{ of: string; place: Place | null; failed?: boolean } | null>(null), [tries, setTries] = useState(0), [noes, setNoes] = useState(0), send = useRef(ask);
  useLayoutEffect(() => { send.current = ask; });
  /** Only a page that the menu hasn’t got for anything. One that it has for other things isn’t there for this one. */
  const { plugin, stage, page, thing } = at, nav = got?.stage === stage ? got.nav : undefined, of = nav && page && !nav.groups.some(g => g.items.some(i => i.page === page)) ? `${stage} ${page} ${thing}` : null;
  // Asked again for each page that is opened. The newest answer counts, and none after it that was asked for before.
  const menu = useRef({ asked: 0, had: 0, of: stage as string | null }), sub = useRef({ asked: 0, had: 0, of });
  useLayoutEffect(() => { menu.current.of = stage; sub.current.of = of; return () => { menu.current.of = sub.current.of = null; }; }, [stage, of]);
  const answers = (its: typeof menu.current, of: string, asks: Asks, had: (x: unknown) => void, failed: () => void) => { const n = ++its.asked; send.current(asks).then(x => { if (its.of === of && n > its.had) { its.had = n; had(x); } }, () => { if (its.of === of && n > its.had && n === its.asked) failed(); }); };
  useEffect(() => answers(menu.current, stage, asksMenu(stage), x => { const nav = readNavigation(x, { plugin, stage }); setGot({ stage, nav }); if (!nav) { sub.current.had = sub.current.asked; setOne(null); setNoes(n => n + 1); /* What was asked before the no is for nobody, and is asked again if there is a menu after it. */ } },
    () => setGot(was => ({ stage, nav: was?.stage === stage && was.nav ? withoutNumbers(was.nav) : null }))), [plugin, stage, page, thing, again, tries]);
  useEffect(() => { if (of && page) answers(sub.current, of, asksPage(stage, page, thing), x => setOne({ of, place: readPage(x, { plugin, stage, page, thing }) }),
    () => setOne(was => ({ of, failed: true, place: was?.of === of && was.place ? placeWithout(was.place) : null }))); }, [plugin, of, again, tries, noes]);
  useEffect(() => () => setOne(null), [of]); // Whoever comes back to a page asks again.
  const its = one && one.of === of ? one : null;
  return { nav, sub: its?.place ?? null, asking: !!of && !its, failed: !!its?.failed && !its.place, retry: () => { setGot(null); setOne(null); setTries(t => t + 1); } };
}

/**
 * A plugin’s screens, with its own menu on the sheet beside them. The sidebar stays as it is, so going to a plugin and back moves nothing there.
 * Where there is little room, and on a phone, the menu opens over the screen from a button with the name of what is chosen in it. A press beside it, its own button or
 * Escape closes it. One page about one thing has no menu: `PluginHead` then has the stage and the settings.
 *
 * It asks for the menu itself, for the address it is given, and for a page that the menu hasn’t got. The names and numbers of another stage are never kept while one is
 * read. The place of the menu stays, with the choice of a stage in it.
 *
 * `who` is whatever changes when the person, their session or what they were granted does. All that was typed, read or remembered here goes with it, and so do the screens.
 */
export const WithMenu = ({ who, ...rest }: MenuProps & { who: string }) => <Menu key={`${rest.at.plugin} ${who}`} {...rest} />;
function Menu({ at, name, ask, again, onGo, notices, start = false, children }: MenuProps) {
  const { nav, sub, asking, failed, retry } = useAnswers({ at, ask, ...(again === undefined ? {} : { again }) });
  const [open, setOpen] = useState(start), [text, setText] = useState(''), button = useRef<HTMLButtonElement>(null), side = useRef<HTMLElement>(null), past = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) (side.current?.querySelector<HTMLElement>('[aria-current]') ?? side.current?.querySelector<HTMLElement>('div a'))?.focus(); }, [open]);
  // Words that were looked for in one answer say nothing in another: they go with the stage, and when there is no menu any more.
  useEffect(() => setText(''), [at.stage, !nav]);
  /** The stages, for as long as another one is read, and the one that someone just chose, until its screen has the keyboard. */
  const last = useRef<{ stages: Stage[]; menu: boolean } | null>(null), held = useRef<Stage | null>(null);
  useEffect(() => { if (nav !== undefined) { last.current = nav && { stages: nav.stages, menu: hasMenu(nav) }; if (!lost && !waits && held.current === at.stage) held.current = null; } });
  /** The address someone went to by choosing a stage, until it is known what they have there. */
  const [chose, setChose] = useState<string | null>(null), view = nav ? viewOf(nav, at, sub) : null, waits = !!nav && !view && asking, lost = nav && !view && !waits && !failed && chose === addressOf(at) ? nearest(nav, at, sub) : null;
  useEffect(() => { if (!nav || waits || failed || chose !== addressOf(at)) return; setChose(null); if (lost) onGo(lost, true); }, [nav, lost, chose, waits, failed]);
  // Whoever turned back before the answer came didn’t choose it any more.
  const before = useRef(addressOf(at)); useEffect(() => { const now = addressOf(at); if (before.current !== now && before.current === chose) setChose(null); before.current = now; });
  const go = (stage: Stage) => { const to = onStage(at, stage); held.current = stage; setChose(to); onGo(to); }, called = nav?.name ?? name;
  /** The menu and what is beside it. It is one piece of the page whatever is in it, so the keyboard stays on the stage that someone just chose. */
  const trail = nav && view ? trailOf(nav, view.at, view.place) : null;
  const beside = (here: string, stages: Stage[], inside: React.ReactNode, foot: React.ReactNode, screen: React.ReactNode) => <Second.Provider value={{ name: called, here, menu: true, open, toggle: () => setOpen(o => !o), button, alone: null, crumb: trail }}><div className="wb-two" data-open={open ? '' : undefined}>
    <nav id="wb-second" ref={side} className="wb-second" aria-label={called} onKeyDown={e => { if (e.key === 'Escape' && open && !e.defaultPrevented) { e.preventDefault(); setOpen(false); button.current?.focus(); } }} onClick={e => { if ((e.target as Element).closest('li a')) setOpen(false); }}>
      <a className="wb-skip" href="#wb-second-past" onClick={e => { e.preventDefault(); past.current?.focus(); }}>Skip the menu of <bdi>{called}</bdi></a>
      <header><h2 dir="auto">{called}</h2><StagePick quiet held={held} of={stages} at={at.stage} onPick={go} /><button type="button" className="wb-square wb-second-shut" aria-label={`Close the menu of ${called}`} onClick={() => { setOpen(false); button.current?.focus(); }}><Icon name="close" /></button></header><div>{inside}</div>{foot}</nav>
    <div ref={past} id="wb-second-past" tabIndex={-1} className="wb-two-in" onPointerDown={e => { if (open && !button.current?.contains(e.target as Node)) setOpen(false); }}>{screen}</div></div>{view && notices}</Second.Provider>;
  const reading = <div className="wb-body"><Waiting label={`Reading ${called}…`} rows={4} /></div>;
  /** Without a menu. The choice of a stage is the last in the head, and on a phone the first in its line, so that the rest can come and go and it stays. */
  const aside = (stages: Stage[], settings: string | null, screen: React.ReactNode) => <Second.Provider value={{ name: called, here: called, menu: false, open, toggle: () => {}, button, crumb: trail, alone: stages.length > 1 || at.stage !== 'production' || settings ? <>{settings && <a className="wb-button" href={settings} aria-label={`Settings of ${called}`}><Icon name="settings" /><span className="wb-wide">Settings</span></a>}<StagePick held={held} of={stages} at={at.stage} onPick={go} /></> : null }}>{screen}{view && notices}</Second.Provider>;
  if (nav === null) return <NothingHere name={called} stage={at.stage} onAgain={retry} />;
  if (nav === undefined || lost) {
    return last.current ? last.current.menu ? beside(called, last.current.stages, null, null, <><PluginHead title="" />{reading}</>) : aside(last.current.stages, null, <><PluginHead title="" />{reading}</>) : <><div className="wb-bar"><h1 className="wb-vh">{called}</h1></div>{reading}</>;
  }
  const all = nav.groups.flatMap(g => g.items), long = all.length > LONG, chosen = (p: Place) => p === view?.place || p === trail?.place;
  const screen = view ? children(view.at, view.place) : waits ? <><PluginHead title="" />{reading}</> : <NothingHere name={called} stage={at.stage} {...(failed ? { onAgain: retry } : { href: addressOf({ plugin: at.plugin, stage: at.stage }) })} />;
  const settings = nav.settings ? { href: addressOf({ plugin: at.plugin, settings: true, stage: at.stage }), current: at.settings && !at.page } : null;
  const here = settings?.current ? 'Settings' : all.find(chosen)?.label ?? called;
  if (!hasMenu(nav)) return aside(nav.stages, settings && !settings.current ? settings.href : null, screen);
  const wanted = text.trim().toLocaleLowerCase(), fits = (p: Place) => p.label.toLocaleLowerCase().includes(wanted);
  const line = (p: Place) => <li key={`${p.page} ${p.thing}`}><a href={addressOf({ plugin: at.plugin, page: p.page, thing: p.thing, stage: at.stage })} aria-current={chosen(p) ? 'page' : undefined}><b dir="auto" title={p.label}>{p.label}</b>{p.word ? <small>{p.word}</small> : p.count ? <span>{p.count > 999 ? '999+' : p.count}</span> : null}</a></li>;
  return beside(here, nav.stages, nav.groups.map((g, n) => {
    const search = long && g.items.filter(p => p.thing).length > 1, shown = search ? g.items.filter(fits) : g.items;
    return <section key={n} aria-label={g.label}>{g.label && <h3 dir="auto">{g.label}</h3>}
      {search && <><input type="search" aria-label={`Find in ${g.label ?? called}`} placeholder="Find" value={text} onChange={e => setText(e.currentTarget.value)} /><p className="wb-vh" role="status">{wanted ? `${shown.length} of ${g.items.length}` : ''}</p></>}
      {shown.length ? <ul>{shown.map(line)}</ul> : <p>None has “{text.trim()}” in its name.</p>}</section>;
  }), settings && <footer><ul><li><a href={settings.href} aria-current={settings.current ? 'page' : undefined}><Icon name="settings" /><b>Settings</b></a></li></ul></footer>, screen);
}

/** The top row of a plugin’s screen, as `PageHead` draws it. Where the menu has no room beside it, a button with what is chosen in it stands here, in place of the same words as a title. */
export function PluginHead({ title, state, actions }: { title: string; state?: string | undefined; actions?: React.ReactNode }) {
  const at = useContext(Second), menu = at?.menu ? at : null, act = at?.alone || actions, crumb = at?.crumb;
  return <div className="wb-bar"><nav aria-label="Where you are" data-same={menu?.here === title ? '' : undefined}>{menu && <button ref={menu.button} type="button" className="wb-button wb-second-open" aria-label={`${menu.here}. Menu of ${menu.name}`} aria-expanded={menu.open} aria-controls="wb-second" onClick={menu.toggle}><span dir="auto">{menu.here}</span><Icon name="down" /></button>}
    {crumb && <><a href={crumb.href}><bdi>{crumb.label}</bdi></a><span aria-hidden="true">/</span></>}{title ? <h1 dir="auto">{title}</h1> : <h1 className="wb-vh">{at?.name}</h1>}</nav>{state !== undefined && <span className="wb-state" role="status">{state}</span>}{act && <div className="wb-act">{actions}{at?.alone}</div>}</div>;
}

/** What can be done with all that a page shows, a button for each operation the server offers. One that can’t be used now keeps its place, and a sign beside it says why. */
export const Offers = ({ of, onDo }: { of: Offer[]; onDo(offer: Offer): void }) => <>{of.map(o => <span key={o.id} className="wb-offer">
  <button type="button" className="wb-button" aria-disabled={o.why ? true : undefined} aria-label={o.why && `${o.label}. ${o.why}`} onClick={() => { if (!o.why) onDo(o); }}><bdi>{o.label}</bdi></button>{o.why && <Caution tone="help" id={`wb-offer-${o.id}`} about={o.label}>{o.why}.</Caution>}</span>)}</>;

/**
 * For what is gone, was never there or isn’t this person’s, and for no answer. It doesn’t say which, because that would tell someone what there is. Plain words
 * and one thing to do, as for anything that someone may not see: the way to where one begins, or to ask once more where there is no menu to go on in.
 */
export const NothingHere = ({ name, stage, href, onAgain }: { name: string; stage: Stage; /** Where one begins in it, on this stage. */ href?: string; onAgain?(): void }) => <><PluginHead title={name} /><div className="wb-body"><Empty title="There is nothing here for you"
  action={href ? <a className="wb-button" href={href}>Go to the start</a> : onAgain && <button type="button" className="wb-button" onClick={onAgain}>Try again</button>}>{stage === 'production' ? 'It may be gone, or on another stage.' : `This is ${STAGE_NAMES[stage]}. What you look for may be on another stage, or gone.`} If you expected something, ask an owner of this site.</Empty></div></>;
