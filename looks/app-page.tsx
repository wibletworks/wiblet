import { createRoot } from 'react-dom/client';
import { schema, served } from '../apps/admin/example/fixture.ts';
import { pages, renderSite } from '../apps/admin/example/site.ts';
import { MemoryDrafts } from '../apps/admin/example/memory-drafts.ts';
import { Workbench } from '../apps/admin/connected/workbench.tsx';
import { InstallationScreen } from '../apps/admin/connected/installation.tsx';
import { Agents } from '../apps/admin/connected/agents.tsx';
import { PeopleScreen } from '../apps/admin/connected/people.tsx';
import { Join } from '../apps/admin/connected/join.tsx';
import { Claim } from '../apps/admin/connected/claim.tsx';
const jo = { id: 'u-jo', name: 'Jo Example', email: 'jo@example.test' };
const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
window.fetch = (async (p: string) => /join\/read/.test(p) ? json({ kind: 'invitation', name: 'Mira Vale', email: 'mira@example.test', jobs: ['editor'], by: 'Jo Example', site: 'Alder Street Rooms', endsAt: '2027-01-08T10:00:00Z' }) : /get-session/.test(p) ? json({ session: {}, user: jo }) : /activity/.test(p) ? json({ status: 'ok', more: false, activity: [
  { id: '3', at: '2027-01-02T10:00:00Z', what: 'saved', revision: 4, person: jo, agent: { id: 'a-1', client: 'Label writer' } }, { id: '2', at: '2027-01-02T09:00:00Z', what: 'issued', person: jo, agent: { id: 'a-1', client: 'Label writer' } }] })
  : json({ owner: true, agents: [{ id: 'a-1', client: 'Label writer', yours: true, by: 'Jo Example', lent: [{ draftId: 'tides', fields: ['summary'] }], choices: [], expiresAt: '2027-01-03T10:00:00Z', ended: false }] })) as typeof fetch;
const drafts = new MemoryDrafts(served), ids = Object.keys(served), nope = async () => null as never;
const mark = 'm';
const structure = { mayChange: true, mark, collections: [
  { id: 'site', label: 'Exhibition', plural: 'Exhibitions', main: true as const, nameField: 'title', mayAdd: true, owner: 'project' as const, revision: 1, ready: [], fields: schema.fields.map(f => ({ ...f, owner: 'project' as const })) },
  { id: 'artist', label: 'Artist', plural: 'Artists', nameField: 'name', mayAdd: true, owner: 'site' as const, revision: 1, seenBy: 'everyone' as const, keptBy: 'creators' as const, fields: [{ id: 'name', label: 'Name', type: 'text' as const, display: 'title' as const, owner: 'site' as const }] }] };
const keep = () => ({ load: () => null, store: () => {}, clear: () => {} });
const link: any = { installation: nope, signIns: async () => ({ status: 'ok', more: true, signIns: [{ id: 2, at: '2027-01-02T10:00:00Z', what: 'signed-in', person: jo }, { id: 1, at: '2027-01-01T18:00:00Z', what: 'signed-out', person: jo }] }),
  structure: async () => structure, change: nope, entries: async (c?: string) => c ? [{ id: 'e-1', title: 'Iris Calloway' }, { id: 'e-2', title: 'Per Lindqvist' }] : ids.map(id => ({ id, title: String(served[id]!.title) })), uses: async () => [], create: async () => ({ status: 'unknown' }),
  open: () => ({ gateway: drafts.as('Jo'), recovery: keep(), choices: { choices: async (f: string) => ({ status: 'ok', choices: (schema.fields.find(x => x.id === f) as any).options }), read: async (f: string) => ({ status: 'ok', choices: (schema.fields.find(x => x.id === f) as any).options }) } }),
  request: async (path: string) => /destinations/.test(path) ? [{ id: 'test', label: 'Test site', url: 'http://127.0.0.1/', may: ['prepare', 'approve', 'publish'] }] : /served$/.test(path) ? { served: [] } : /compare$/.test(path) ? { destination: { id: 'test', label: 'Test site', url: 'http://127.0.0.1/' }, serving: { releaseId: 't-3', generation: 3 }, differences: [{ recordId: 'tides', recordTitle: 'Tides', fieldId: 'summary', live: 'a', draft: 'b' }], blockers: [], records: {} }
    : /history/.test(path) ? { releases: [3, 2, 1].map(n => ({ releaseId: `t-${n}`, generation: n, by: 'Kit', at: '2026-12-24T09:00:00Z', note: n === 2 ? 'Corrected the dates' : '', current: n === 3, otherDesign: false, removes: [] })) } : { copies: [{ candidateId: 'c-7', preparedBy: 'Jo', preparedAt: '2026-12-24T10:00:00Z', note: 'Please look', changes: 2, approved: false }] },
  keep, hasKept: () => false, leave: () => 'nothing' };
const here: any = { owner: true, tool: 'docker compose exec wiblet wiblet', site: { id: 'yard', name: 'Alder Street Rooms', digest: 'a1b2c3d4e5f6a7' }, collections: [{ id: 's', label: 'Exhibition', plural: 'Exhibitions', entries: 3 }, { id: 'a', label: 'Artist', plural: 'Artists', entries: 2 }], plugins: [] };
const project = { name: 'Alder Street Rooms', address: 'On this computer', schema, render: renderSite, pagesOf: (id: string) => [{ path: `/exhibitions/${id}`, label: 'Its own page' }, ...pages.filter(p => p.path === '/exhibitions')] };

