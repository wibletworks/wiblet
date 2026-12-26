import type { Pool } from 'pg';
import type { Value } from '../../../internal/persistence/gateway.ts';
import { PEOPLE_TURN, sessionHost } from './database.ts';
import type { Session } from './identity.ts';
import { fieldThread, threadInput, type Action, type Anchor, type ThreadLease } from './field-threads.ts';

// The application pool returns the first column as text. Group only the bounded log for this stream.
// Never join the lock and the visibility read into the same statement snapshot.
export function threadQuery(value: Value): ThreadLease['query'] {
  return async (sql, params) => {
    const args = params.map(String);
    if (sql.startsWith('INSERT')) {
      await value(sql, args);
      return { rows: [] };
    }
    const raw = await value('SELECT coalesce(json_agg(item), json_build_array()) FROM (' + sql + ') item', args);
    if (!raw) throw Error('No thread result');
    return { rows: JSON.parse(raw) };
  };
}

export type Held = Omit<ThreadLease, 'owner' | 'schema' | 'query'>;
export type ThreadPolicy = {
  // The application owns this registration. Resolve the route, field epoch and policy from
  // locked records, independently of the proposed anchor, and hold them until commit.
  hold(value: Value, actor: string, target: Anchor): Promise<Held | null>;
  // For people only: who wrote each event of a discussion that was just read. The MCP result stays without names.
  written?(value: Value, actor: string, held: Held, target: Anchor): Promise<Written[]>;
};
/** `by` and `to` are names, null for an account that is gone. `to` is there for an assignment only. */
export type Written = { by: string | null; agent: boolean; at: string; to: string | null };

export function sessionThreads(pool: Pool, session: Session, registration: ThreadPolicy) {
  const identity = { ...session };
  const host = sessionHost(pool, identity, PEOPLE_TURN);
  return async (action: Action, raw: unknown) => {
    const input = threadInput(action, raw);
    if (!input) return { status: 'invalid' } as const;
    return host.transact(async value => {
      await value("SELECT set_config('transaction_timeout', '5s', true)", []);
      const { context, draftId, fieldId, threadId, revision, epoch } = input;
      const target = { context, draftId, fieldId, threadId, revision, epoch };
      const held = await registration.hold(value, identity.actor, target);
      if (!held) return { status: 'denied' } as const;
      const result = await fieldThread({ ...held, owner: { kind: 'human', actor: identity.actor },
        schema: 'drafts', query: threadQuery(value) }, action, input);
      return result.status === 'ok' && registration.written
        ? { ...result, written: await registration.written(value, identity.actor, held, target) } : result;
    });
  };
}
