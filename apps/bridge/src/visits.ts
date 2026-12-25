import { createHmac, hkdfSync, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { canonical } from '../../../internal/publishing/delivery.ts';
import { DIGEST, FORM, KEY, LONGEST, MOST_FIELDS, type Attempt, type Taken, type Told } from '../../../internal/bridge/visit.ts';
import { Refusal } from '../../../internal/bridge/link.ts';
import type { Acts, Open } from './acts.ts';

// Takes something from a visitor, once. Whatever happens in between, “received” is said only of what is in the database for good.

/** Where a test can stop everything, as if the computer had gone. */
export type Moment = 'before' | 'kept' | 'committed';
interface Needs {
  acts: Acts;
  /** Something of this Bridge’s own that isn’t in its database. */
  secret: string;
  inTurn: <T>(run: (client: PoolClient) => Promise<T>) => Promise<T>;
  /** What is open, from the policy that counts. No newer one can come before this transaction ends. */
  policyIn: (client: PoolClient) => Promise<{ open: { [form: string]: Open }; age: () => number; seconds: number } | null>;
  at?: ((moment: Moment) => Promise<void> | void) | undefined;
}
/** At most this many in a minute, from one address and for one form. The rest is taken too, but marked. */
const RUSH = { address: 5, form: 60 };

export function visits({ acts, secret, inTurn, policyIn, at = () => {} }: Needs) {
  const own = Buffer.from(hkdfSync('sha256', secret, '', 'wiblet attempts', 32)), mark = createHmac('sha256', own).update('which key').digest('hex').slice(0, 16);
  // With a key that isn't in the database, so nobody can guess short words from what stays there after the words are deleted.
  const sealOf = ({ form, digest, fields }: Attempt) => createHmac('sha256', own).update(canonical([form, digest, fields])).digest();
  const lately = new Map<string, number[]>();
  function rushed(from: string | null): boolean {
    if (from === null) return false;
    const now = performance.now(), was = (lately.get(from) ?? []).filter(t => now - t < 60_000);
    was.push(now); lately.delete(from); lately.set(from, was.slice(-RUSH.address - 1));
    if (lately.size > 10_000) lately.delete(lately.keys().next().value!);
    return was.length > RUSH.address;
  }

  async function take(given: unknown): Promise<Told> {
    const attempt = shaped(given);
    if (!attempt) return { is: 'closed' };
    const { form, key } = attempt, seal = sealOf(attempt);
    return inTurn<Told>(async client => {
      /** What this key stands for already. Whoever has it isn't told more than that it arrived. */
      const before = async (): Promise<Told | null> => {
        const { rows: [was] } = await client.query('SELECT receipt, at, seal, sealed_by FROM live.attempts WHERE form = $1 AND key = $2', [form, key]);
        return was ? { is: was.sealed_by === mark && seal.equals(was.seal) ? 'received' : 'other', receipt: was.receipt, form, at: was.at.toISOString() } : null;
      };
      // Before anything that may have ended since. What was confirmed stays confirmed.
      const had = await before();
      if (had) return had;
      const policy = await policyIn(client), rule = policy && Object.hasOwn(policy.open, form) ? policy.open[form]! : null;
      const over = () => !policy || !rule || policy.age() > Math.max(policy.seconds, rule.low ?? 0) * 1000;
      if (!rule || over() || !Object.hasOwn(acts, rule.to)) return { is: 'closed' };
      const act = acts[rule.to]!, looked = act.check(attempt.fields, form);
      if (!looked.fine) return { is: 'wrong', form: looked.form };

      await at('before');
      // Only now, so pressing the same button again while the form is closed counts for nothing.
      const rush = rushed(attempt.from) || Number((await client.query("SELECT count(*) FROM (SELECT FROM live.attempts WHERE form = $1 AND at > clock_timestamp() - interval '1 minute' LIMIT $2) x", [form, RUSH.form])).rows[0].count) >= RUSH.form;
      const receipt = randomUUID(), { rows: [mine] } = await client.query('INSERT INTO live.attempts (form, key, receipt, seal, sealed_by, act, rush) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (form, key) DO NOTHING RETURNING at', [form, key, receipt, seal, mark, rule.to, rush]);
      // The same key at the same moment. This waited for the other one, which is there now.
      if (!mine) return (await before()) ?? { is: 'away' };
      const taken: Taken = { receipt, form, at: mine.at.toISOString() };
      await act.run(client, attempt, { ...taken, rush });
      if (over()) throw new Refusal('closed', 'What was open ran out meanwhile.'); // Nothing of it stays.
      await at('kept');
      return { is: 'received', ...taken };
    }).then(async told => { if (told.is === 'received') await at('committed'); return told; });
  }

  /** What the page that says “received” may know. */
  async function received(given: unknown): Promise<Taken | null> {
    const { receipt } = Object(given) as { receipt?: unknown };
    if (typeof receipt !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(receipt)) return null;
    return inTurn(async client => { const { rows: [was] } = await client.query('SELECT form, at FROM live.attempts WHERE receipt = $1', [receipt]); return was ? { receipt, form: was.form, at: was.at.toISOString() } : null; });
  }
  return { take, received };
}

function shaped(given: unknown): Attempt | null {
  const { form, digest, key, from, fields } = Object(given) as Partial<Attempt>, named = Object.entries(Object(fields) as object);
  return typeof form === 'string' && FORM.test(form) && typeof digest === 'string' && DIGEST.test(digest) && typeof key === 'string' && KEY.test(key) && (from === null || typeof from === 'string' && from.length < 60)
    && named.length <= MOST_FIELDS && named.every(([name, v]) => name.length <= 60 && typeof v === 'string' && v.length <= LONGEST && !(name + v).includes('\0')) ? { form, digest, key, from, fields: Object.fromEntries(named) } : null;
}
