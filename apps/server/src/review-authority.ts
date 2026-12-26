import { isDeepStrictEqual } from 'node:util';
import type { Pool } from 'pg';
import type { Host, Value } from '../../../internal/persistence/gateway.ts';
import type { Command } from '../../../internal/operations/attention.ts';
import type { Desk } from './attention-host/route.ts';
import { alias, commandOf, decode, inbox, operator, ticketOf, type Access, type Action, type Authorize, type Target } from './attention/queue.ts';
import { draftsHost, PEOPLE_TURN } from './database.ts';
import type { Session } from './identity.ts';

// Who may review uncertain Test jobs. The grants are in the management database (review-authority.sql) and the reviews in the paired Test
// database (attention-host/authority.sql). Two databases can't commit as one: attention-host/authority.md says what holds instead. Unmounted.

export type ReviewScope = Omit<Target, 'stage' | 'resource'>;
/** A person by their session, or an agent by the SHA-256 of its current key. */
export type Caller = { session: Session } | { agent: string; proof: string };
export interface ReviewGrantRequest {
  /** A person with access to the site, or an agent that this owner let in. */
  actor: string; rights: Action[];
  /** Null for every review, also later ones. */
  resources: string[] | null;
  hours: number;
}
export interface ReviewGrant extends Omit<ReviewGrantRequest, 'hours'> { id: string; agent: boolean; sponsor: string; expires: string; /** False once anything it depends on is gone. */ works: boolean }
export interface ReviewRecords {
  /** Who overdue reviews go to. Null when nobody has that now. */
  duty: string | null;
  grants: ReviewGrant[];
  /** Changes that the Test database hasn't confirmed. They stand, but nobody can review until they are, and one decision from before may still arrive. */
  pending: { id: string; what: 'paired' | 'granted' | 'ended' | 'duty' | 'person' | 'session' | 'agent' | 'owner'; at: string }[];
  /** The newest 50. `saved` is null while nobody knows, and says nothing about the job. */
  requests: { actor: string; sponsor: string; action: Exclude<Action, 'status'>; resource: string; at: string; saved: boolean | null }[];
}
/** `confirmed` once the Test database has it, and nothing decided before it can still be saved there. Otherwise the change stands, but one
 * decision that was already under way might still arrive. `confirm` tries again. */
export interface Changed { confirmed: boolean }
type Mark = { queue: string; name: string; bridge: string; epoch: string; digest: string; last: { ticket: string; command: string } | null };
type Held = Pick<Access, 'actor' | 'sponsor' | 'rights'> & { grant: string; expires: number; resources: string[]; mark: Mark };

function need(ok: unknown): asserts ok { if (!ok) throw new Error('Unavailable'); }

