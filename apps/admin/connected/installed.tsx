// An installation. Its site, with its own fields and page template, is whatever was imported into it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Shell, type Body, type PageLink, type RecordSchema, type RenderedPage } from '../src/index.ts';
import { AccountScreen } from './account.tsx';
import { Agents } from './agents.tsx';
import { ownership, type Entry, type Installation } from './connection.ts';
import { Door } from './door.tsx';
import { InstallationScreen } from './installation.tsx';
import { PeopleScreen } from './people.tsx';
import { ACCOUNT, start, Workbench, type Inside, type Look, type Project, type Screen } from './workbench.tsx';

/** What an imported template exports. The server passes on what the operator’s import checked. */
interface Template {
  pages(records: { [id: string]: Body }): PageLink[];
  render(request: { path: string; records: { [id: string]: Body }; purpose: 'preview'; look: Look }): RenderedPage;
}
const HERE = '#/installation';

function Installed({ person, link, onSignOut, onNamed }: Inside) {
  const [here, setHere] = useState<Installation>();
  const [project, setProject] = useState<Project>();
  const [old, setOld] = useState(false);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const go = () => setHash(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  const loaded = useRef(''), tries = useRef(0);
  const read = useCallback(async () => {
    try {
      const now = await link.installation(), { site } = now;
      if (site && loaded.current !== site.digest) {
        // A browser can remember that an address failed, so each try has its own.
        const template: Template = await import(`/workbench/site/${site.digest}.js?${++tries.current}`);
        loaded.current = site.digest;
        setProject({ name: site.name, address: 'On this computer', pagesOf: id => template.pages({ [id]: {} }),
          render: (path, records, purpose, look) => template.render({ path, records, purpose, look }) });
      }
      setHere(was => JSON.stringify(was) === JSON.stringify(now) ? was : now); setOld(false);
    } catch { setOld(true); }
  }, [link]);
  // An import or an update happens in a terminal, so look again every few seconds. What someone is typing stays.
  useEffect(() => {
    void read();
    const look = () => { if (document.visibilityState === 'visible') void read(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', look);
    return () => { clearInterval(every); removeEventListener('focus', look); };
  }, [read]);

  if (!here) return <Door title="Wiblet">{old ? <><p role="alert">The server didn’t say what is on this installation.</p>
    <button type="button" className="wb-button" data-main autoFocus onClick={() => void read()}>Try again</button></> : <p role="status">Reading what is here…</p>}</Door>;
  /** Only for an owner. */
  const screens: Screen[] = here.owner ? [{ label: 'This installation', href: HERE, render: () => <InstallationScreen here={here} old={old} link={link} onRead={() => void read()} /> },
    ...(project ? [{ label: 'Agents', href: '#/agents', render: (entries: Entry[], schema: RecordSchema) => <Agents person={person} link={link} entries={entries} schema={schema} contained={here.contained === true} /> },
      { label: 'People', href: '#/people', render: (_: Entry[], schema: RecordSchema) => <PeopleScreen link={link} several={schema.plural ?? `${schema.label}s`} /> }] : [])] : [];
  if (here.site && project) return <Workbench person={person} link={link} onSignOut={onSignOut} onNamed={onNamed} project={project} screens={screens} />;
  const own = hash === ACCOUNT;
  return <Shell site={{ name: 'Wiblet', address: 'No site yet' }} person={{ name: person.name || person.email, role: person.name ? person.email : '', href: ACCOUNT, current: own }}
    account={<button type="button" className="wb-button" onClick={onSignOut}>Sign out</button>} status={<span role="status">No site yet</span>}
    sections={screens.length ? [{ label: 'Owner', items: [{ label: 'This installation', href: HERE, current: !own }] }] : []}>
    {own ? <AccountScreen person={person} link={link} onNamed={onNamed} /> : here.owner ? <InstallationScreen here={here} old={old} link={link} onRead={() => void read()} /> : <div className="wb-list"><h1>Nothing here yet</h1><p>The owner hasn’t imported a site.</p></div>}
  </Shell>;
}

start({ ownership, inside: p => <Installed {...p} /> });
