// An installation. Its site, with its own fields and page template, is whatever was imported into it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Empty, Shell, type RecordSchema } from '../src/index.ts';
import { AccountScreen } from './account.tsx';
import { Agents } from './agents.tsx';
import { ownership, type Entry, type Installation } from './connection.ts';
import { Door } from './door.tsx';
import { draftRoute } from './draft-address.ts';
import { FullScreen } from './full-screen.tsx';
import { InstallationScreen } from './installation.tsx';
import { PeopleScreen } from './people.tsx';
import { withEntries } from '../src/entry-pages.ts';
import type { Template } from './site-preview.ts';
import { SourceCode } from './source.tsx';
import { ACCOUNT, editAt, settingsList, start, Workbench, type Inside, type Project, type Screen } from './workbench.tsx';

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
        const code: Template = await import(`/workbench/site/${site.digest}.js?${++tries.current}`), template: Template = { pages: code.pages, render: code.render, draws: site.draws };
        loaded.current = site.digest;
        // One whose code draws collections made here can count on them, also where there are no entries to give.
        const plain = site.draws?.length ? withEntries(template, site.draws, {}) : template, none = { pages: {}, menus: {}, details: {}, design: {} };
        setProject({ name: site.name, address: 'On this computer', template, pagesOf: id => plain.pages({ [id]: {} }, none),
          render: (path, records, purpose, look) => plain.render({ path, records, purpose, look, site: none, page: null }) });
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
  const screens: Screen[] = here.owner ? [{ label: 'General', href: HERE, icon: 'host', under: 'settings', render: () => <InstallationScreen here={here} old={old} link={link} onRead={() => void read()} /> },
    ...(project ? [{ label: 'People', href: '#/people', icon: 'people' as const, under: 'settings' as const, deep: true as const, render: (_: Entry[], schema: RecordSchema, at: string) => <PeopleScreen link={link} at={at} several={schema.plural ?? `${schema.label}s`} /> },
      { label: 'Agents', href: '#/agents', icon: 'agent' as const, under: 'settings' as const, render: (entries: Entry[], schema: RecordSchema) => <Agents person={person} link={link} entries={entries} schema={schema} editAt={editAt} contained={here.contained === true} /> }] : [])] : [];
  if (here.site && project?.template && draftRoute(hash)) return <FullScreen person={person} link={link} template={project.template} editAt={editAt} />;
  if (here.site && project) return <Workbench person={person} link={link} onSignOut={onSignOut} onNamed={onNamed} project={project} screens={screens} />;
  // Without a site there are only settings, and nowhere to go back to.
  const own = hash === ACCOUNT, name = person.name || person.email;
  return <Shell site={{ name: 'No site yet', address: location.host }} person={{ role: person.email }}
    account={<><button type="button" className="wb-button" onClick={onSignOut}>Sign out</button><SourceCode /></>} status={<span role="status">No site yet</span>}
    sections={settingsList(name, screens.map(x => ({ label: x.label, href: x.href, icon: x.icon, current: !own })), own ? ACCOUNT : undefined)}>
    {own ? <AccountScreen person={person} link={link} onNamed={onNamed} /> : here.owner ? <InstallationScreen here={here} old={old} link={link} onRead={() => void read()} /> : <Empty whole spot="begin" title="Nothing here yet">The owner hasn’t brought in a site.</Empty>}
  </Shell>;
}

start({ ownership, inside: p => <Installed {...p} /> });