export function reviewAuthority({ management, desk, authority, scope: given }: {
  /** The server's own `wiblet_drafts` connection. */
  management: Pool;
  /** The Test database, as `attention_desk` and as `attention_authority`. */
  desk: Host; authority: Host;
  scope: ReviewScope;
}) {
  const { installation, workspace, site, destination } = given;
  const scope: ReviewScope = Object.freeze({ installation, workspace, site, destination }), place = JSON.stringify(scope);
  const target = (resource: string): Target => ({ ...scope, stage: 'test', resource });
  const people: Host = draftsHost(management, async value => { await value(PEOPLE_TURN, []); });
  const proof = (who: Caller) => JSON.stringify('session' in who ? { actor: who.session.actor, session: who.session.id } : { agent: who.agent, proof: who.proof });
  const read = async <T>(value: Value, sql: string, values: string[]): Promise<T | null> => JSON.parse(await value(sql, values) ?? 'null');

  /** Brings the Test database up to what management has. Only `first` may start one that has never heard of either. */
  async function follow(value: Value, mark: Mark, first = false): Promise<boolean> {
    try {
      const seen = await authority.transact(v => read<Omit<Mark, 'last'>>(v, 'SELECT attention.read_authority()::text', []));
      if (seen ? await value('SELECT installation.review_known($1,$2)', [place, JSON.stringify(seen)]) !== 't' : !first) return false;
      // Which changes are pending is asked before the wait, because it says nothing about one that comes during it.
      const pending = await value('SELECT installation.pending_review_fences($1)::text', [place]);
      return !!pending && await authority.transact(v => v('SELECT attention.raise_authority($1)', [JSON.stringify(mark)])) === 't'
        && await value('SELECT installation.confirm_review_fences($1,$2)', [place, pending]) === 't';
    } catch { return false; }
  }
  // After the change is committed, never before: a change that failed must not be what the Test database waits for.
  const confirm = async (first = false): Promise<Changed> => {
    try {
      return { confirmed: await people.transact(async value => {
        const mark = await read<Mark>(value, 'SELECT installation.current_review_mark($1)::text', [place]);
        return !!mark && await follow(value, mark, first);
      }) };
    } catch { return { confirmed: false }; }
  };
  const settle = async (value: Value, mark: Mark, asked: { request: string; ticket: string; command: string }) => {
    const saved = await authority.transact(v => v('SELECT attention.settle_request($1,$2,$3)', [JSON.stringify(mark), asked.ticket, asked.command]));
    return (saved === 't' || saved === 'f') && await value('SELECT installation.settle_review_request($1,$2,$3)', [place, asked.request, saved]) === 't';
  };

  /** Keeps this caller's rights in place in the management database while `use` works in the other one. */
  async function holding<T>(who: Caller, use: (held: Held, authorize: (resource: string) => Authorize, value: Value) => Promise<T>): Promise<T | null> {
    const caller = proof(who);
    return people.transact(async value => {
      const now = () => read<Held>(value, 'SELECT installation.hold_review($1,$2)::text', [place, caller]);
      const held = await now();
      if (!held || !await follow(value, held.mark)) return null;
      return use(held, resource => async test => {
        // Asked first and last in the Test transaction. If this connection was lost, so were its locks, and the second time refuses.
        if (await test('SELECT attention.hold_authority($1)', [JSON.stringify(held.mark)]) !== 't' || !isDeepStrictEqual(held, await now()) || !held.resources.includes(resource)) return null;
        const { actor, sponsor, rights, expires } = held;
        return { target: target(resource), actor, sponsor, rights, expires, epoch: held.mark.epoch };
      }, value);
    });
  }

  return {
    /** What one person or agent can see and do now, as `reviewRoute` expects it. Every refusal is null. */
    desk(who: Caller): Desk {
      return {
        async list() {
          try {
            return await holding(who, async (held, authorize) => {
              const byTicket = new Map(held.resources.map(resource => [ticketOf(target(resource)), resource]));
              let page: string[] | undefined;
              return inbox(desk, async test => {
                // The open ones, the most urgent first. A page is at most 32.
                page ??= (JSON.parse(await test(`SELECT coalesce(json_agg(o.ticket),'[]')::text FROM (SELECT l.ticket FROM
                  (SELECT DISTINCT ON (r.ticket) r.ticket,r.record::jsonb AS record FROM attention.attention_review r
                    WHERE r.ticket=ANY(ARRAY(SELECT jsonb_array_elements_text($1::jsonb))) ORDER BY r.ticket,r.version DESC) l
                  WHERE l.record->>'phase' NOT IN ('handled','confirmed') ORDER BY (l.record->>'due')::bigint,l.ticket LIMIT 32) o`,
                [JSON.stringify([...byTicket.keys()])]) ?? '[]') as string[]).map(ticket => byTicket.get(ticket)!);
                const seen = await Promise.all(page.length ? [authorize(page[0]!)(test)] : []);
                need(seen.every(Boolean) && (page.length || await test('SELECT attention.hold_authority($1)', [JSON.stringify(held.mark)]) === 't'));
                return page.map(resource => ({ ...seen[0]!, target: target(resource) }));
              })();
            });
          } catch { return null; }
        },
        review(resource) {
          if (!alias(resource)) return null;
          return async (action, input) => {
            try {
              const command: Command | null | undefined = decode(action, input);
              if (command === undefined || command && command.resource !== resource) return null;
              const asked = command && { request: command.request, ticket: ticketOf(target(resource)), command: commandOf(command.request) };
              const ask = async (value: Value) => !asked || await value('SELECT installation.ask_review($1,$2,$3)',
                [place, proof(who), JSON.stringify({ ...asked, action, resource, base: String(command!.version) })]) === 't';
              // On record before the Test database hears of it, so no decision there is without one.
              if (!await people.transact(ask)) return null;
              return await holding(who, async (held, authorize, value) => {
                // Asked again in this turn: since the first time, an owner may have looked it up and had it recorded as not saved.
                if (!await ask(value)) return null;
                const view = await operator(desk, authorize(resource))(action, input);
                // No answer can mean that it was refused, or that it was saved and the answer was lost. The Test database knows which.
                if (asked) try { await settle(value, held.mark, asked); } catch { /* Stays open. `settle` below asks again. */ }
                return view;
              });
            } catch { return null; }
          };
        },
      };
    },
    /** The name that this receipt's review goes by. For the host that imports evidence, never for a visitor or a tool. */
    async resourceOf(receipt: string): Promise<string> {
      const resource = await people.transact(value => value('SELECT installation.review_case($1,$2)', [place, receipt]));
      need(resource);
      return resource;
    },

    // For owners, in a session that passed the authenticator.
    /** Starts reviews for the Test stage with this name and epoch, or starts them again after that stage was replaced. Ends every grant. */
    async pair(owner: Session, stage: { name: string; epoch: string }): Promise<Changed> {
      need(await people.transact(value => value('SELECT installation.pair_reviews($1,$2,$3,$4,$5)', [place, owner.actor, owner.id, stage.name, stage.epoch])) === 't');
      return confirm(true);
    },
    async grant(owner: Session, asked: ReviewGrantRequest): Promise<Changed & { id: string }> {
      const id = await people.transact(value => value('SELECT installation.grant_review($1,$2,$3,$4)', [place, owner.actor, owner.id, JSON.stringify(asked)]));
      need(id);
      return { id, ...await confirm() };
    },
    async end(owner: Session, id: string): Promise<Changed> {
      need(await people.transact(value => value('SELECT installation.end_review_grant($1,$2,$3,$4)', [place, owner.actor, owner.id, id])) === 't');
      return confirm();
    },
    /** The one person overdue reviews go to. They need a grant to finish any review. */
    async nameDuty(owner: Session, actor: string): Promise<Changed> {
      need(await people.transact(value => value('SELECT installation.name_review_duty($1,$2,$3,$4)', [place, owner.actor, owner.id, actor])) === 't');
      return confirm();
    },
    async records(owner: Session): Promise<ReviewRecords> {
      const found = await people.transact(value => read<ReviewRecords>(value, 'SELECT installation.read_reviews($1,$2,$3)::text', [place, owner.actor, owner.id]));
      need(found);
      return found;
    },
    /** Looks up what came of each request that stopped half way. Gives how many are still unknown. */
    async settle(owner: Session): Promise<number> {
      return people.transact(async value => {
        const open = await read<{ request: string; ticket: string; command: string }[]>(value, 'SELECT installation.open_review_requests($1,$2,$3)::text', [place, owner.actor, owner.id]);
        need(open);
        let left = 0;
        for (const asked of open) {
          const mark = await read<Mark>(value, 'SELECT installation.current_review_mark($1)::text', [place]);
          if (!mark || !await follow(value, mark) || !await settle(value, mark, asked)) left++;
        }
        return left;
      });
    },
    /** Tells the Test database about every pending change, and waits for the decisions under way there. For the host at startup, and after anything
     * that took access away: that calls `installation.fence_reviews` with a new `change` in its own transaction, commits, and passes on what
     * this says of it. Asking again is always safe. Until it says true, one decision that was already under way might still be saved. */
    async confirm(change?: string): Promise<Changed> {
      const all = await confirm();
      if (change === undefined) return all;
      try { return { confirmed: await people.transact(value => value('SELECT installation.review_fence_done($1,$2)', [place, change])) === 't' }; }
      catch { return { confirmed: false }; }
    },
  };
}
