// Compile-only checks against server-owned contracts. No server import in the tarball.
import type { Ask } from '../../apps/server/src/mcp/site-tools.ts';
import type { State } from '../../apps/server/src/origin/state.ts';
import type { ownAccount } from '../../apps/server/src/account.ts';
import type { connected } from './connected.mjs';

type Resolve = Parameters<typeof connected>[1];
type Sessions = Awaited<ReturnType<ReturnType<typeof ownAccount>['sessions']>>;
type Read<T> = Promise<{ status: 200; said: T } | { status: 401 | 403 | 404 }>;
type Matches<T extends Resolve> = T;
export type AgentHost = Matches<() => Promise<{ kind: 'agent'; ask: Ask } | null>>;
export type PersonHost = Matches<() => Promise<{ kind: 'person'; get: <P extends '/api/account' | '/api/source'>(path: P) =>
  Read<P extends '/api/account' ? { sessions: Sessions } : State> } | null>>;
