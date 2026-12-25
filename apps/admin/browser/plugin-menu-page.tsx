import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/connected.css'; // All that the installation has, one after the other.
import '../connected/pages.css';
import '../connected/site.css';
import '../connected/entries.css';
import '../connected/structure.css';
import '../connected/agents.css';
import '../connected/secrets.css';
import '../connected/full-screen.css';
import '../connected/first-launch.css';
import '../connected/plugins.css';
import { Notice, Notices, Shell } from '../src/index.ts';
import { Offers, PluginHead, WithMenu } from '../src/ui/plugin-menu.tsx';
import { routeOf, type Asks, type Place, type Route, type Stage } from '../src/plugin-navigation.ts';

/** For plugin-menu.check.ts only: a plugin with several of its thing, invented, and a server that answers when it is told to. `?things=` says how many there are and `?stages=` on how many stages. Development has one thing and no numbers. `?mixed` has all in one group. The bookings of one day are a page of their own that no menu has. */
const asked = new URLSearchParams(location.search), many = Number(asked.get('things') ?? 4), stages = ['dev', 'test', 'production'].slice(-Number(asked.get('stages') ?? 3));
/** `?names=` has names of another kind, one after the other. */
const NAMES = asked.get('names')?.split('|') ?? ['Kiln', 'Long hall', 'Print studio', 'Tasting table with a very long name'];
const answer = (stage: Stage) => {
  const op = (id: string, more: object = {}) => ({ id: `rooms.${id}`, right: 'read', version: 1, available: true, ...more }), page = (more: object) => ({ read: op('list'), actions: [op('print', { label: 'Print' }), op('export', { label: 'export', right: 'export', available: false, reason: 'not_registered' })], tabs: ['ask', 'coming'], tabDetails: [{ id: 'ask', label: 'To confirm', tone: 'busy' }, { id: 'coming', label: 'coming', tone: 'none' }], ...more });
  const things = Array.from({ length: stage === 'dev' ? 1 : many }, (_, n) => page({ page: 'one', thing: `t${n}`, label: NAMES[n] ?? `Room ${n + 1}`, ...(n === 0 ? { settings: true } : {}), ...(n === 1 ? { word: 'Closed' } : { count: stage === 'production' ? n * 700 : 0 }) }));
  return { v: 1, status: 'ok', stage: { at: stage, of: stages }, plugin: 'rooms', title: asked.get('name') ?? 'Rooms', things: { one: 'room', many: 'Rooms' }, icon: 'calendar', place: 'visitors', settings: true, groups: ((all: unknown) => asked.has('mixed') ? [{ label: 'Each room', items: [all, ...things] }] : [{ items: [all] }, ...(things.length ? [{ label: 'Each room', items: things }] : [])])(page({ page: 'all', label: 'All bookings', count: 5 })) };
};
/** What was asked and isn’t answered. The check answers for the server: `reply()` with what is asked for, or with something else, and `fail()` for no answer. */
const waiting: { what: Asks; ok(x: unknown): void; no(): void }[] = [];
const ask = (what: Asks) => new Promise<unknown>((ok, no) => { waiting.push({ what, ok, no: () => no(new Error('No answer')) }); });
/** The bookings of one day, as the server has a page of a thing: called like the thing. */
const day = ({ stage, thing }: { stage: Stage; thing: string | null }, more: object) => { const { groups, settings: _, ...head } = answer(stage) as any, all = groups.flatMap((g: any) => g.items), over = all.find((i: any) => i.page === (thing ? 'one' : 'all') && i.thing === (thing ?? undefined)); return { ...head, item: { ...over, page: 'day', under: { page: over.page, thing }, ...more } }; };
/** On its own, as every screen is, so that its head is another one each time. */
function Screen({ at, place, onDo }: { at: Route; place: Place | null; onDo(id: string): void }) {
  return <><PluginHead title={at.settings ? 'Settings' : place!.label} actions={place && !at.settings && <Offers of={place.actions} onDo={o => onDo(o.id)} />} />
    <div className="wb-body"><label style={{ padding: 24 }}>Note <input /></label></div></>;
}
function Page() {
  const [hash, setHash] = useState(location.hash), route = routeOf(hash) ?? routeOf('#/plugins/rooms')!, [did, setDid] = useState(''), [person, setPerson] = useState('jo 1'), [again, setAgain] = useState(0);
  window.onhashchange = () => setHash(location.hash);
  Object.assign(window, { who: setPerson, again: () => setAgain(n => n + 1), answer: (stage = route.stage) => answer(stage), waiting, reply: async (x?: unknown, action = 'menu', more = {}) => {
    const next = () => waiting.findLast(w => w.what.action === action); if (!next()) setAgain(n => n + 1); while (!next()) await new Promise(r => setTimeout(r, 5));
    const w = next()!; for (const old of waiting.filter(o => o.what.action === action)) waiting.splice(waiting.indexOf(old), 1); if (x === 'fail') w.no(); else w.ok(x !== undefined ? x : (w.what.action === 'open' ? day(w.what, more) : answer(w.what.stage))); await new Promise(r => setTimeout(r, 20));
  } });
  return <Shell site={{ name: 'Ninefold Yard', address: 'On this computer' }} person={{ role: 'jo@example.test' }} status={<span role="status">{did}</span>} sections={[{ items: [{ label: 'Pages', href: '#/pages', icon: 'pages' }, { label: 'Rooms', href: '#/plugins/rooms', icon: 'extension', current: true }] }]}>
    <WithMenu who={person} at={route} name="Rooms" ask={ask} again={again} onGo={(to, instead) => { if (instead) location.replace(to); else location.hash = to; }} notices={asked.has('said') && <Notices><Notice>Ines Vold is confirmed.</Notice></Notices>}>{(at, place) => <Screen key={`${at.page} ${at.thing} ${at.stage}`} {...{ at, place }} onDo={setDid} />}</WithMenu>
  </Shell>;
}
createRoot(document.getElementById('root')!).render(<Page />);
