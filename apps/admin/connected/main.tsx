// The local example. Only `pnpm local` serves it. An installation’s entry is installed.tsx, which has no site of its own.
import { schema } from '../example/fixture.ts';
import { pages, renderSite } from '../example/site.ts';
import { Agents } from './agents.tsx';
import { editAt, ONLY, start, Workbench, type Project } from './workbench.tsx';

const project: Project = {
  name: 'Alder Street Rooms', address: 'Synthetic local site', schema, render: renderSite,
  // The site’s home page names only its first exhibition.
  pagesOf: id => [{ path: `/exhibitions/${id}`, label: 'Its own page' }, ...pages.filter(p => p.path === '/exhibitions' || (p.path === '/' && id === ONLY))],
};
start({ what: 'This is the local example, with invented people and content. It can’t be claimed.', inside: p => <Workbench {...p} project={project} screens={[{ label: 'Agents', href: '#/agents', icon: 'agent', under: 'settings', render: (entries, schema) => <Agents person={p.person} link={p.link} entries={entries} schema={schema} editAt={editAt} /> }]} /> });
