import { createRoot } from 'react-dom/client';
// All that the admin loads, so that a name that means something else there shows here too.
import '../connected/agents.css';
import '../connected/pages.css';
import '../connected/full-screen.css';
import '../src/ui/admin.css';
import '../connected/connected.css';
import '../connected/site.css';
import '../connected/entries.css';
import '../connected/structure.css';
import '../connected/first-launch.css';
import { Shell } from '../src/index.ts';
import { FirstLaunch } from '../connected/first-launch/first-launch.tsx';
import { SourceScreen } from '../connected/first-launch/source-screen.tsx';
import { Welcome } from '../connected/first-launch/welcome.tsx';
import { MadeUp, MadeUpLine, MOMENTS } from './first-launch-link.ts';

/** For the pictures and the check: the first launch at one moment, as `?at=key` names it. */
const at = new URLSearchParams(location.search).get('at') ?? 'choose', jo = { id: 'jo', name: 'Jo Example', email: 'jo@example.test' }, root = createRoot(document.getElementById('root')!);
const done = (what: string) => { document.title = what; };
if (at === 'welcome') root.render(<Welcome command="docker compose exec wiblet wiblet claim" installation="7d41c0aa" onIn={() => done('in')} onClosed={done} send={async given => given.code === 'K7QM-2WXR-9PLD' ? 'claimed' : 'code'} enter={async () => 'in'} who={async () => jo} />);
else { const link = new MadeUp(MOMENTS[at]!), line = new MadeUpLine(); Object.assign(window, { wbLink: link, wbLine: line }); root.render(at === 'source' ? <Shell site={{ name: 'Ninefold Yard', address: 'On this computer' }} person={{ name: jo.name, role: jo.email }} status={null} sections={[{ label: 'This site', items: [{ label: 'General', href: '#/installation', icon: 'host' }, { label: 'Source', href: '#/source', icon: 'code', current: true }] }]}><SourceScreen link={link} line={line} /></Shell>
  : <FirstLaunch link={link} person={jo} onOpen={() => done('open')} onSignOut={() => done('out')} />); }
