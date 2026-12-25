import { useId, useState } from 'react';
import { Icon } from '../../src/index.ts';
import { when } from '../when.ts';
import type { Fault, Found, State, Way } from './contract.ts';
import { Copyable, Say, Step } from './frame.tsx';
import type { Asking } from './use-source.tsx';
import { folderFor, howMany, leftSays, placeIn, shortOf, shut, START } from './where.ts';

interface Here { source: Asking; onBack(): void }

/** The four ways to a first site. Pressing one goes on with it, so nothing here is a filled button. */
export function Choose({ source }: { source: Asking }) {
  const { ways, projects } = source.state!, { trouble, busy } = source;
  const rows: { [way in Way]: { title: string; says: string } } = {
    new: { title: 'Start a new site', says: 'An empty one to build on. You name it, and Wiblet makes its folder.' },
    git: { title: 'Bring one in from Git', says: 'From GitHub, GitLab or a server of your own, also a private one.' },
    folder: { title: 'Use a folder that is here', says: projects.length ? `${projects.length === 1 ? projects[0]!.name : howMany(projects.length, 'site')} in the projects folder on this computer.` : 'From the projects folder on this computer. There is none in it now.' },
    example: { title: 'Try the example', says: 'An invented gallery to look around in. This copy of Wiblet is then only for trying things out.' },
  };
  const all = (['new', 'git', 'folder', 'example'] as const).filter(w => ways.includes(w));
  return <Step title="Where does your site come from?" lead="This copy of Wiblet looks after one site, and keeps the first that you bring in. You see it before it comes in." trouble={trouble} note="Nothing goes on the internet yet. You turn on publishing later, when you want it.">
    <ul className="wb-ways" role="list">{all.map(way => {
      const { title, says } = rows[way], inside = <><span><b>{title}</b><small>{says}</small></span><Icon name="next" /></>;
      return <li key={way}>{way === 'example' ? <button type="button" aria-disabled={busy} onClick={() => { if (!busy) void source.ask({ do: 'example' }); }}>{inside}</button> : <a href={`${START}/${way}`} onClick={source.mend}>{inside}</a>}</li>;
    })}</ul>
  </Step>;
}

const NEW = 'Start a new site';
export function New({ source, onBack }: Here) {
  const { trouble, busy } = source, [name, setName] = useState(''), id = useId(), folder = folderFor(name);
  return <Step crumb={NEW} title="What is it called?" lead="The name that people know it by." worker="compositor" away={!!trouble} trouble={null}
    back={onBack} main={{ of: ['Make it', 'Making…'], works: busy }} onGo={() => void source.ask({ do: 'new', name: name.trim() })}>
    <div className="wb-field"><label htmlFor={id}>Name</label><input id={id} name="site" required maxLength={100} autoComplete="off" placeholder="Ninefold Yard" value={name} aria-describedby={`${id}-said`} aria-invalid={!!trouble || undefined} onChange={e => { setName(e.target.value); source.mend(); }} />
      <Say id={`${id}-said`} trouble={trouble} /></div>
    <dl className="wb-facts"><div><dt>Folder</dt><dd><code>projects/{folder || 'your-site'}</code></dd></div><div><dt>In it</dt><dd>A first page to build on, and a Git repository of its own.</dd></div><div><dt>Online</dt><dd>Nothing. It stays on this computer until you publish.</dd></div></dl>
  </Step>;
}
/** The folder is there, or needs one command of theirs. */
export function Where({ source, onBack }: Here) {
  const { path, made, command } = source.state!.folder!, { trouble, busy } = source, look = () => void source.ask({ do: 'look' });
  return made ? <Step crumb={NEW} title="Its folder is ready" lead="Open it in your editor and build the site there. Wiblet shows what is in it." worker="compositor" trouble={trouble} back={onBack} main={{ of: ['See its first page', 'Drawing it…'], works: busy }} onGo={look}><Copyable text={path} label="Folder" /></Step>
    : <Step crumb={NEW} title="One command makes its folder" lead="Wiblet isn’t allowed to write in this folder, so you do it. In a terminal in Wiblet’s folder, run:" worker="compositor" trouble={trouble} back={onBack} main={{ of: ['I’ve run it', 'Looking…'], works: busy }} onGo={look}>
      <Copyable text={command ?? ''} label="Command" /><p className="wb-small">It makes <code>{path}</code>.</p></Step>;
}

