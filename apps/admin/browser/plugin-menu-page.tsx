import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/connected.css'; // All that the installation has, one after the other.
import '../connected/pages.css';
import '../connected/site.css';
import '../connected/entries.css';
import '../connected/structure.css';
import '../connected/plugins.css';
import { Shell } from '../src/index.ts';
import { Offers, PluginHead, WithMenu } from '../src/ui/plugin-menu.tsx';
import { readNavigation, readPage, routeOf, type Navigation, type Place, type Stage } from '../src/plugin-navigation.ts';

/** For plugin-menu.check.ts only: a plugin with several of its thing, invented, and a server that answers when it is told to. `?things=` says how many there are and `?stages=` on how many stages. Development has one thing and no numbers. `?mixed` has all in one group. The bookings of one day are a page of their own that no menu has. */
const asked = new URLSearchParams(location.search), many = Number(asked.get('things') ?? 4), stages = ['dev', 'test', 'production'].slice(-Number(asked.get('stages') ?? 3));
/** `?names=` has names of another kind, one after the other. */
const NAMES = asked.get('names')?.split('|') ?? ['Kiln', 'Long hall', 'Print studio', 'Tasting table with a very long name'];
const answer = (stage: Stage) => {
  const op = (id: string, more: object = {}) => ({ id: `rooms.${id}`, right: 'read', version: 1, available: true, ...more }), page = (more: object) => ({ read: op('list'), actions: [op('print', { label: 'Print' }), op('export', { label: 'export', right: 'export', available: false, reason: 'not_registered' })], tabs: ['ask', 'coming'], tabDetails: [{ id: 'ask', label: 'To confirm', tone: 'busy' }, { id: 'coming', label: 'coming', tone: 'none' }], ...more });
  const things = Array.from({ length: stage === 'dev' ? 1 : many }, (_, n) => page({ page: 'one', thing: `t${n}`, label: NAMES[n] ?? `Room ${n + 1}`, ...(n === 0 ? { settings: true } : {}), ...(n === 1 ? { word: 'Closed' } : { count: stage === 'production' ? n * 700 : 0 }) }));
  return { v: 1, status: 'ok', stage: { at: stage, of: stages }, plugin: 'rooms', title: asked.get('name') ?? 'Rooms', things: { one: 'room', many: 'Rooms' }, icon: 'calendar', place: 'visitors', settings: true, groups: ((all: unknown) => asked.has('mixed') ? [{ label: 'Each room', items: [all, ...things] }] : [{ items: [all] }, ...(things.length ? [{ label: 'Each room', items: things }] : [])])(page({ page: 'all', label: 'All bookings', count: 5 })) };
};
/** The check answers for the server: `reply()` with what is asked for, or with something else. */
let reply: (x?: unknown) => void = () => {}, who: (x: string) => void = () => {};
function Page() {
  const [hash, setHash] = useState(location.hash), route = routeOf(hash) ?? routeOf('#/plugins/rooms')!, [got, setGot] = useState<{ stage: Stage; nav: Navigation | null } | null>(null), [did, setDid] = useState(''), [person, setPerson] = useState('jo 1'), [sub, setSub] = useState<Place | null | 'reading'>('reading');
  window.onhashchange = () => setHash(location.hash);
  const day = route.page === 'day' ? { plugin: 'rooms', stage: route.stage, page: 'day', thing: route.thing } : null;
  Object.assign(window, { open: (x: object) => { const { groups: [{ items: [all] }], settings: _, ...head } = answer(route.stage) as any; setSub(readPage({ ...head, item: { ...all, page: 'day', ...(route.thing ? { thing: route.thing } : {}), label: 'Tuesday', under: { page: route.thing ? 'one' : 'all', thing: route.thing }, ...x } }, day!)); }, who: who = setPerson, answer: () => answer(route.stage), reply: reply = (x: unknown = answer(route.stage)) => setGot({ stage: route.stage, nav: readNavigation(x, { plugin: 'rooms', stage: route.stage }) }) });
  return <Shell site={{ name: 'Ninefold Yard', address: 'On this computer' }} person={{ role: 'jo@example.test' }} status={<span role="status">{did}</span>} sections={[{ items: [{ label: 'Pages', href: '#/pages', icon: 'pages' }, { label: 'Rooms', href: '#/plugins/rooms', icon: 'extension', current: true }] }]}>
    <WithMenu who={person} sub={day && sub} nav={got?.stage === route.stage ? got.nav : undefined} at={route} name="Rooms" onGo={(to, instead) => { if (instead) location.replace(to); else location.hash = to; }} onAgain={() => { setGot(null); setDid('Asked again'); }}>{(at, place) => <>
      <PluginHead title={at.settings ? 'Settings' : place!.label} actions={place && !at.settings && <Offers of={place.actions} onDo={o => setDid(o.id)} />} />
      <div className="wb-body"><label style={{ padding: 24 }}>Note <input /></label></div></>}</WithMenu>
  </Shell>;
}
createRoot(document.getElementById('root')!).render(<Page />);
