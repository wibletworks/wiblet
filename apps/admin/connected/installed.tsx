// An installation. It has no site until one is imported.
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '../src/index.ts';
import { ownership, type Installation } from './connection.ts';
import { Door } from './door.tsx';
import { InstallationScreen } from './installation.tsx';
import { start, type Inside } from './workbench.tsx';

function Installed({ person, link, onSignOut }: Inside) {
  const [here, setHere] = useState<Installation>();
  const [old, setOld] = useState(false);
  const read = useCallback(async () => {
    try { const now = await link.installation(); setHere(now); setOld(false); } catch { setOld(true); }
  }, [link]);
  // An import happens in a terminal, so look again when they come back and every few seconds.
  useEffect(() => {
    void read();
    const look = () => { if (document.visibilityState === 'visible') void read(); };
    const every = setInterval(look, 4000);
    addEventListener('focus', look);
    return () => { clearInterval(every); removeEventListener('focus', look); };
  }, [read]);

  if (!here) return <Door title="Wiblet">{old ? <><p role="alert">The server didn’t say what is on this installation.</p>
    <button type="button" className="wb-button" data-main autoFocus onClick={() => void read()}>Try again</button></> : <p role="status">Reading what is here…</p>}</Door>;
  return <Shell site={{ name: 'Wiblet', address: 'No site yet' }} person={{ name: person.name || person.email, role: person.name ? person.email : '' }}
    account={<button type="button" className="wb-button" onClick={onSignOut}>Sign out</button>} status={<span role="status">No site yet</span>}
    sections={here.owner ? [{ label: 'Owner', items: [{ label: 'This installation', href: '#/installation', current: true }] }] : []}>
    {here.owner ? <InstallationScreen here={here} old={old} onRead={() => void read()} /> : <div className="wb-list"><h1>Nothing here yet</h1><p>The owner hasn’t imported a site.</p></div>}
  </Shell>;
}

start({ ownership, inside: p => <Installed {...p} /> });