/** Which of the sites in the projects folder. */
export function Folder({ source, onBack }: Here) {
  const { projects } = source.state!, { trouble, busy } = source, id = useId(), [folder, setFolder] = useState(projects[0]?.folder ?? ''), now = projects.some(p => p.folder === folder) ? folder : projects[0]?.folder ?? '';
  if (!projects.length) return <Step crumb="Use a folder that is here" title="No site is in the projects folder" lead="Put your site’s folder in projects, beside the examples. Then look again." trouble={trouble} back={onBack} main={{ of: ['Look again', 'Looking…'], works: busy }} onGo={() => void source.read()} />;
  return <Step crumb="Use a folder that is here" title="Which one is it?" lead="These are in the projects folder, on the computer Wiblet runs on." trouble={trouble} back={onBack} main={{ of: ['Look at it', 'Looking…'], works: busy }} onGo={() => void source.ask({ do: 'folder', folder: now })}>
    <ul className="wb-choose">{projects.map(p => <li key={p.folder}><label><input type="radio" name={id} checked={now === p.folder} onChange={() => { setFolder(p.folder); source.mend(); }} /><span><b>{p.name}</b><small><code>projects/{p.folder}</code></small></span></label></li>)}</ul>
  </Step>;
}

const DOING = ['Get its files', 'Check them', 'Draw its first page'];
/** Nothing to do but wait. What is said here is what the server says that it does. */
export function Getting({ source, onBack }: Here) {
  const s = source.state!, { trouble, busy } = source, of = s.way === 'git' ? shortOf(s.repository?.address ?? '') : 'your site', at = s.busy === 'checking' ? 1 : 0;
  return <Step crumb={s.way === 'git' ? 'Bring one in from Git' : undefined} title="Getting your site" lead={<>From <strong>{of}</strong>. This takes a moment, two minutes at most.</>} worker="runner" trouble={trouble} back={onBack}
    main={{ of: ['Try again', 'Getting…'], works: busy }} onGo={() => void source.ask({ do: 'look' })}>
    <ol className="wb-doing">{DOING.map((what, n) => <li key={what} aria-current={n === at ? 'step' : undefined}><i className="wb-dot" data-tone={n < at ? 'ok' : n === at ? 'busy' : 'none'} aria-hidden="true" />{what}<small>{n < at ? 'Done' : n === at ? 'Now' : ''}</small></li>)}</ol>
    <p className="wb-vh" role="status">{DOING[at]}</p>
  </Step>;
}

const Faults = ({ of }: { of: Fault[] }) => <ul className="wb-faults">{of.map((f, n) => <li key={`${n} ${placeIn(f)}`}><p><strong>{f.says}</strong> {f.fix}</p><p className="wb-small"><code>{placeIn(f)}</code></p>{f.source && <pre><code>{f.source}</code></pre>}</li>)}</ul>;
const Left = ({ of }: { of: Found['left'] }) => <ul className="wb-left">{of.map(l => <li key={l.name}><code>{l.name}</code><small>{leftSays(l)}</small></li>)}</ul>;

