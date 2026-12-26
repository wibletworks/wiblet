// Unmounted Test-only adapter. No transport, signing key, service registration or activation.
import { createHash, randomBytes, verify, type KeyObject } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Host, Inputs, Repository } from './acquisition.mts';
import type { Admission } from './management.mts';
import { ownerReview } from './off-transaction.mts';
import { persistOff, type Client } from './postgres-off.mts';

type Snapshot = { input: Inputs; repositories: ReadonlyMap<string, Repository> };
type Ticket = { request: string; nonce: string; issued: number };
type Pair = { installation: string; site: string; stage: 'test'; name: string; epoch: number;
  owner: string; publicKey: KeyObject; ready: true };
export type Boundary = {
  auth: Admission;
  // Independent current pairing and recovery authority. No fields supplied by an HTTP caller.
  paired(): Pair;
  connect(): Promise<Client>;
};
const hex = /^[a-f0-9]{64}$/;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Unavailable');
}
const unavailable = () => Error('Inactive intent unavailable.');
const role = 'current_user=session_user AND session_user=\'off_writer\'';
const fence = `SELECT plugin_off.test_fence($1,$2,$3,$4,$5) AS generation,
  floor(extract(epoch FROM clock_timestamp()))::bigint AS seconds WHERE ${role}`;
const reserve = `SELECT plugin_off.reserve_test($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS accepted WHERE ${role}`;

async function admitted<T>(boundary: Boundary, snapshot: Snapshot, request: string, run: (held: {
  owner: { id: string; publicKey: KeyObject; current: true };
  binding: (string | number | Buffer)[];
  installation: string;
  refresh(): Promise<void>;
}) => Promise<T>) {
  const { scope } = snapshot.input;
  check(scope.stage === 'test' && typeof request === 'string' && hex.test(request));
  const session = await boundary.auth.current();
  check(session && session.actor && session.id && scope.site === await boundary.auth.site());
  return boundary.auth.held(session).transact(async value => {
    const pending = () => value('SELECT installation.off_pending($1,$2,$3,$4)',
      [session.id,session.actor,scope.site,request]);
    const installation = await pending();
    check(installation && /^[0-9a-f-]{36}$/.test(installation));
    const pin = () => {
      const p = boundary.paired();
      check(p.ready === true && p.installation === installation && p.site === scope.site && p.stage === 'test' &&
        p.name === scope.database && p.epoch === scope.epoch && p.owner === session.actor &&
        p.publicKey.type === 'public' && p.publicKey.asymmetricKeyType === 'ed25519');
      return p.publicKey;
    };
    const publicKey = pin();
    const binding = [scope.site,scope.database,scope.epoch,session.actor,publicKey.export({type:'spki',format:'der'})];
    const refresh = async () => { check(await pending() === installation && publicKey.equals(pin())); };
    return run({ owner:{ id:session.actor, publicKey, current:true }, binding, installation, refresh });
  });
}

function job(ticket: Ticket, installation: string) {
  const { nonce, issued, request } = ticket;
  check(typeof nonce === 'string' && hex.test(nonce) && Number.isSafeInteger(issued));
  const id = createHash('sha256').update(JSON.stringify(['wiblet-test-intent/v1',installation,nonce,issued,request])).digest('hex');
  return { id, issued, expires:issued+300, request, state:'pending-owner' as const };
}

// A read and lock only. Return the private review after releasing both transactions.
export async function reviewIntent(host: Host, boundary: Boundary, snapshot: Snapshot, request: string) {
  try {
    return await admitted(boundary,snapshot,request,async held => {
      const db = await boundary.connect();
      try {
        await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        await db.query("SET LOCAL lock_timeout = '3s'");
        await db.query("SET LOCAL statement_timeout = '8s'");
        const [row] = (await db.query(fence,held.binding)).rows;
        check(row && Number(row.generation) === snapshot.input.scope.generation);
        const inventory = (await db.query('SELECT record FROM plugin_off.package ORDER BY id,version LIMIT 4097')).rows;
        check(inventory.length <= 4096 && inventory.every(r => (r.record as {state:string}).state === 'off'));
        const [stage] = (await db.query('SELECT source_pins FROM plugin_off.stage WHERE singleton')).rows;
        const pins = stage?.source_pins as Record<string,string>;
        check(snapshot.input.captures.every(c => Object.hasOwn(pins,c.id) && pins[c.id] === c.sourcePin));
        const input = { ...snapshot.input, inventory:inventory.map(r=>r.record) as Inputs['inventory'] };
        const ticket = { request, nonce:randomBytes(32).toString('hex'), issued:Number(row.seconds) };
        const review = ownerReview(host,{ input, repositories:snapshot.repositories, owner:held.owner,
          job:job(ticket,held.installation), now:()=>ticket.issued });
        await held.refresh();
        return { ticket, ...review };
      } finally {
        try { await db.query('ROLLBACK'); } finally { db.release(true); }
      }
    });
  } catch { throw unavailable(); }
}

export async function writeIntent(host: Host, boundary: Boundary, snapshot: Snapshot, ticket: Ticket, signature: string) {
  let uncertain = false;
  try {
    const proof = structuredClone(ticket);
    return await admitted(boundary,snapshot,proof.request,async held => {
      const current = job(proof,held.installation);
      const scope = structuredClone(snapshot.input.scope);
      // Rebuild the signed bytes from the original snapshot even for a spent receipt.
      // Fresh writes must also pass the database clock in reserve_test and persistOff.
      const review = ownerReview(host,{ ...snapshot, owner:held.owner, job:current, now:()=>current.issued });
      check(typeof signature === 'string' && /^[a-f0-9]{128}$/.test(signature) &&
        verify(null,review.message,held.owner.publicKey,Buffer.from(signature,'hex')));
      const result = await persistOff(host,{
        connect:()=>boundary.connect(),
        async reserve(db) {
          const [row] = (await db.query(reserve,[...held.binding,scope.generation,current.id,
            current.request,current.issued,current.expires])).rows;
          check(row?.accepted === true);
        },
        async confirm(db,spent) {
          await held.refresh();
          const [row] = (await db.query(fence,held.binding)).rows;
          check(row && Number(row.generation) >= scope.generation + 1);
          if (!spent) check(Number(row.seconds) >= current.issued && Number(row.seconds) < current.expires);
        },
        async owner(db,actual,id) {
          check(isDeepStrictEqual(scope,actual) && id === current.id);
          const [row] = (await db.query(fence,held.binding)).rows;
          check(row && Number(row.generation) >= scope.generation);
          await held.refresh();
          return held.owner.id;
        },
      }, { ...snapshot, job:current.id, request:current.request, signature });
      uncertain = true; // The outer session transaction has yet to acknowledge.
      return result;
    });
  } catch (error) {
    if (uncertain || (error instanceof Error && error.message === 'Inactive acquisition outcome unknown.'))
      throw Error('Inactive acquisition outcome unknown.');
    throw unavailable();
  }
}
