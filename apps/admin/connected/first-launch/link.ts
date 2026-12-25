import type { Connection } from '../connection.ts';
import type { SourceLink, State } from './contract.ts';

/** Where the site comes from, asked of this admin’s own server as whoever is signed in. */
export const sourceLink = (link: Pick<Connection, 'request'>): SourceLink => ({
  read: () => link.request('/api/source') as Promise<State>,
  ask: what => link.request('/api/source', what) as Promise<State>,
});