const people = { status: 'ok', people: [
  { id: 'u-jo', name: 'Jo Example', email: 'jo@example.test', you: true, first: true, jobs: ['owner'], acts: ['prepare', 'approve', 'publish'], agents: 1, lastSignIn: '2027-01-02T10:00:00Z' },
  { id: 'u-kit', name: 'Kit Marsh', email: 'kit@example.test', you: false, first: false, jobs: ['editor', 'reviewer'], acts: ['prepare', 'approve', 'publish'], agents: 2, lastSignIn: '2027-01-01T10:00:00Z' },
  { id: 'u-ana', name: 'Ana Brook', email: 'ana.brook@example.test', you: false, first: false, jobs: [], has: { create: true, read: 5, save: 3 }, acts: [], agents: 0 }],
  invitations: [{ id: 'v-1', name: 'Mira Vale', email: 'mira@example.test', jobs: ['editor'], endsAt: '2027-01-08T10:00:00Z', by: 'Jo Example' }] };
const deeds = { status: 'ok', more: true, events: [{ id: 4, at: '2027-01-02T10:00:00Z', what: 'invited', by: 'Jo Example', about: 'Mira Vale', jobs: ['editor'] }, { id: 3, at: '2027-01-01T10:00:00Z', what: 'changed', by: 'Jo Example', about: 'Kit Marsh', was: ['editor'], jobs: ['editor', 'reviewer'] }, { id: 2, at: '2026-12-30T10:00:00Z', what: 'joined', by: 'Kit Marsh', jobs: ['editor'] }] };
const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1';
const art = (bg: string, fg: string, n: number) => `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n % 2 ? 300 : 400} ${n % 3 ? 300 : 400}"><rect width="400" height="400" fill="${bg}"/><circle cx="${90 + n * 20}" cy="150" r="${50 + n * 8}" fill="${fg}"/><path d="M0 ${220 + n * 6}q100-60 200 0t200 0v200H0z" fill="${fg}" opacity=".6"/></svg>`)}`;
const srcs: { [id: string]: string } = {}, names = ['Slow granite', 'Harbour at five', 'Salt paper, second state', 'A ladder for rain', 'Tide lines, red', 'Low water', 'Install view with a rather long name that goes over two lines', 'River banks'];
const lib = { mayAdd: true, pictures: names.map((label, n) => { const id = `pic-${n}`; srcs[id] = art(['#e9d8c6', '#20303a', '#dfe5de', '#f3e2b8', '#c9d6df', '#3a2a35', '#efe9dd', '#cfd8c4'][n]!, ['#a4452c', '#e9b872', '#33503f', '#2b3a67', '#7a2e2e', '#d9a5b3', '#4b4b4b', '#8a5a2b'][n]!, n);
  return { id, revision: 1, label, credit: n % 2 ? '' : 'Iris Calloway', alt: n === 1 || n === 5 ? '' : 'Two shapes above a wavy band.', type: 'image/jpeg', width: 2000, height: 1500, bytes: 412000, at: '2027-01-01T10:00:00Z', by: 'Jo Example', uses: n % 3 === 0 ? ids.slice(0, 2).map(i => ({ id: i, field: 'cover', title: String(served[i]!.title) })) : [] }; }) };
const old = link.request; link.request = async (path: string, body?: any) => /people\/events/.test(path) ? deeds : /people$/.test(path) ? body ? { status: 'saved', link: { code: 'x7Kq2mVb9TzR4wLcY8nJ', endsAt: '2027-01-08T10:00:00Z' } } : people
  : /settings$/.test(path) ? { status: 'ok', destinations: [{ id: 'test', label: 'Test site', url: 'http://127.0.0.1:4100/', private: false, version: 1, independent: false, others: ['Kit Marsh'] }] }
  : /account$/.test(path) ? { sessions: [{ current: true, at: '2027-01-02T10:00:00Z', until: '2027-01-02T22:00:00Z', agent: chrome }, { current: false, at: '2027-01-02T08:00:00Z', until: '2027-01-02T20:00:00Z', agent: iphone }] } : /account\/name/.test(path) ? { status: 'saved', name: body.name } : old(path, body);
link.exchange = async (path: string, sent?: any) => { const id = /pictures\/([^?]+)$/.exec(path)?.[1]; return sent?.file ? { status: 201, said: { id: 'pic-3' } } : sent ? { status: 200, said: { status: 'saved' } } : id ? { status: 200, said: { id, src: srcs[id] } } : { status: 200, said: lib }; };
createRoot(document.getElementById('root')!).render(location.search === '?join' ? <Join code="x7Kq2mVb9TzR4wLcY8nJ" here={null} onIn={() => {}} onLeave={() => {}} /> : location.search === '?claim' ? <Claim command="docker compose exec wiblet wiblet claim" onIn={() => {}} onClosed={() => {}} />
  : <Workbench person={jo} link={link} onSignOut={() => {}} project={project as any} onNamed={() => {}} screens={[{ label: 'General', href: '#/installation', icon: 'installation', under: 'settings', render: () => <InstallationScreen here={here} old={false} link={link} onRead={() => {}} /> },
    { label: 'People', href: '#/people', icon: 'people', under: 'settings', deep: true, render: (_, s, at) => <PeopleScreen link={link} at={at} several={s.plural ?? 'Exhibitions'} /> },
    { label: 'Agents', href: '#/agents', icon: 'agent', under: 'settings', render: (entries, s) => <Agents person={jo} link={link} entries={entries} schema={s} /> }]} />);
