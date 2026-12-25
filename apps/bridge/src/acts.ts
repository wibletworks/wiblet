import type { PoolClient } from 'pg';
import type { Attempt, Fields, Shown, Taken } from '../../../internal/bridge/visit.ts';

/** What a form leads to. The words in `wrong` are for the visitor. */
export interface Act {
  /** Looks at what was sent, before anything of it is kept. */
  check(fields: Fields, form: string): { fine: true } | { fine: false; form: Shown[] };
  /** Keeps it, in the transaction that also holds the attempt. If this throws, nothing of either stays. `rush` is for one that came in a flood. */
  run(client: PoolClient, attempt: Attempt, taken: Taken & { rush: boolean }): Promise<void>;
}
export type Acts = { [name: string]: Act };

/** What an owner opened: where this form leads, and for how many seconds it goes on without the admin. */
export interface Open { to: string; low?: number }
