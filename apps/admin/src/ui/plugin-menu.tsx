import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addressOf, hasMenu, nearest, onStage, trailOf, viewOf, type Navigation, type Offer, type Place, type Route, type Stage } from '../plugin-navigation.ts';
import { Icon } from './icons.tsx';
import { Caution, Empty, Waiting } from './parts.tsx';

// Where one can go in a plugin, drawn from what the server says it has: ../plugin-navigation.ts. A plugin draws none of this and can’t change
// how it looks. ../../plugin-parts.md is for whoever writes one.

export const STAGE_NAMES: { [stage in Stage]: string } = { production: 'Production', test: 'Test', dev: 'Development' };
/** More entries than this and there is a field to find one in. */
const LONG = 12;

/** Which stage everything here is about. With one there is nothing to choose: Production goes without saying, and another is only named. */
function StagePick({ of, at, onPick, quiet, held }: { of: Stage[]; at: Stage; onPick(stage: Stage): void; quiet?: boolean; /** Someone just chose with it, and another screen has it now. */ held?: React.RefObject<boolean> }) {
  const pick = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => { if (held?.current && document.activeElement === document.body) pick.current?.focus(); }, []);
  return of.length < 2 ? at === 'production' ? null : <span className="wb-stage-name">{STAGE_NAMES[at]}</span> :
  <select ref={pick} className={quiet ? undefined : 'wb-by'} aria-label="Stage" value={at} data-other={at === of[0] ? undefined : ''} onChange={e => onPick(e.currentTarget.value as Stage)}>{of.map(s => <option key={s} value={s}>{STAGE_NAMES[s]}</option>)}</select>;
}

const Second = createContext<{ name: string; here: string; menu: boolean; open: boolean; toggle(): void; button: React.RefObject<HTMLButtonElement | null>; alone: React.ReactNode; /** The way back, before the title. */ crumb: { label: string; href: string } | null } | null>(null);

interface MenuProps {
  nav: Navigation | null | undefined; at: Route; /** For an address that the menu hasn’t got: what `readPage` made of the server’s answer to `open`, or that it is being asked. Left out, there is nothing at such an address. */ sub?: Place | null | 'reading'; /** What the plugin is called in the sidebar, for as long as `nav` isn’t there to say it. */ name: string;
  /** `instead` puts the address in the place of the one that is there, so that Back doesn’t lead to where nothing is. */ onGo(address: string, instead?: boolean): void; /** Asks the server once more. */ onAgain(): void; /** Open at first, where it opens over the screen. */ start?: boolean;
  /** Draws the screen, for where someone is and the page there. Without a page it is the settings of all. */ children(at: Route, place: Place | null): React.ReactNode;
}

/**
 * A plugin’s screens, with its own menu on the sheet beside them. The sidebar stays as it is, so going to a plugin and back moves nothing there.
 * Where there is little room, and on a phone, the menu opens over the screen from a button with the name of what is chosen in it. A press beside it, its own button or Escape closes it. One page about one thing has no
 * menu: `PluginHead` then has the stage and the settings.
 *
 * `nav` is undefined while the server is asked, and null when there is nothing for this person or no answer. The names and numbers of another stage or
 * another person are never kept meanwhile, and a menu that isn’t the one of `at` counts as none yet. The place of the menu stays, with the choice of a stage in it.
 *
 * `who` is whatever changes when the person, their session or what they were granted does. All that was typed, read or remembered here goes with it: a menu that was
 * there before counts as none, until there is another.
 */