/** What is wrong in the site, with the place and what mends it. It is mended where the site is made, so this only looks again. */
export function Check({ source, onBack }: Here) {
  const { faults = [], left = [], way } = source.state!, { trouble, busy } = source;
  return <Step title={faults.length === 1 ? 'One thing to put right first' : `${faults.length} things to put right first`} trouble={trouble}
    lead={way === 'git' ? 'Nothing was brought in. Put this right in the repository, then check again.' : 'Nothing was brought in. Put this right in its folder, then check again.'} back={onBack} main={{ of: ['Check again', 'Checking…'], works: busy }} onGo={() => void source.ask({ do: 'look' })}>
    <Faults of={faults} />{left.length > 0 && <section><h2>Left out of it</h2><p className="wb-small">These are in the repository, and Wiblet can’t use them.</p><Left of={left} /></section>}
  </Step>;
}

/** The whole site as it would come in, before it does. */
export function Here({ source, onBack }: Here) {
  const s = source.state!, f = s.found!, { trouble, busy, asked } = source, many = f.pages.length, some = f.pages.slice(0, 5);
  return <Step title={`This is ${f.name}`} lead={s.way === 'example' ? 'Everyone and everything in it is invented. Once it is in, this copy of Wiblet is for trying things out.' : 'Look at it first. Its code will run in this admin, so only bring in a site that you trust.'} trouble={trouble} back={onBack}
    main={{ of: ['Bring it in', asked === 'look' ? 'Looking…' : 'Bringing it in…'], works: busy }} onGo={() => void source.ask({ do: 'bring-in', mark: f.mark })}>
    <div className="wb-found"><dl className="wb-facts">
      {s.way === 'git' && s.repository && <div><dt>From</dt><dd>{shortOf(s.repository.address)}{s.repository.branch && `, ${s.repository.branch}`}</dd></div>}
      {s.way === 'new' && s.folder && <div><dt>Folder</dt><dd><code>{s.folder.path}</code></dd></div>}
      {f.commit && <div><dt>Commit</dt><dd><code>{f.commit.id.slice(0, 7)}</code>, {when(f.commit.at)}</dd></div>}
      <div><dt>{many === 1 ? 'One page' : `${many} pages`}</dt><dd><ul>{some.map(p => <li key={p}><code>{p}</code></li>)}{many > some.length && <li>and {many - some.length} more</li>}</ul></dd></div>
    </dl><FirstPage name={f.name} html={f.first} /></div>
    {f.version && <p className="wb-small">{f.version}</p>}
    {f.worth.length > 0 && <section><h2>Worth a look</h2><p className="wb-small">It can come in as it is.</p><Faults of={f.worth} /></section>}
    {f.left.length > 0 && <section><h2>Left out of it</h2><p className="wb-small">These are in the repository, and Wiblet can’t use them.</p><Left of={f.left} /></section>}
  </Step>;
}
/** A picture of it: a stranger’s page, so it runs nothing, fetches nothing, and can’t be pressed or tabbed into. */
const FirstPage = ({ name, html }: { name: string; html: string }) => <div className="wb-first-page" role="img" aria-label={`The first page of ${name}, as visitors would see it`}><iframe title={`The first page of ${name}`} sandbox="" srcDoc={shut(html)} inert tabIndex={-1} loading="eager" /></div>;

const NEXT = [
  { title: 'Edit a page', says: 'Nobody sees it until you publish.', href: '#/pages' },
  { title: 'Invite someone', says: 'Say what they may do, and send them a link.', href: '#/people' },
  { title: 'Turn on publishing', says: 'One command on this computer. General has it.', href: '#/installation' },
  { title: 'Let an agent in', says: 'It can read and prepare. People approve.', href: '#/agents' },
];
/** The end of it. From here on this screen never comes back. */
export const Ready = ({ state, onOpen }: { state: State; onOpen(): void }) => <Step title={`${state.site!.name} is in`} lead="It is in Wiblet now, and not on the internet. Here is what people do next." worker="lamplighter" trouble={null} main={{ of: ['Open Wiblet'] }} onGo={onOpen}>
  <ul className="wb-ways" role="list">{NEXT.map(n => <li key={n.href}><a href={n.href} onClick={() => onOpen()}><span><b>{n.title}</b><small>{n.says}</small></span><Icon name="next" /></a></li>)}</ul>
</Step>;
