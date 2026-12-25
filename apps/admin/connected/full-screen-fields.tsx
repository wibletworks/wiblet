import { useEffect, useRef } from 'react';
import { Icon, More, type IconName, type MoreItem } from '../src/index.ts';
import type { Collection } from './connection.ts';
import { titleOf, type Everything } from './site-preview.ts';

/** Whether this person left the fields hidden in this browser. Without a word about it, they are shown. */
const LEFT = 'wiblet:full-screen-fields:';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function fieldsLeft(person: string, storage?: Store): boolean { try { return (storage ?? localStorage).getItem(LEFT + person) !== 'hidden'; } catch { return true; } }
export function leaveFields(person: string, shown: boolean, storage?: Store): void { try { const s = storage ?? localStorage; if (shown) s.removeItem(LEFT + person); else s.setItem(LEFT + person, 'hidden'); } catch { /* Then they are shown next time. */ } }

/** Something else on the page that this person may change. */
export interface Also { entry: string; title: string; kind: string; icon: IconName }
const ICONS: { [part in NonNullable<Collection['part']>]: IconName } = { pages: 'page', menus: 'menu', details: 'details', design: 'design' };
/** What a page shows besides the entry whose fields are open: first what is the whole site’s, then the rest in the page’s order. */
export function alsoOn(all: Everything, shown: string[], but: (string | null | undefined)[]): Also[] {
  const collection = (id: string) => all.collections.find(c => c.id === all.entries[id]?.collection), its = [...new Set(shown)].filter(id => !but.includes(id) && all.entries[id]);
  return [...its.filter(id => collection(id)?.part), ...its.filter(id => !collection(id)?.part)].map(entry => {
    const c = collection(entry), title = titleOf(all, entry);
    return { entry, title, kind: c && c.label !== title ? c.label : '', icon: c?.part ? ICONS[c.part] : 'entries' };
  });
}

/** So many of them are listed. The rest can be chosen on the page. */
const FEW = 8;
export interface FullFieldsProps {
  shown: boolean; title: string; /** What kind of thing it is. */ kind: string;
  /** Where these fields belong to something else on the page: the way back to the page’s own. */
  back: { title: string; onBack(): void } | null;
  /** A line under the title: how to use this, or what a change here does. */
  about: string;
  more: MoreItem[]; also: Also[]; /** What the list of those is called. */ among: string; onOpen(entry: string): void; onDown(): void;
  /** Changes when the keyboard should come to the title, because the button that was pressed has gone. */
  arrive: number;
  /** How tall it is, for a page that it lies over the foot of. */
  onHeight(height: number): void;
  children: React.ReactNode;
}
/** The fields beside the page in the full screen preview. It lies over the page and moves nothing. */
export function FullFields({ shown, title, kind, back, about, more, also, among, onOpen, onDown, arrive, onHeight, children }: FullFieldsProps) {
  const box = useRef<HTMLElement>(null), head = useRef<HTMLHeadingElement>(null), tell = useRef(onHeight);
  tell.current = onHeight;
  useEffect(() => { const el = box.current!, watch = new ResizeObserver(() => tell.current(el.offsetHeight)); watch.observe(el); return () => watch.disconnect(); }, []);
  useEffect(() => { if (arrive) { head.current?.focus(); box.current?.querySelector('.wb-scroll')?.scrollTo(0, 0); } }, [arrive]);
  return <section ref={box} className="wb-fields wb-over" aria-label="Fields" hidden={!shown} onPointerDownCapture={onDown}>
    <header><div>{back ? <button type="button" className="wb-link" onClick={back.onBack}>Back to {back.title}</button> : <small>{kind || 'This page'}</small>}<h2 ref={head} tabIndex={-1}>{title}</h2></div><More label={title} items={more} /></header>
    <div className="wb-scroll">
      <p className="wb-guide">{about}</p>
      {children}
      {also.length > 0 && <section className="wb-also" aria-labelledby="wb-also"><h3 id="wb-also">{among}</h3>
        <ul>{also.slice(0, FEW).map(a => <li key={a.entry}><button type="button" onClick={() => onOpen(a.entry)}><Icon name={a.icon} /><b>{a.title}</b>{a.kind && <small>{a.kind}</small>}</button></li>)}</ul>
        {also.length > FEW && <p>And {also.length - FEW} more. Choose them on the page.</p>}</section>}
    </div></section>;
}
