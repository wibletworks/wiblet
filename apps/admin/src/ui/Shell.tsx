import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Served } from '../contracts.ts';
import type { SessionState } from '../draft-session.ts';
import { same } from '../json.ts';
import { Dot } from './FieldSheet.tsx';
import { Mark } from './brand.tsx';
import { Icon, type IconName } from './icons.tsx';
import { useAbove } from './parts.tsx';
import { lettersFor, sidebar } from './sidebar.ts';

export interface NavItem { label: string; href: string; icon?: IconName; count?: number | undefined; current?: boolean; /** Read out in place of `label`, and begins with it. */ name?: string }
export interface ShellProps {
  site: { name: string; address: string };
  /** Where one can go, in groups. Without a label, a group is just a list. One without items isn’t drawn. */
  sections: { label?: string; items: NavItem[] }[];
  /** At the bottom of the same list: the settings, and one’s own name. */
  foot?: NavItem[];
  /** Who is signed in. Leave `name` out where the list has it. `role` is the line under it, such as the address they sign in with. With an `id`, this browser remembers whether they keep the sidebar as icons only. */
  person: { id?: string; name?: string; role: string };
  /** Below the person, such as a way to sign out. */
  account?: React.ReactNode;
  status: React.ReactNode;
  children: React.ReactNode;
}

/** These say what kind of place it is, never which one. */
const GENERAL: { [icon in IconName]?: true } = { entries: true, extension: true };
/** On a phone the places are in a menu, with their names. */
const beside = () => matchMedia('(min-width:821px)').matches;

/** The name of what has the pointer or the keyboard, while the sidebar is icons only. A screen reader has it from the place itself. */
function SideTip({ at, words, more, press, onShut }: { at: HTMLElement; words: string; more?: string | undefined; press?: string; onShut(): void }) {
  const box = useRef<HTMLSpanElement>(null);
  useAbove(true, { current: at }, box, 'beside', onShut);
  return <span ref={box} popover="manual" className="wb-tip" data-beside="" aria-hidden="true">{words}{press && <> <kbd>{press}</kbd></>}{more && <small>{more}</small>}</span>;
}