export function WithMenu({ who, nav, ...rest }: MenuProps & { who: string }) {
  const last = useRef({ who, nav }), old = useRef<Navigation | null>(null);
  if (last.current.who !== who) old.current = last.current.nav ?? null;
  last.current = { who, nav };
  return <Menu key={`${rest.at.plugin} ${who}`} nav={nav && nav === old.current ? undefined : nav} {...rest} />;
}
function Menu({ nav: given, sub = null, at, name, onGo, onAgain, start = false, children }: MenuProps) {
  // Never one plugin’s or one stage’s names under another’s address, whoever gives them.
  const nav = given && (given.plugin !== at.plugin || given.stage !== at.stage) ? undefined : given;
  const [open, setOpen] = useState(start), [text, setText] = useState(''), button = useRef<HTMLButtonElement>(null), side = useRef<HTMLElement>(null), past = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) (side.current?.querySelector<HTMLElement>('[aria-current]') ?? side.current?.querySelector<HTMLElement>('div a'))?.focus(); }, [open]);
  // Words that were looked for in one answer say nothing in another: they go with the stage, and when there is no menu any more.
  useEffect(() => setText(''), [at.stage, !nav]);
  /** The stages, for as long as another one is read, and whether the keyboard was on the choice of one. */
  const last = useRef<{ stages: Stage[]; menu: boolean } | null>(null), held = useRef(false);
  useEffect(() => { if (nav !== undefined) { last.current = nav && { stages: nav.stages, menu: hasMenu(nav) }; if (!lost) held.current = false; } });
  /** The address someone went to by choosing a stage, until it is known what they have there. */
  const [chose, setChose] = useState<string | null>(null), view = nav ? viewOf(nav, at, sub === 'reading' ? null : sub) : null, asking = !!nav && !view && sub === 'reading', lost = nav && !view && !asking && chose === addressOf(at) ? nearest(nav, at) : null;
  useEffect(() => { if (nav === undefined || asking || chose !== addressOf(at)) return; setChose(null); if (lost) onGo(lost, true); }, [nav, lost, chose, asking]);
  const go = (stage: Stage) => { const to = onStage(at, stage); held.current = true; setChose(to); onGo(to); }, called = nav?.name ?? name;
  /** The menu and what is beside it. It is one piece of the page whatever is in it, so the keyboard stays on the stage that someone just chose. */
  const trail = nav && view ? trailOf(nav, view.at, view.place) : null;
  const beside = (here: string, stages: Stage[], inside: React.ReactNode, foot: React.ReactNode, screen: React.ReactNode) => <Second.Provider value={{ name: called, here, menu: true, open, toggle: () => setOpen(o => !o), button, alone: null, crumb: trail }}><div className="wb-two" data-open={open ? '' : undefined}>
    <nav id="wb-second" ref={side} className="wb-second" aria-label={called} onKeyDown={e => { if (e.key === 'Escape' && open && !e.defaultPrevented) { e.preventDefault(); setOpen(false); button.current?.focus(); } }} onClick={e => { if ((e.target as Element).closest('li a')) setOpen(false); }}>
      <a className="wb-skip" href="#wb-second-past" onClick={e => { e.preventDefault(); past.current?.focus(); }}>Skip the menu of <bdi>{called}</bdi></a>
      <header><h2 dir="auto">{called}</h2><StagePick quiet of={stages} at={at.stage} onPick={go} /><button type="button" className="wb-square wb-second-shut" aria-label={`Close the menu of ${called}`} onClick={() => { setOpen(false); button.current?.focus(); }}><Icon name="close" /></button></header><div>{inside}</div>{foot}</nav>
    <div ref={past} id="wb-second-past" tabIndex={-1} className="wb-two-in" onPointerDown={e => { if (open && !button.current?.contains(e.target as Node)) setOpen(false); }}>{screen}</div></div></Second.Provider>;
  const reading = <div className="wb-body"><Waiting label={`Reading ${called}…`} rows={4} /></div>;
  /** Without a menu. The choice of a stage is the last in the head, and on a phone the first in its line, so that the rest can come and go and it stays. */
  const aside = (stages: Stage[], settings: string | null, screen: React.ReactNode) => <Second.Provider value={{ name: called, here: called, menu: false, open, toggle: () => {}, button, crumb: trail, alone: stages.length > 1 || at.stage !== 'production' || settings ? <>{settings && <a className="wb-button" href={settings} aria-label={`Settings of ${called}`}><Icon name="settings" /><span className="wb-wide">Settings</span></a>}<StagePick held={held} of={stages} at={at.stage} onPick={go} /></> : null }}>{screen}</Second.Provider>;
  if (nav === null) return <NothingHere name={called} stage={at.stage} onAgain={onAgain} />;
  if (nav === undefined || lost) {
    return last.current ? last.current.menu ? beside(called, last.current.stages, null, null, <><PluginHead title="" />{reading}</>) : aside(last.current.stages, null, <><PluginHead title="" />{reading}</>) : <><div className="wb-bar"><h1 className="wb-vh">{called}</h1></div>{reading}</>;
  }
  const all = nav.groups.flatMap(g => g.items), long = all.length > LONG, chosen = (p: Place) => p === view?.place || p === trail?.place;
  const screen = view ? children(view.at, view.place) : asking ? <><PluginHead title="" />{reading}</> : <NothingHere name={called} stage={at.stage} href={addressOf({ plugin: at.plugin, stage: at.stage })} />;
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
