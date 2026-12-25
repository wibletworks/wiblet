import { useEffect, useRef, useState } from 'react';
import type { Served } from '../contracts.ts';
import type { SessionState } from '../draft-session.ts';
import { same } from '../json.ts';
import { Dot } from './FieldSheet.tsx';
import { Mark } from './brand.tsx';
import { Icon, type IconName } from './icons.tsx';

export interface NavItem { label: string; href: string; icon?: IconName; count?: number | undefined; current?: boolean; /** Read out in place of `label`, and begins with it. */ name?: string }
export interface ShellProps {
  site: { name: string; address: string };
  /** Where one can go, in groups. Without a label, a group is just a list. One without items isn’t drawn. */
  sections: { label?: string; items: NavItem[] }[];
  /** At the bottom of the same list: the settings, and one’s own name. */
  foot?: NavItem[];
  /** Who is signed in. Leave `name` out where the list has it. `role` is the line under it, such as the address they sign in with. */
  person: { name?: string; role: string };
  /** Below the person, such as a way to sign out. */
  account?: React.ReactNode;
  status: React.ReactNode;
  children: React.ReactNode;
}

export function Shell({ site, sections, foot = [], person, account, status, children }: ShellProps) {
  const [menu, setMenu] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const side = useRef<HTMLElement>(null);
  useEffect(() => { if (menu) (side.current?.querySelector<HTMLElement>('nav a') ?? side.current?.querySelector<HTMLElement>('a,button'))?.focus(); }, [menu]);
  /** The tab names the site, because someone may have several open. */
  useEffect(() => { document.title = `${site.name} · Wiblet`; return () => { document.title = 'Wiblet'; }; }, [site.name]);
  const list = (items: NavItem[]) => <ul>{items.map(i => (
    <li key={i.href + i.label}><a href={i.href} aria-current={i.current ? 'page' : undefined} aria-label={i.name}>{i.icon && <Icon name={i.icon} />}{i.label}{i.count !== undefined && <span>{i.count}</span>}</a></li>))}</ul>;
  return (
    <div className="wb-app" data-menu={menu ? '' : undefined}>
      <a className="wb-skip" href="#wb-main" onClick={e => { e.preventDefault(); document.getElementById('wb-main')?.focus(); }}>Skip to the work area</a>
      <button ref={button} type="button" className="wb-button wb-menu" aria-expanded={menu} aria-controls="wb-side" onClick={() => setMenu(m => !m)}>Menu</button>
      <aside id="wb-side" ref={side} className="wb-side" onKeyDown={e => { if (e.key === 'Escape' && menu) { setMenu(false); button.current?.focus(); } }}
        onClick={e => { if ((e.target as Element).closest('a:not([target])')) setMenu(false); /* One that opens a tab leaves this page as it is. */ }}>
        <a className="wb-brand" href="#/" aria-label="Wiblet, home"><Mark />Wiblet</a>
        <div className="wb-site"><strong>{site.name}</strong><span>{site.address}</span></div>
        <nav aria-label="Admin">{sections.filter(s => s.items.length).map((s, n) => <div key={s.label ?? n}>{s.label && <h2>{s.label}</h2>}{list(s.items)}</div>)}
          {foot.length > 0 && <div className="wb-last">{list(foot)}</div>}</nav>
        <div className="wb-person"><p>{person.name}<span>{person.role}</span></p>{account}</div>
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
