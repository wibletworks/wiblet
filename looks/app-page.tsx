import { createRoot } from 'react-dom/client';
import { schema, served } from '../apps/admin/example/fixture.ts';
import { pages, renderSite } from '../apps/admin/example/site.ts';
import { MemoryDrafts } from '../apps/admin/example/memory-drafts.ts';
import { Workbench } from '../apps/admin/connected/workbench.tsx';
import { InstallationScreen } from '../apps/admin/connected/installation.tsx';
import { Agents } from '../apps/admin/connected/agents.tsx';
import { Claim } from '../apps/admin/connected/claim.tsx';
const jo = { id: 'u-jo', name: 'Jo Example', email: 'jo@example.test' };
const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
window.fetch = (async (p: string) => /get-session/.test(p) ? json({ session: {}, user: jo }) : /activity/.test(p) ? json({ status: 'ok', more: false, activity: [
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
createRoot(document.getElementById('root')!).render(location.search === '?claim' ? <Claim command="docker compose exec wiblet wiblet claim" onIn={() => {}} onClosed={() => {}} />
  : <Workbench person={jo} link={link} onSignOut={() => {}} project={project as any} screens={[{ label: 'This installation', href: '#/installation', render: () => <InstallationScreen here={here} old={false} link={link} onRead={() => {}} /> },
    { label: 'Agents', href: '#/agents', render: (entries, s) => <Agents person={jo} link={link} entries={entries} schema={s} /> }]} />);
