// The owner's side for ordinary plugins on a paired Test stage: look, review, and send a decision that the owner signed.
// Trusted caller only. No route, no signing key and no way to turn a plugin on.
import { isDeepStrictEqual as same } from 'node:util';
import type { Pool } from 'pg';
import { peerFile } from '../../bridge/src/folder.ts';
import type { Listed } from '../../bridge/src/ordinary/host.ts';
import { asking, newOnce, Refusal } from '../../../internal/bridge/link.ts';
import { CALL, decisionBytes, inspectOrdinary, LIFETIME, readDecision, signedDecision, written, type Files, type Pin, type Receipt, type Scope } from '../../../internal/plugin/ordinary.mts';
import type { Session } from './identity.ts';
import { ownerAdmission } from './test-off-supervisor.ts';

export interface Owner {
  /** The approval as it was authenticated: session, owner's tenure and credential epoch. */
  session: Session; drafts: Pool; epoch: string;
  scope: Scope; /** From the enrolled signer, never from a request. */ ownerSpki: string;
  /** The admin's folder for this stage, and where its Bridge listens. */
  folder: string; socket: string;
  /** Aborted when the pairing, the signer or the session is lost. */
  signal: AbortSignal;
}
/** What the owner is shown, and the exact words to sign. Keep it whole until there is an answer: only it can be sent again. */
export interface Review { message: string; was: Listed | null; brings: ReturnType<typeof inspectOrdinary>['brings'] | null; files: ReturnType<typeof written> | null }
export type Wanted = { action: 'install' | 'update'; files: Files } | { action: 'withdraw' | 'remove'; id: string };
/** `unsure`: it may or may not have happened. Send the same review again. */
export type Sent = { is: 'done'; receipt: Receipt } | { is: 'unsure' };

const refuse = (says: string) => new Refusal('plugin-owner', says);

export function ordinaryPackages(owner: Owner) {
  const { folder, socket, signal, ownerSpki } = owner, scope = structuredClone(owner.scope);
  const { held, session } = ownerAdmission(owner, scope.site);
  if (scope.stage !== 'test' || session.actor !== scope.owner) throw refuse('Only this stage’s owner can change its plugins.');
  const paired = () => {
    const peer = peerFile.read(folder);
    if (signal.aborted || peer?.stage !== 'test' || !peer.bridge || peer.name !== scope.database || peer.epoch !== scope.epoch) throw refuse('The pairing with Test changed.');
    return peer;
  };
  /** One question while the owner's session is held, so that signing out or losing the role waits for it and is then noticed. */
  const ask = <T>(given: object, asked = () => {}) => held.transact(async () => {
    const peer = paired();
    asked();
    const got = await asking(socket, { stage: 'test', epoch: peer.epoch, key: peer.key, bridge: peer.bridge! })<T>(CALL, given, 15_000);
    // Not a refusal: by now it may have happened.
    if (signal.aborted || !same(peerFile.read(folder), peer)) throw new Error('the pairing with Test changed meanwhile');
    return got;
  });
  const list = () => ask<Listed[]>({ do: 'list' });

  return {
    list,
    async review(wanted: Wanted): Promise<Review> {
      const { action } = wanted;
      let pin: Pin, brings: Review['brings'] = null, files: Review['files'] = null, was: Listed | undefined;
      if ('files' in wanted) {
        const copy = new Map([...wanted.files].map(([path, bytes]) => [path, Buffer.from(bytes)]));
        ({ pin, brings } = inspectOrdinary(copy)); files = written(copy);
        was = (await list()).find(p => p.id === pin.id);
      } else {
        was = (await list()).find(p => p.id === wanted.id);
        if (!was) throw refuse('This plugin isn’t installed.');
        pin = { publisher: was.publisher, id: was.id, version: was.version, digest: was.digest };
      }
      const issued = Math.floor(Date.now() / 1000);
      const message = decisionBytes({ ...scope, ...pin, action, revision: was?.revision ?? 0, once: newOnce(), issued, expires: issued + LIFETIME }).toString();
      return { message, was: was ?? null, brings, files };
    },
    async send({ message, files }: Review, signature: string): Promise<Sent> {
      const { publisher, id, version, digest, action, once, revision, ...rest } = signedDecision(message, signature, ownerSpki);
      const { issued: _, expires: __, ...where } = rest;
      if (!same(where, scope)) throw refuse('That decision was for another stage or owner.');
      for (let again = false; ; again = true) {
        let receipt: Receipt, asked = false;
        try { receipt = await ask<Receipt>({ do: 'change', message, signature, files }, () => { asked = true; }); } catch (error) {
          if (!asked && !again) throw error; // Nothing was ever sent.
          const no = error instanceof Refusal ? error.refused : '';
          // The Bridge looks for an earlier answer to this same decision before it refuses for any other reason than these.
          if (asked && no && no !== 'failed' && (!again || !['plugin-binding', 'plugin-owner', 'pairing', 'moment', 'unknown'].includes(no))) throw error;
          if (again) return { is: 'unsure' };
          continue; // The same decision can't happen twice, so this only asks for its answer.
        }
        if (!same([receipt.publisher, receipt.id, receipt.version, receipt.digest, receipt.action, receipt.once, receipt.revision], [publisher, id, version, digest, action, once, revision + 1])) return { is: 'unsure' };
        return { is: 'done', receipt };
      }
    },
  };
}
