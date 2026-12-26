// Internal to the locked stage repository. Persist order and signed envelope
// metadata only. Reconstruct exclusively from the verified acquisition snapshot.
import { isDeepStrictEqual as same } from 'node:util';
import { isFrom, MOST } from '../../internal/bridge/link.ts';
import type { Client } from './postgres-off.mts';
import type { Review } from './paired-off.mts';
import type { Projection } from './stage-receipt.mts';

type Signed = { text: string; signature: string };
type Exchange = { ask: Signed; answer: Signed };
export type Action =
  | { mode: 'reserve'; ask: Signed }
  | { mode: 'confirm'; ask: Signed; answer: Signed }
  | { mode: 'read'; compare: (evidence: Projection & Exchange) => Promise<boolean> };

function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw Error('Exchange unavailable');
}

function verified(key: string, word: 'ask' | 'answer', envelope: Signed) {
  const { text, signature } = envelope;
  requireMatch(typeof text === 'string' && Buffer.byteLength(text) <= MOST && typeof signature === 'string' &&
    signature.length === 86 && Buffer.from(signature, 'base64url').toString('base64url') === signature &&
    isFrom(key, word, text, signature));
  const data = JSON.parse(text);
  requireMatch(typeof data.moment === 'string' && data.moment.length > 0 && data.moment.length <= 512);
  return data;
}

export async function exchangeLocked(db: Client, fence: unknown[], r: Review, evidence: Projection,
  files: ReadonlyMap<string, Buffer>, action: Action) {
  const { id, publisher, version, digest } = r.pin;
  const pin = { id, publisher, version, digest };
  const paths = [...files.keys()].sort();
  const request = (once: string, moment: string, positions: number[]) => {
    requireMatch(typeof once === 'string' && /^[A-Za-z0-9_-]{24}$/.test(once) &&
      positions.length === paths.length && new Set(positions).size === paths.length);
    const pairs = positions.map(i => {
      const path = paths[i];
      requireMatch(Number.isInteger(i) && path);
      return [path, files.get(path)!.toString('base64')];
    });
    return JSON.stringify({ format: 1, stage: 'test', epoch: r.epoch, moment, once, call: 'plugins.installOff',
      given: { stage: 'test', action: 'install-off', owner: r.owner, pin, files: pairs } });
  };
  const reply = (once: string, moment: string) =>
    JSON.stringify({ format: 1, once, moment, value: { ...pin, state: 'off' } });
  let sent;
  if (action.mode !== 'read') {
    const body = verified(r.admin, 'ask', action.ask);
    const { once, moment: asked } = body;
    requireMatch(Array.isArray(body.given.files) && body.given.files.length === paths.length);
    const positions = body.given.files.map(([name]: [string]) => paths.indexOf(name));
    requireMatch(action.ask.text === request(once, asked, positions));
    const answer = action.mode === 'confirm' ? action.answer : undefined;
    const answered = answer ? verified(r.bridge, 'answer', answer).moment : null;
    if (answer) requireMatch(answer.text === reply(once, answered));
    sent = { once, asked, askSig: action.ask.signature, positions, answered, answerSig: answer?.signature ?? null };
  }
  const values = [...fence, evidence.job.job, evidence.receipt.proof, action.mode,
    sent?.once, sent?.asked, sent?.askSig, sent?.positions, sent?.answered, sent?.answerSig];
  const result = await db.query(`SELECT plugin_off.exchange_test(${values.map((_,i) => '$'+(i+1)).join(',')})
    AS exchange WHERE current_user=session_user AND session_user='off_writer'`, values);
  const row = result.rows[0]?.exchange as typeof sent;
  requireMatch(result.rowCount === 1 && row);
  if (action.mode !== 'read') return same(row, sent);
  requireMatch(typeof row.answerSig === 'string');
  const ask = { text: request(row.once, row.asked, row.positions), signature: row.askSig };
  const answer = { text: reply(row.once, row.answered), signature: row.answerSig };
  verified(r.admin, 'ask', ask);
  verified(r.bridge, 'answer', answer);
  return await action.compare({ ...evidence, ask, answer }) === true;
}
