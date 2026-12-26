import { useSyncExternalStore } from 'react';
import { componentsFor, type ComponentCatalogue, type ComponentPlacement, type ComponentVariant } from '../src/components.ts';
import { Empty, PageHead, Row, Rows, Status, Waiting } from '../src/index.ts';
import { PAGE } from '../src/site.ts';
import { PAGES, type Site } from './pages.tsx';
import type { SiteCode } from './site-code/site-code.ts';
import { useAway } from './use-site-code.ts';

export const COMPONENTS = '#/components';
const quiet = () => () => {}, none = () => 0;
/** What the site’s code says of its components. Undefined until that is known, or while there is no reason to ask. */
export function useComponents(code: SiteCode | undefined, on: boolean): ComponentCatalogue | null | undefined {
  useSyncExternalStore(code?.subscribe ?? quiet, code?.count ?? none, code?.count ?? none);
  return on ? code?.components() : undefined;
}

/** `Home feature` for `home-feature`. */
const named = (id: string) => { const words = id.replace(/-+/g, ' ').trim(); return words.charAt(0).toUpperCase() + words.slice(1); };
const both = new Intl.ListFormat('en-GB');
/** So many pages are listed under one place. The rest are among all pages. */
const FEW = 5;

/** The components that the site’s code declares: what each variant follows, and the pages it stands on now. Nothing is changed here. */
export function ComponentsScreen({ code, collections, state: { content }, address }: Site) {
  const all = useComponents(code, true), away = useAway(code);
  const { components, partial } = all ? componentsFor(all, collections, true) : { components: [], partial: false };
  const part = (kind: string) => collections.find(c => c.part === kind)?.id, entries = Object.entries(content?.entries ?? {}), design = entries.find(([, e]) => e.collection === part('design'))?.[0];
  const pagesWith = (template: string) => entries.flatMap(([id, { collection, body }]) => collection === part('pages') && body[PAGE.template] === template && typeof body[PAGE.path] === 'string' && body[PAGE.path] ? [{ id, path: String(body[PAGE.path]), title: String(body[PAGE.title] ?? '') || String(body[PAGE.path]) }] : []);
  const follows = (v: ComponentVariant) => v.settings.length || v.more ? `Follows ${both.format([...v.settings.map(s => s.label), ...(v.more ? ['a setting that no page shows yet'] : [])])}` : 'Follows no setting';
  const place = (p: ComponentPlacement) => {
    const pages = [...new Map(p.seen.flatMap(s => pagesWith(s.template)).map(page => [page.id, page])).values()], own = p.edits.map(e => e.label);
    return [<Row key={p.id} level={1} icon="desktop" title={named(p.id)} detail={[p.region === 'shell' ? 'Around every page that uses it' : both.format([...new Set(p.seen.map(s => s.label))]), own.length ? `${both.format(own)} can differ on each page` : ''].filter(Boolean).join('. ')}
      status={p.seen.length ? undefined : <Status tone="none">Not seen on a page</Status>} />,
      ...(p.region === 'shell' ? [] : [...pages.slice(0, FEW).map(page => <Row key={`${p.id} ${page.id}`} level={2} icon="page" title={page.title} detail={page.path} href={address(page.id)} />),
        ...(pages.length > FEW ? [<Row key={`${p.id} more`} level={2} icon="page" title={`${pages.length - FEW} more`} href={PAGES} />] : [])])];
  };
  return <>
    <PageHead title="Components" actions={design && components.length > 0 && <a className="wb-button" href={address(design)}>Open Design</a>} />
    <div className="wb-body wb-sitelist">
      {all === undefined ? away ? <Empty title="Can’t read the components.">This is tried again by itself. If it stays like this, reload this page or use another browser.</Empty> : <Waiting label="Reading the components…" rows={4} />
        : !components.length ? <Empty title="This site’s code declares no components.">A developer can declare them, so that several parts of the site follow one setting in Design.</Empty> : <>
          {components.map(c => <Rows key={c.id} label={named(c.id)} note={c.variants.length === 1 ? '1 variant' : `${c.variants.length} variants`}>{c.variants.flatMap(v => [<Row key={v.id} icon="structure" title={named(v.id)} detail={follows(v)} />, ...v.placements.flatMap(place)])}</Rows>)}
          <p className="wb-after">{partial ? 'There are more than are listed here. ' : ''}These are the places that were found by trying the site’s code. One that it shows only now and then can be missing.</p></>}
    </div>
  </>;
}
