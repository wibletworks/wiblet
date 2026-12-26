// The owner's side for ordinary plugins on a paired Test stage: look, review, and send a decision that the owner signed.
// Trusted caller only. No route and no signing key.
import { isDeepStrictEqual as same } from 'node:util';
import type { Pool } from 'pg';
import type { Listed } from '../../bridge/src/ordinary/host.ts';
import { newOnce, Refusal } from '../../../internal/bridge/link.ts';
import { CARRIES, decisionBytes, inspectOrdinary, layoutOf, LIFETIME, signedDecision, written, type Files, type Pin, type Receipt, type Scope } from '../../../internal/plugin/ordinary.mts';
import type { Session } from './identity.ts';
import { expecting } from '../../../internal/plugin/ordinary-fence.mts';
import { ordinaryLink, type Paired } from './ordinary-link.ts';
import { ownerAdmission } from './test-off-supervisor.ts';

/** `signal` is also aborted when the signer or the session is lost. */
export interface Owner extends Paired {
  /** The approval as it was authenticated: session, owner's tenure and credential epoch. */
  session: Session; drafts: Pool; epoch: string;
  /** From the enrolled signer, never from a request. */ ownerSpki: string;
  /** When its enrolment ends. No decision is good for longer. */ until?: number;
  /** Whether this is still what the owner approved. Asked last, just before the decision first leaves for Test. */ still?(message: string, signature: string): Promise<boolean>;
}
/** What the owner is shown, and the exact words to sign. Keep it whole until there is an answer: only it can be sent again. */
export interface Review { message: string; was: Listed | null; brings: ReturnType<typeof inspectOrdinary>['brings'] | null; files: ReturnType<typeof written> | null;
  /** To turn on: the operations it will be allowed, and the ones that stay closed. */ allows?: string[]; closed?: string[] }
export type Wanted = { action: 'install' | 'update' | 'go-back'; files: Files } | { action: 'turn-off' | 'withdraw' | 'remove'; id: string }
  /** `files` is the admin's own copy of the package. It has to be the installed one, byte for byte. */
  | { action: 'turn-on'; files: Files; allows: string[] };
/** `unsure`: it may or may not have happened. Send the same review again. */
export type Sent = { is: 'done'; receipt: Receipt } | { is: 'unsure' };

const refuse = (says: string) => new Refusal('plugin-owner', says);

export function ordinaryPackages(owner: Owner) {
  const { ownerSpki } = owner, scope = structuredClone(owner.scope);
  const { held, session } = ownerAdmission(owner, scope.site);
  if (scope.stage !== 'test' || session.actor !== scope.owner) throw refuse('Only this stage’s owner can change its plugins.');
  const link = ordinaryLink(owner);
  /** While the owner's session is held, so that signing out or losing the role waits for it and is then noticed. */
  const seen = () => held.transact(() => link.seen());
  const list = async (): Promise<Listed[]> => (await link.inTurn(seen)).look.plugins;

  return {
    list,
    async review(wanted: Wanted): Promise<Review> {
      const { action } = wanted;
      let pin: Pin, brings: Review['brings'] = null, files: Review['files'] = null, was: Listed | undefined, on: { allows: string[]; layout: string } | undefined, closed: string[] = [];
      if ('files' in wanted) {
        const copy = new Map([...wanted.files].map(([path, bytes]) => [path, Buffer.from(bytes)]));
        ({ pin, brings } = inspectOrdinary(copy));
        was = (await list()).find(p => p.id === pin.id);
        if (wanted.action === 'turn-on') {
          const { digest: layout, open } = layoutOf(copy), allows = [...new Set(wanted.allows)].sort();
          if (was?.state !== 'off' || was.damaged || was.digest !== pin.digest || was.version !== pin.version) throw refuse('This isn’t the package that is installed and off.');
          if (!allows.length || !allows.every(operation => open.includes(operation))) throw refuse('Choose from the operations that can be turned on.');
          on = { allows, layout }; closed = brings.operations.map(({ name }) => name).filter(name => !allows.includes(name));
        } else files = written(copy);
      } else {
        was = (await list()).find(p => p.id === wanted.id);
        if (!was) throw refuse('This plugin isn’t installed.');
        pin = { publisher: was.publisher, id: was.id, version: was.version, digest: was.digest };
      }
      const issued = Math.floor(Date.now() / 1000), expires = Math.min(issued + LIFETIME, Math.floor((owner.until ?? Infinity) / 1000));
      const message = decisionBytes({ ...scope, ...pin, action, revision: was?.revision ?? 0, once: newOnce(), issued, expires, ...on }).toString();
      return { message, was: was ?? null, brings, files, ...on && { allows: on.allows, closed } };
    },
    send: ({ message, files }: Pick<Review, 'message' | 'files'>, signature: string): Promise<Sent> => link.inTurn(async () => {
      const { publisher, id, version, digest, action, once, revision, issued: _, expires: __, allows = [], layout: ___, ...where } = signedDecision(message, signature, ownerSpki);
      if (!same(where, scope)) throw refuse('That decision was for another stage or owner.');
      const { fence } = await seen();
      if ((CARRIES.includes(action) || action === 'turn-on') && fence.withdrawn.includes(`${id}@${version}`)) throw refuse('This version was withdrawn and can’t come back. Use a newer one.');
      for (let again = false; ; again = true) {
        let receipt: Receipt, asked = false;
        if (!again && owner.still && !await owner.still(message, signature)) throw refuse('That isn’t the last thing the owner approved for this plugin.');
        try { receipt = await held.transact(() => link.ask<Receipt>({ do: 'change', message, signature, files }, async () => { await link.remember(expecting(fence, message)); asked = true; })); } catch (error) {
          if (!asked && !again) throw error; // Nothing was ever sent.
          const no = error instanceof Refusal ? error.refused : '';
          // The Bridge looks for an earlier answer to this same decision before it refuses for any other reason than these.
          if (asked && no && no !== 'failed' && (!again || !['plugin-binding', 'plugin-owner', 'plugin-restored', 'pairing', 'moment', 'unknown'].includes(no))) {
            await link.remember(fence).catch(() => {}); // If this is lost, the plugin only stays closed until its next decision.
            throw error;
          }
          if (again) return { is: 'unsure' };
          continue; // The same decision can't happen twice, so this only asks for its answer.
        }
        if (!same([receipt.publisher, receipt.id, receipt.version, receipt.digest, receipt.action, receipt.once, receipt.revision, receipt.allows], [publisher, id, version, digest, action, once, revision + 1, allows])) return { is: 'unsure' };
        await seen().then(now => { if (now.fence.number === fence.number) return link.remember(fence); }).catch(() => {});
        return { is: 'done', receipt };
      }
    }),
  };
}
