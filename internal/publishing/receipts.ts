import { randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import { join } from 'node:path';
import { canonical, durable, sha256, Unreadable } from './delivery.ts';

// What was sent to one stage, as files, and what may be sent now. The program that takes submissions and management share this folder and
// nothing else. A receipt is written once. That management has it is said in a file beside it.

export type Fields = { [name: string]: string };
export interface Receipt {
  format: 1;
  id: string;
  stage: string;
  form: string;
  /** The sender’s own name for this attempt. The same one again gets this receipt. */
  key: string;
  at: string;
  fields: Fields;
  /** What is still to be done with it. Nothing here does any of it. */
  todo: string[];
  /** When the policy it was taken under had been renewed. */
  policy: string;
}
/** What may be sent. Only management writes it. */
export interface Policy {
  format: 1;
  stage: string;
  renewed: string;
  /** For so many seconds it is current. After that only a form with `offline` is taken, until that many seconds after it was renewed. */
  fresh: number;
  /** As many receipts may wait for management. */
  most: number;
  forms: { [form: string]: FormRule };
}
export interface FormRule { fields: string[]; offline?: number }
/** Where a test may stop it. */
export type Step = 'begun' | 'written' | 'linked' | 'flushed';
type At = (step: Step) => Promise<void> | void;

export const receiptsIn = (folder: string) => join(folder, 'receipts');
const policyIn = (folder: string) => join(folder, 'policy.json');
const NAME = /^[0-9a-f]{64}\.json$/, DAY = 86_400;
const attemptOf = (form: string, key: string) => sha256(canonical([form, key]));
const absent = (error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return null; throw error; };
const whole = (n: unknown, most: number) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= most;

export async function flush(folder: string): Promise<void> {
  const dir = await fs.open(folder, constants.O_RDONLY);
  try { await dir.sync(); } finally { await dir.close(); }
}

/** The receipt with this name and its text, or null. A file that isn’t what was written is `Unreadable`, never the same as none. */
export async function readReceipt(folder: string, stage: string, attempt: string): Promise<{ receipt: Receipt; text: string } | null> {
  const text = await fs.readFile(join(receiptsIn(folder), `${attempt}.json`), 'utf8').catch(absent).catch(error => { throw new Unreadable(`it can’t be read (${error.code})`); });
  if (text === null) return null;
  let receipt: Receipt | undefined;
  try {
    const { check, ...rest } = JSON.parse(text);
    if (check === sha256(canonical(rest)) && rest.format === 1) receipt = rest;
  } catch { /* Said below. */ }
  if (!receipt) throw new Unreadable('it is damaged');
  if (receipt.stage !== stage || attemptOf(receipt.form, receipt.key) !== attempt) throw new Unreadable('it belongs somewhere else');
  return { receipt, text };
}

/** The first receipt for this attempt, if there is one, `false` if that was for other words. It is on disk before this answers. */
export async function already(folder: string, stage: string, sent: Pick<Receipt, 'form' | 'key' | 'fields'>): Promise<Receipt | false | null> {
  const found = await readReceipt(folder, stage, attemptOf(sent.form, sent.key));
  if (!found) return null;
  await flush(receiptsIn(folder)); // Whoever made it may have been stopped before this, and then it isn’t safe yet.
  return canonical(found.receipt.fields) === canonical(sent.fields) && found.receipt;
}

/** Keeps a new one, or gives the one that came first. Once this answers it is on disk. If it throws, a repeat finds out. */
export async function keep(folder: string, receipt: Receipt, at: At): Promise<Receipt | false> {
  const dir = receiptsIn(folder), file = join(dir, `${attemptOf(receipt.form, receipt.key)}.json`), fresh = `${file}.${randomUUID()}.new`;
  const text = canonical({ ...receipt, check: sha256(canonical(receipt)) });
  let first = true;
  try {
    const handle = await fs.open(fresh, 'wx', 0o600);
    try { await handle.writeFile(text); await at('begun'); await handle.sync(); } finally { await handle.close(); }
    await at('written');
    await fs.link(fresh, file).catch(error => { if (error.code !== 'EEXIST') throw error; first = false; }); // Never over another, and never there without its contents.
  } finally { await fs.unlink(fresh).catch(() => {}); }
  if (!first) {
    const theirs = await already(folder, receipt.stage, receipt);
    if (theirs === null) throw new Unreadable('the first one has gone');
    return theirs;
  }
  await at('linked');
  await flush(dir);
  await at('flushed');
  return receipt;
}

/** The names of what management hasn’t marked as taken. With `all`, of everything. */
export async function waiting(folder: string, all = false): Promise<string[]> {
  const files = await fs.readdir(receiptsIn(folder)), taken = new Set(all ? [] : files.filter(f => f.endsWith('.taken')));
  return files.filter(f => NAME.test(f) && !taken.has(`${f}.taken`)).map(f => f.slice(0, -5)).sort();
}
export const markTaken = (folder: string, attempt: string) => durable(join(receiptsIn(folder), `${attempt}.json.taken`), new Date().toISOString());

export const renew = (folder: string, policy: Policy) => durable(policyIn(folder), canonical(policy));
/** The policy, or null if there is none that this stage can go by. */
export async function readPolicy(folder: string, stage: string): Promise<Policy | null> {
  try {
    const p: Policy = JSON.parse(await fs.readFile(policyIn(folder), 'utf8'));
    const sound = p.format === 1 && p.stage === stage && !Number.isNaN(Date.parse(p.renewed)) && whole(p.fresh, 300) && whole(p.most, 100_000)
      && Object.values(p.forms).every(f => Array.isArray(f.fields) && (f.offline === undefined || whole(f.offline, DAY)));
    return sound ? p : null;
  } catch { return null; }
}
