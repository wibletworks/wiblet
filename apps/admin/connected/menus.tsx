import { Empty, itemsOf, MENU, Notice, Notices, PageHead, Row, Rows, Status, Waiting, type NavItem } from '../src/index.ts';
import type { Collection } from './connection.ts';
import { seesAll } from './on-site.ts';
import { PAGES, standing, type Site } from './pages.tsx';
import type { Changes } from './release-area.tsx';
import { titleOf } from './site-preview.ts';
import { useWhole } from './use-site-code.ts';

export const MENU_LIST = '#/menus';

/** Where the parts of the site are in the list on the left: Pages with what else is written here, and the rest with what is the whole site’s. The details and the design are one entry each, so their name opens it. `at` is the part that is open. */
export function siteItems(collections: Collection[], entries: (collection: string) => { id: string }[], address: Site['address'], at: Collection['part']): { content: NavItem[]; site: NavItem[] } {
  const only = (part: 'details' | 'design'): NavItem[] => collections.filter(c => c.part === part).flatMap(c => entries(c.id).slice(0, 1).map(e => ({ label: c.label, href: address(e.id, c.id), icon: part, current: at === part })));
  return { content: [{ label: 'Pages', href: PAGES, icon: 'pages', current: at === 'pages' }], site: [...collections.filter(c => c.part === 'menus' && entries(c.id).length).map(c => ({ label: c.plural, href: MENU_LIST, icon: 'menu' as const, current: at === 'menus' })), ...only('details'), ...only('design')] };
}

/** Every menu, with what is in it. Its own screen puts them in order beside the page. */
export function MenusScreen(p: Site & { changes: Changes | undefined; stage?: string | undefined }) {
  const { collections, state: { content, failed }, address } = p, menus = collections.find(c => c.part === 'menus');
  const all = useWhole(p.code, collections, content), ids = Object.keys(content?.entries ?? {}).filter(id => content!.entries[id]!.collection === menus?.id).sort();
  const again = <button type="button" className="wb-button" onClick={() => void p.store.read()}>Try again</button>;
  const row = (id: string) => {
    const items = itemsOf(content!.entries[id]!.body[MENU.items]), lost = all?.lost.filter(l => l.menu === id).length ?? 0;
    return <Row key={id} title={titleOf({ entries: content!.entries, collections }, id)} detail={items.map(i => i.label).join(', ') || 'Nothing in it yet'} icon="menu" href={address(id, menus!.id)}
      status={<span className="wb-slot" data-stages={p.stage && ''}>{menus!.menus && !menus!.menus.includes(id) ? <Status tone="none">Not on any page now</Status> : lost ? <Status tone="stop">{lost === 1 ? '1 item goes nowhere' : `${lost} items go nowhere`}</Status> : standing(p.changes, id, p.stage)}</span>} end={items.length === 1 ? '1 item' : `${items.length} items`} />;
  };
  return <>
    <PageHead title={menus?.plural ?? 'Menus'} />
    <div className="wb-body wb-sitelist wb-menulist">
      {content === undefined || content && all === undefined ? failed && !content ? <div role="alert"><Empty title="Can’t read the menus." action={again}>The server didn’t answer. Nothing you wrote is lost.</Empty></div> : <Waiting label="Reading the menus…" rows={1} />
        : ids.length ? <><Rows>{ids.map(row)}</Rows><p className="wb-after">The site’s code says which menus there are, and where on a page each is.</p></> : <Empty whole away={failed} spot={menus || !seesAll(collections) ? undefined : 'nothing'} title="There are no menus.">{menus ? 'None is shared with you. Ask a site administrator.' : 'The pages of this site have no menu that can be changed here.'}</Empty>}
    </div>
    <Notices>{failed && content && <Notice actions={again}>Can’t read the menus. What you see may be out of date.</Notice>}</Notices></>;
}
