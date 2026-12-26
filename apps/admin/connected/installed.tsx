// An installation. Its site, with its own fields and page template, is whatever was imported into it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Empty, Shell, type RecordSchema } from '../src/index.ts';
import { TemplateScreen } from './template-screen.tsx';
import { AccountScreen } from './account.tsx';
import { Agents } from './agents.tsx';
import { ownership, type Entry, type Installation } from './connection.ts';
import { Door } from './door.tsx';
import { draftRoute } from './draft-address.ts';
import { FirstLaunch } from './first-launch/first-launch.tsx';
import { sourceLink } from './first-launch/link.ts';
import { SourceScreen } from './first-launch/source-screen.tsx';
import { FullScreen } from './full-screen.tsx';
import { InstallationScreen } from './installation.tsx';
import { PeopleScreen } from './people.tsx';
import { inFrame } from './site-code/in-frame.ts';
import { WalledCode } from './site-code/site-code.ts';
import { SourceCode } from './source.tsx';
import { KeysScreen } from './secrets.tsx';
import { HELP } from './tour/at.ts';
import { HelpScreen } from './tour/help.tsx';
import { useTour } from './tour/progress.ts';
import './secrets.css';
import { ACCOUNT, editAt, settingsList, start, Workbench, type Inside, type Project, type Screen } from './workbench.tsx';

const HERE = '#/installation', SOURCE = '#/source';

function Installed({ person, link, onSignOut, onNamed }: Inside) {
  const [here, setHere] = useState<Installation>();
  const [project, setProject] = useState<Project>();
  const [old, setOld] = useState(false);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => { const go = () => setHash(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  const loaded = useRef(''), tries = useRef(0), code = useRef<WalledCode>(null), here_ = useRef(true);
  useEffect(() => { here_.current = true; return () => { here_.current = false; code.current?.end(); }; }, []);
  const from = useMemo(() => sourceLink(link), [link]), tour = useTour(link);
  const read = useCallback(async () => {
    try {
      const now = await link.installation(), { site } = now;
      if (site && loaded.current !== site.digest) {
        // As text: it runs behind a wall of its own, and never here.
        const answer = await fetch(`/workbench/site/${site.digest}.js?${++tries.current}`);
        if (!answer.ok) throw new Error('its code can’t be read');
        const text = await answer.text();
        if (loaded.current === site.digest || !here_.current) return; // Another try was sooner, or they left.
        loaded.current = site.digest;
        code.current?.end();
        setProject({ name: site.name, address: 'On this computer', code: code.current = new WalledCode(text, inFrame, {}, site.draws) });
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
  const selected=!old&&here.owner&&here.site&&project&&here.template;
  const screens: Screen[] = here.owner ? [{ label: 'General', href: HERE, icon: 'host', under: 'settings', render: () => <InstallationScreen here={here} old={old} link={link} onRead={() => void read()} /> },
    ...(project ? [{ label: 'Source', href: SOURCE, icon: 'code' as const, under: 'settings' as const, render: () => <SourceScreen link={from} tool={here.tool} line={link} /> }] : []),
    ...(project ? [{ label: 'People', href: '#/people', icon: 'people' as const, under: 'settings' as const, deep: true as const, render: (_: Entry[], schema: RecordSchema, at: string) => <PeopleScreen link={link} at={at} several={schema.plural ?? `${schema.label}s`} /> },
      { label: 'Agents', href: '#/agents', icon: 'agent' as const, under: 'settings' as const, render: (entries: Entry[], schema: RecordSchema) => <Agents person={person} link={link} entries={entries} schema={schema} editAt={editAt} contained={here.contained === true} /> },
      ...(here.secrets ? [{ label: 'Keys', href: '#/keys', icon: 'key' as const, under: 'settings' as const, render: () => <KeysScreen link={link} tool={here.tool} /> }] : [])] : [])] : [];
  if(selected&&here.site){
    const site=here.site.id;
    screens.push({label:selected.name+' (Test)',icon:'entries',under:'content',
      href:'#/plugins/'+selected.id+'.all?stage=test',
      render:()=> <TemplateScreen key={selected.pin} menu={selected} site={site} person={person.id}/>});
  }
  if (here.site && project?.code && draftRoute(hash)) return <FullScreen person={person} link={link} code={project.code} editAt={editAt} />;
  if (here.site && project) return <Workbench person={person} link={link} onSignOut={onSignOut} onNamed={onNamed} project={project} screens={screens} tour={tour} />;
  // An owner without a site chooses one first. Their settings are at their own addresses until then.
  if (here.owner && !here.site && hash !== HERE && hash !== ACCOUNT && hash !== HELP) return <FirstLaunch link={from} person={person} onOpen={() => void read()} onSignOut={onSignOut} />;
  // Without a site there are only settings, and nowhere to go back to.
  const own = hash === ACCOUNT, help = hash === HELP, name = person.name || person.email;
  return <Shell site={{ name: 'No site yet', address: location.host }} person={{ id: person.id, role: person.email }}
    account={<><button type="button" className="wb-button" onClick={onSignOut}>Sign out</button><SourceCode /></>} status={<span role="status">No site yet</span>}
    sections={settingsList(name, screens.map(x => ({ label: x.label, href: x.href, icon: x.icon, current: !own && !help })), own ? ACCOUNT : undefined)} foot={[{ label: 'Help', href: HELP, icon: 'help', current: help }]}>
    {own ? <AccountScreen person={person} link={link} onNamed={onNamed} /> : help ? <HelpScreen tour={tour} steps={[]} why="It begins once a site is in." /> : here.owner ? <InstallationScreen here={here} old={old} link={link} onRead={() => void read()} /> : <Empty whole spot="begin" title="Nothing here yet">The owner hasn’t brought in a site.</Empty>}
  </Shell>;
}

start({ ownership, inside: p => <Installed {...p} /> });
