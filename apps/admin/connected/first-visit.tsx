import { useEffect, useId, useState } from 'react';
import { Row, Rows, Status, type IconName } from '../src/index.ts';
import { Worker } from '../src/ui/brand.tsx';
import type { Collection, SiteContent } from './connection.ts';
import type { Place } from './release-connection.ts';

/** Put away by this person, in this browser. It says nothing about the site, so it stays when they sign out. */
const HIDDEN = 'wiblet:first-visit:';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
export function visitHidden(person: string, storage?: Store): boolean { try { return (storage ?? localStorage).getItem(HIDDEN + person) === 'hidden'; } catch { return false; } }
export function hideVisit(person: string, storage?: Store): void { try { (storage ?? localStorage).setItem(HIDDEN + person, 'hidden'); } catch { /* It is hidden until this page is gone. */ } }

export interface Step { title: string; says: string; href: string; icon: IconName; done?: true }
/**
 * What people do first with a site that has just come in. `settings` are the addresses that this person has there, because a step only leads to what is there.
 * Whether someone was invited, or an agent let in, isn’t known on Home, so nothing is said about it.
 */
export function stepsOf({ content, collections, recent, settings }: { content: Pick<SiteContent, 'entries'>; collections: Collection[]; /** What this person opened here. */ recent: string[]; settings: string[] }): Step[] {
  const pages = collections.find(c => c.part === 'pages')?.id, isPage = (id: string) => !!pages && content.entries[id]?.collection === pages;
  // What a page starts with is its first revision. A newer version of the project can fill a new field in, which is a revision too, so it also has to be one that they opened.
  const edited = recent.some(id => isPage(id) && content.entries[id]!.revision > 1);
  return [
    ...(Object.keys(content.entries).some(isPage) ? [{ title: 'Edit a page', says: 'Nobody sees it until you publish.', href: '#/pages', icon: 'edit', ...(edited ? { done: true } : {}) } satisfies Step] : []),
    ...([
      { title: 'Invite someone', says: 'Say what they may do, and send a link.', href: '#/people', icon: 'people' },
      { title: 'Turn on publishing', says: 'One command, where Wiblet runs.', href: '#/installation', icon: 'publish' },
      { title: 'Let an agent in', says: 'It can read and prepare. People approve.', href: '#/agents', icon: 'agent' },
    ] satisfies Step[]).filter(s => settings.includes(s.href)),
  ];
}

/** Whether Home shows it: to an owner, for as long as nothing is published anywhere and they haven’t put it away. `kept` is whether what stood there before was on screen for a while, so that it takes exactly that room. */
export function useFirstVisit({ person, owns, place, ready }: { person: string; owns: boolean; place: Place | null | undefined; /** The site has been read. */ ready: boolean }) {
  const [hidden, setHidden] = useState(() => visitHidden(person)), [kept, setKept] = useState(false), waits = ready && place === undefined;
  // Until then there is nothing below it that could move: a list that is being read shows after half a second.
  useEffect(() => { if (!waits) return; const seen = setTimeout(() => setKept(true), 400); return () => clearTimeout(seen); }, [waits]);
  return { shown: owns && place === null && !hidden, kept, hide: () => { hideVisit(person); setHidden(true); document.getElementById('wb-main')?.focus(); } };
}

/** In the place of what can be published, on a site that has just come in: that it is in, and what people do next. */
export function FirstVisit({ name, steps, kept, away, onHide }: { name: string; steps: Step[]; kept: boolean; /** Something beside it can’t be read, so nobody stands here. */ away: boolean; onHide(): void }) {
  const id = useId();
  return <section className="wb-visit" aria-labelledby={id} data-kept={kept ? '' : undefined}>
    <div><h2 id={id}>{name} is in</h2><p>It is in Wiblet, and not on the internet yet.<span> Here is what people do next.</span></p>
      <Rows>{steps.map(s => <Row key={s.href} title={s.title} detail={s.says} icon={s.icon} href={s.href} status={s.done && <Status tone="ok">Done</Status>} />)}</Rows></div>
    <button type="button" className="wb-button" data-quiet="" onClick={onHide}>Hide this</button>
    <Worker name="lamplighter" away={away} /></section>;
}
