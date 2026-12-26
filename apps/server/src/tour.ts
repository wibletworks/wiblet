import type { Pool, PoolClient } from 'pg';
import { SignedOut } from './database.ts';
import type { Session } from './identity.ts';
import { transaction } from './installation.ts';

/** `going` is on screen now, `left` was put away before its end or never begun, `done` was finished. Null is someone who was never asked. `mark` is another one after every press. */
export interface TourState { state: 'going' | 'left' | 'done'; step: string | null; mark: string }
const STATES = ['going', 'left', 'done'], STEPS = ['home', 'content', 'media', 'changes', 'help'], MARK = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, marks = (v: unknown) => typeof v === 'string' && MARK.test(v);

/** How far someone is with the first look round. Everything here is about the person of the session: no request names one. */
export function ownTour(accounts: Pool) {
  // Its row is held for as long as this takes, so signing out waits.
  const asked = <T>({ id, actor }: Session, run: (client: PoolClient) => Promise<T>) => transaction(accounts, async client => {
    if ((await client.query('SELECT hold_session($1, $2) AS held', [id, actor])).rows[0].held !== true) throw new SignedOut();
    return run(client);
  });
  return {
    read: (session: Session): Promise<TourState | null> => asked(session, async client => (await client.query('SELECT installation.read_tour($1) AS said', [session.actor])).rows[0].said),
    /** Takes it only if `after` is the mark of what is stored now. Gives what is stored then: with the mark that was sent, it was taken. Sending the same again changes nothing. */
    async keep(session: Session, given: unknown): Promise<TourState | null | 'invalid'> {
      const { state, step = null, mark, after = null, ...more } = Object(given) as { [name: string]: unknown };
      if (Object.keys(more).length || !STATES.includes(state as string) || !(step === null ? state !== 'going' : STEPS.includes(step as string)) || !marks(mark) || !(after === null || marks(after))) return 'invalid';
      return asked(session, async client => (await client.query('SELECT installation.keep_tour($1, $2, $3, $4, $5) AS said', [session.actor, state, step, mark, after])).rows[0].said);
    },
  };
}
