// Draws an author's pages with the Workbench's own parts. Every entry is made up,
// and a move changes only what this page holds until it is loaded again.
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { extendPages, registerPages, resolvePage, type Access, type PluginPage, type Registration } from '../../apps/admin/src/plugin-pages.ts';
import { PluginScreen, type RecordLine } from '../../apps/admin/src/ui/PluginPage.tsx';
import { Shell } from '../../apps/admin/src/ui/Shell.tsx';

const given = JSON.parse(document.getElementById('plugin')!.textContent!) as
  { name: string; version: string; reg: Registration; pages: PluginPage[]; project: PluginPage[] | null };
const { reg } = given;
const scope = { site: reg.site, stage: reg.stage, plugin: reg.plugin, pin: reg.pin };
const base = registerPages(reg, given.pages);
const catalogue = given.project ? extendPages(base, { ...scope, revision: 'preview' }, { version: 1, plugin: reg.plugin, pages: given.project }) : base;
const every = [...catalogue.pages, ...catalogue.project?.pages ?? []];

// Names a real form could have: short, long, and one with signs that must stay text.
const FORMS = ['Contact', 'Workshop places', 'Questions about a visit with a group of more than twenty people', 'Frühstück & <b>tea</b>'];
const count = Math.max(...every.map(p => { const last = p.blocks.at(-1)!; return 'size' in last ? last.size : 0; })) + 3;
const entries: RecordLine[] = Array.from({ length: count }, (_, n) => ({
  id: 'made-up-' + (n + 1), state: reg.states[n % reg.states.length]!, values: { form: FORMS[n % FORMS.length]! },
}));

const PEOPLE = { read: 'May read', handle: 'May read and move', none: 'May do nothing' };
const LISTS = { full: 'Full', empty: 'Empty', loading: 'Still reading', error: 'Can’t be read' };

function Preview() {
  const [hash, change] = useState(location.hash);
  useEffect(() => {
    const read = () => change(location.hash);
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  const [who, be] = useState<keyof typeof PEOPLE>('read'), [list, show] = useState<keyof typeof LISTS>('full');
  const [records, update] = useState(entries);
  const [, , wanted = '', filter = ''] = hash.split('/');
  const pageId = wanted || every[0]!.id;
  const access: Access = useMemo(() => ({
    site: scope.site, stage: scope.stage, approvedRevision: 'preview', person: 'preview', enabled: true,
    grant: { ...scope, person: 'preview', rights: who === 'none' ? [] : who === 'read' ? ['read'] : ['read', 'handle'] },
    allowed: Object.keys(reg.operations),
  }), [who]);
  const links = (pages: PluginPage[]) => pages.flatMap(p => {
    const view = resolvePage(catalogue, access, p.id);
    return view ? [{ ...view.nav, current: p.id === pageId, icon: 'entries' as const }] : [];
  });
  const choose = <T extends string>(label: string, of: Record<T, string>, now: T, set: (to: T) => void) =>
    <label><span>{label} </span><select className="wb-by" value={now} onChange={e => set(e.target.value as T)}>
      {(Object.keys(of) as T[]).map(key => <option key={key} value={key}>{of[key]}</option>)}
    </select></label>;
  return <Shell site={{ name: given.name, address: 'Version ' + given.version }}
    sections={[{ label: given.name, items: links(catalogue.pages) }, { label: 'Site', items: links(catalogue.project?.pages ?? []) }]}
    person={{ role: 'See it as someone else' }}
    account={<>{choose('Person', PEOPLE, who, be)}{choose('List', LISTS, list, show)}</>}
    status="Preview. Every entry is made up, and nothing is saved.">
    <PluginScreen catalogue={catalogue} access={access} pageId={pageId} filter={filter}
      lines={list === 'full' ? records : list === 'empty' ? [] : list} retry={() => show('full')}
      move={asked => {
        const now = resolvePage(catalogue, access, pageId);
        if (asked.pageId !== pageId || now?.page.move?.operation !== asked.operation || !now.targets.includes(asked.state)) return;
        update(old => old.map(r => r.id === asked.record ? { ...r, state: asked.state } : r));
      }} />
  </Shell>;
}

createRoot(document.getElementById('root')!).render(<Preview />);
