// An installation. It has no site until one is imported.
import { ownership } from './connection.ts';
import { Shell } from '../src/index.ts';
import { start } from './workbench.tsx';

start({ ownership, inside: ({ person, onSignOut }) => <Shell site={{ name: 'Wiblet', address: 'No site yet' }} person={{ name: person.name || person.email, role: person.name ? person.email : '' }}
  account={<button type="button" className="wb-button" onClick={onSignOut}>Sign out</button>} status={<span role="status">No site yet</span>} sections={[]}>
  <div className="wb-list"><h1>This installation</h1><p>It’s yours. No site has been imported yet.</p></div>
</Shell> });
