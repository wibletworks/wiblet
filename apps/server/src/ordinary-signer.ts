// The enrolled Test owner's approval of ordinary plugin decisions. A purpose of its own beside the Forms ones in test-owner-signer.ts,
// which enrols the key and hands over only its checks. No private key, route or signing callback: docs/plugins/ordinary-signer.md.
import type { KeyObject } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import type { PoolClient } from 'pg';
import { readDecision, signedDecision, type Decision, type Scope } from '../../../internal/plugin/ordinary.mts';
import type { Session } from './identity.ts';
import { oneProof } from './test-owner-signer.ts';

/** What the enrolment proved. It ends with the lease. */
export interface Enrolled {
  lease: string; installation: string; site: string; actor: string; epoch: string; spki: string; expires: number;
  key: KeyObject; session: Session; signal: AbortSignal;
  /** One transaction in which the owner's session, role, credentials and this lease are held, before and after `use`. */
  hold<T>(write: boolean, use: (db: PoolClient) => Promise<T>): Promise<T>;
  /** Ends the lease in this process. */
  lose(): void;
}
/** From the trusted supervisor, and never from a request. */
export interface OrdinaryPairing {
  scope: Scope;
  /** The public keys that the admin and the Bridge talk with. The owner's key is another one. */
  services: { admin: string; bridge: string };
  signal: AbortSignal; current(): Promise<boolean>;
}
export type OrdinarySigner = ReturnType<typeof ordinarySigner>;

function need(ok: unknown): asserts ok { if (!ok) throw new Error('Test owner approval unavailable'); }

/** The decision in these words, if this enrolment may approve it at all. */
export function ordinaryDecision(enrolled: Pick<Enrolled, 'installation' | 'site' | 'actor' | 'expires'>, scope: Scope, message: string): Decision {
  const d = readDecision(message), { installation, site, stage, database, epoch, owner } = d, now = Date.now();
  need(same({ installation, site, stage, database, epoch, owner }, scope) && stage === 'test' &&
    installation === enrolled.installation && site === enrolled.site && owner === enrolled.actor);
  // The words can't outlive the enrolment.
  need(d.issued * 1000 <= now + 5000 && d.expires * 1000 > now && d.expires * 1000 <= enrolled.expires);
  return d;
}

export function ordinarySigner(enrolled: Enrolled, pairing: OrdinaryPairing) {
  const scope = structuredClone(pairing.scope), { spki, key, hold } = enrolled, original = pairing.signal, signal = AbortSignal.any([enrolled.signal, original]);
  need(scope.stage === 'test' && scope.installation === enrolled.installation && scope.site === enrolled.site && scope.owner === enrolled.actor &&
    ![pairing.services.admin, pairing.services.bridge].some(service => !service || service === spki));
  async function paired() { signal.throwIfAborted(); need(pairing.signal === original && await pairing.current() === true); signal.throwIfAborted(); }
  /** The pairing before and after, and the owner in between. Losing either ends the enrolment. */
  async function held<T>(write: boolean, use: (db: PoolClient) => Promise<T>): Promise<T> {
    try { await paired(); const answer = await hold(write, use); await paired(); return answer; } catch (error) { enrolled.lose(); throw error; }
  }
  let turn: object | undefined;

  return {
    scope, spki, signal, expires: enrolled.expires, session: enrolled.session, epoch: enrolled.epoch,
    /** For one exact decision that the supervisor made. Show the owner all of `message`. A newer review ends this one. */
    async review(message: string) {
      const d = ordinaryDecision(enrolled, scope, message), mine = {}, deadline = Math.min(Date.now() + 60_000, d.expires * 1000);
      await held(false, async () => {});
      turn = mine;
      const consume = oneProof(key, Buffer.from(message), deadline);
      return { message: Buffer.from(message), /** Once. It answers with the signature that `send` takes. */ async approve(proof: Buffer): Promise<string> {
        need(turn === mine); turn = undefined;
        const signature = consume(proof);
        // A decision that was approved before, or too late, is refused. It says nothing about the enrolment, so that goes on.
        need(await held(true, async db => (await db.query(`INSERT INTO installation.ordinary_owner_decisions (once, lease, action, plugin, version, digest, revision, message, proof)
          SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9 WHERE clock_timestamp() < to_timestamp($10::double precision / 1000) ON CONFLICT DO NOTHING`,
        [d.once, enrolled.lease, d.action, d.id, d.version, d.digest, d.revision, message, signature, deadline])).rowCount === 1));
        return signature.toString('base64url');
      } };
    },
    /** Whether this enrolment approved exactly this, and nothing later for the same plugin. A signature alone is no approval.
     *  Once a plugin was stopped, what was approved before can't turn it on. */
    async approved(message: string, signature: string): Promise<boolean> {
      const { id } = signedDecision(message, signature, spki);
      return held(false, async db => (await db.query(`SELECT 1 FROM installation.ordinary_owner_decisions d WHERE d.lease = $1 AND d.message = $2 AND d.proof = $3
        AND NOT EXISTS (SELECT FROM installation.ordinary_owner_decisions l WHERE l.plugin = $4 AND l.number > d.number)
        AND (d.action <> 'turn-on' OR NOT EXISTS (SELECT FROM installation.plugin_allowances a WHERE a.plugin = $4 AND a.ended > d.approved))`,
      [enrolled.lease, message, Buffer.from(signature, 'base64url'), id])).rowCount === 1);
    },
  };
}
