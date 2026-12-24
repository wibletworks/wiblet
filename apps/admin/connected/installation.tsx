import { useEffect } from 'react';
import type { Installation } from './connection.ts';

const count = (n: number, one: string) => n ? `${n} ${one}${n === 1 ? '' : 's'}` : 'None yet';

/** What this copy of Wiblet holds, for its owner. `old` is when the last read had no answer. */
export function InstallationScreen({ here, old, onRead }: { here: Installation; old: boolean; onRead(): void }) {
  const { site, exhibitions = 0, plugins = [] } = here;
  useEffect(onRead, []); // What is shown may be from when they signed in.
  return <div className="wb-list"><h1>This installation</h1>
    {old && <p role="alert">The server didn’t answer, so this may be out of date. <button type="button" className="wb-button" onClick={onRead}>Try again</button></p>}
    <dl className="wb-inventory">
      <dt>Site</dt><dd>{site ? <>{site.name} <span>{site.id}, imported as {site.digest.slice(0, 12)}</span></> : 'None yet'}</dd>
      <dt>Exhibitions</dt><dd>{count(exhibitions, 'exhibition')}</dd>
      <dt>Plugins</dt><dd>{plugins.length ? <ul>{plugins.map(p => <li key={p.id}>{p.name} {p.version}</li>)}</ul> : 'None installed'}</dd>
    </dl>
    {!site && <><h2>Bring in a site</h2><p>Sites are imported from a folder on the computer Wiblet runs on. There is an invented one to try. In a terminal in Wiblet’s folder, run:</p>
      <pre><code>{here.tool} import projects/gallery</code></pre><p>The site’s own code then runs in this admin, so only import a project you trust.</p></>}
  </div>;
}
