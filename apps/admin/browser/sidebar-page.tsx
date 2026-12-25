import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/connected.css'; // All that the installation has, one after the other: a class of the sidebar’s that is also one of theirs shows here.
import '../connected/pages.css';
import '../connected/site.css';
import '../connected/entries.css';
import '../connected/structure.css';
import '../connected/first-launch.css';
import '../connected/agents.css';
import '../connected/secrets.css';
import '../connected/full-screen.css';
import { SourceCode } from '../connected/source.tsx';
import { PageHead, Shell, type NavItem } from '../src/index.ts';

/** For sidebar.check.ts only: the sidebar of a site with much in it, with invented words. The address says who is signed in. */
const id = new URLSearchParams(location.search).get('who') ?? 'jo';
const item = (label: string, icon: NavItem['icon'], more: Partial<NavItem> = {}): NavItem => ({ label, href: `#/${label.toLowerCase().replaceAll(' ', '-')}`, icon, current: location.hash === `#/${label.toLowerCase().replaceAll(' ', '-')}`, ...more });
function Page() {
  /** What this person may still see: the check takes it away while the sidebar is there. */
  const [may, setMay] = useState<'all' | 'names' | 'none'>('all'); Object.assign(window, { may: setMay });
  const [out, setOut] = useState(false), [hash, setHash] = useState(location.hash), set = hash === '#/settings';
  useEffect(() => { const on = () => setHash(location.hash); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  // Some screens draw all of it anew, as the one for changes does.
  return <Shell key={hash === '#/changes' ? 'anew' : ''} site={{ name: 'Ninefold Yard', address: 'On this computer' }} person={{ id, role: `${id}@example.test` }} status={<span role="status">{out ? 'Signed out' : ''}</span>}
    account={<><button type="button" className="wb-button" onClick={() => setOut(true)}>Sign out</button><SourceCode /></>}
    foot={set ? [] : [{ label: 'Settings', href: '#/settings', icon: 'settings' }, { label: 'Jo Example', name: 'Jo Example, your account', href: '#/settings', icon: 'person' }]}
    sections={set ? [{ items: [{ label: 'Back to the site', href: '#/', icon: 'previous' }] }] : [{ items: [item('Home', 'home'), item('Changes', 'review', { count: 12 })] },
      { label: 'Content', items: [item('Pages', 'pages'), item('Exhibitions', 'entries', { current: true }), item('Events', 'entries'), item('Venues and other places that people go to by bus', 'entries'), item('Media', 'picture', { count: 0 }), ...(may === 'none' ? [] : [item('Forms', 'extension', may === 'all' ? { count: 1204 } : {})]), item('Exhibition enquiry forms', 'extension', { count: 12 })] },
      { label: 'A heading that is so long that it takes a second line', items: [item('Menus', 'menu'), item('Releases', 'release')] }]}>
    <PageHead title="Exhibitions" actions={<button type="button" className="wb-button" data-main="">New exhibition</button>} />
    <div className="wb-body" style={{ padding: 24 }}><label>Search <input type="search" /></label></div>
  </Shell>;
}
createRoot(document.getElementById('root')!).render(<Page />);