export function Shell({ site, sections, foot = [], person, account, status, children }: ShellProps) {
  const [menu, setMenu] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const side = useRef<HTMLElement>(null);
  useEffect(() => { if (menu) (side.current?.querySelector<HTMLElement>('nav a') ?? side.current?.querySelector<HTMLElement>('a,button'))?.focus(); }, [menu]);
  /** The tab names the site, because someone may have several open. */
  useEffect(() => { document.title = `${site.name} · Wiblet`; return () => { document.title = 'Wiblet'; }; }, [site.name]);
  /** It changes when this person asks, and never by itself: not for a pointer, a screen or a narrower window. */
  const [collapsed, setCollapsed] = useState(() => sidebar.collapsed(person.id)), [tipped, setTipped] = useState<HTMLElement | null>(null), out = useId();
  const self = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), fold = useRef<HTMLButtonElement>(null);
  const turn = useCallback(() => {
    if (self.current?.contains(document.activeElement)) fold.current?.focus(); // What had the keyboard there goes, or can’t be seen.
    setTipped(null); setCollapsed(!collapsed); sidebar.keep(person.id, !collapsed);
  }, [collapsed, person.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable],[role=dialog],dialog,[data-choice]');
      // On some keyboards this sign itself takes Alt or AltGr, which can come as Ctrl and Alt.
      if (e.key === '[' && !typing && (!e.ctrlKey && !e.metaKey || e.getModifierState('AltGraph')) && !e.isComposing && !e.defaultPrevented && !e.repeat && beside()) turn();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [turn]);
  // What it is about can go, such as when the settings have a list of their own.
  useEffect(() => { if (tipped && !tipped.isConnected) setTipped(null); });
  /** A pointer or the keyboard came to something. The tip itself can be pointed at too. */
  const come = (target: EventTarget, asked: boolean) => {
    const e = target as Element, at = e.closest<HTMLElement>('[data-tip]'); if (e.closest('.wb-tip')) return;
    // The box beside the three dots says what they are for while it is open.
    setTipped(collapsed && asked && beside() && !(at && self.current?.contains(at) && box.current?.matches(':popover-open')) ? at : null);
  };
  /** What stands for a place while there is no room for its name, where the icon can’t say which one it is. */
  const general = [...sections.flatMap(s => s.items), ...foot].filter(i => !i.icon || GENERAL[i.icon]), named = JSON.stringify(general.map(i => i.label));
  const letters = useMemo(() => lettersFor(JSON.parse(named) as string[]), [named]);
  const list = (items: NavItem[]) => <ul>{items.map(i => (
    <li key={i.href + i.label}><a href={i.href} aria-current={i.current ? 'page' : undefined} aria-label={i.name} data-tip={`${i.href} ${i.label}`}>
      {general.includes(i) && <i className="wb-letter" data-letter={letters[general.indexOf(i)]} aria-hidden="true" />}{i.icon && <Icon name={i.icon} />}<span className="wb-place"><span>{i.label}</span>{i.count !== undefined && <span className="wb-count">{i.count}</span>}</span>{!!i.count && <i className="wb-tally" data-tally={i.count > 99 ? '99+' : i.count} aria-hidden="true" />}</a></li>))}</ul>;
  const who = <><p>{person.name}<span>{person.role}</span></p>{account}</>, does = collapsed ? 'Expand sidebar' : 'Collapse sidebar', behind = account ? 'Sign out and source code' : 'Who is signed in';
  // What the tip says is what is so now, and not what stood there when it opened: a number or a whole place can go while someone points at it.
  const about = tipped?.dataset.tip, its = about ? [...sections.flatMap(s => s.items), ...foot].find(i => `${i.href} ${i.label}` === about) : undefined;
  const tip: { words: string; more?: string; press?: string } | undefined = about === 'site' ? { words: site.name, more: site.address } : about === 'behind' ? { words: behind } : about === 'does' ? { words: does, press: '[' } : its && { words: its.name ?? its.label, ...(its.count ? { more: String(its.count) } : {}) };
  return (
    <div className="wb-app" data-menu={menu ? '' : undefined} data-icons={collapsed ? '' : undefined}>
      <a className="wb-skip" href="#wb-main" onClick={e => { e.preventDefault(); document.getElementById('wb-main')?.focus(); }}>Skip to the work area</a>
      <button ref={button} type="button" className="wb-button wb-menu" aria-expanded={menu} aria-controls="wb-side" onClick={() => setMenu(m => !m)}>Menu</button>
      <aside id="wb-side" ref={side} className="wb-side" onScroll={e => { if (collapsed) e.currentTarget.scrollLeft = 0; /* Looking for a word in the page can go to a name that isn’t seen. */ }} onKeyDown={e => { if (e.key === 'Escape' && menu) { setMenu(false); button.current?.focus(); } }}
        onPointerOver={e => come(e.target, e.pointerType !== 'touch')} onPointerLeave={() => setTipped(null)} onPointerDown={() => setTipped(null)} onFocus={e => { const at = e.target; if (at.matches(':focus-visible')) setTimeout(() => { if (at === document.activeElement) come(at, true); }); /* Not at once: a box that closes gives the keyboard back before it is gone, and until then no tip can open. */ }} onBlur={() => setTipped(null)}
        onClick={e => { if ((e.target as Element).closest('a:not([target])')) setMenu(false); /* One that opens a tab leaves this page as it is. */ }}>
        <a className="wb-brand" href="#/" aria-label="Wiblet, home" data-tip="site"><Mark />Wiblet</a>
        <div className="wb-site"><strong>{site.name}</strong><span>{site.address}</span></div>
        <nav aria-label="Admin">{sections.filter(s => s.items.length).map((s, n) => <div key={s.label ?? n}>{s.label && <h2><span>{s.label}</span></h2>}{list(s.items)}</div>)}
          {foot.length > 0 && <div className="wb-last">{list(foot)}</div>}</nav>
        <div ref={self} className="wb-self"><div className="wb-person">{who}</div>
          {collapsed && <><button type="button" className="wb-square" popoverTarget={out} aria-label={behind} data-tip="behind"><Icon name="more" /></button>
            <div ref={box} id={out} popover="auto" className="wb-person wb-account" onBeforeToggle={e => { if (e.newState === 'open') setTipped(null); }} onBlur={e => { if (e.relatedTarget && !self.current?.contains(e.relatedTarget)) e.currentTarget.hidePopover(); }}>{who}</div></>}</div>
        <button ref={fold} type="button" className="wb-fold" aria-keyshortcuts="[" data-tip="does" onClick={turn}><Icon name="sidebar" /><span className="wb-place"><span>{does}</span></span><kbd aria-hidden="true">[</kbd></button>
        {collapsed && tipped && tip && <SideTip key={tipped.dataset.tip} at={tipped} {...tip} onShut={() => setTipped(null)} />}
      </aside>
      <main id="wb-main" tabIndex={-1}>{children}</main>
      <footer className="wb-status">{status}</footer>
    </div>
  );
}

/** What visitors have beside this draft. Whether the draft is saved stands beside its title. `served` is undefined while it is being read and null when it can’t be. The number of fields is about the one called `beside`, where this person’s changes go, or else the first. */
export function DraftLine({ state, served, beside }: { state: SessionState; served: Served[] | null | undefined; beside?: string | undefined }) {
  const there = served?.find(s => s.destination.id === beside) ?? served?.[0], now = there?.body;
  // Without a draft on screen there is nothing to compare, and zero or “all” would both be untrue. A field left out isn’t known to differ.
  const known = now && Object.keys(state.body).length > 0;
  const notServed = known ? Object.keys(state.body).filter(f => Object.hasOwn(now, f) && !same(state.body[f], now[f])).length + (there!.away?.length ?? 0) : 0;
  return <>
    {notServed > 0 && <span className="wb-wide">{notServed} {notServed === 1 ? 'field differs' : 'fields differ'} from {there?.destination.label}</span>}
    <i />
    {served ? served.map(s => <span key={s.destination.id}><Dot tone={s.check === 'matched' ? 'ok' : 'stop'} /><b>{s.destination.label}</b> serves {s.releaseId}
      <span className="wb-wide">{s.check === 'matched' ? ', checked' : s.check === 'failed' ? ', check failed' : ', not checked'}</span></span>)
      : served === undefined ? <span>Reading what is served</span> : <span><Dot tone="stop" />Can’t read what is served</span>}
  </>;
}
