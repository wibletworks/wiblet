import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { Unreadable } from '../../../internal/publishing/delivery.ts';
import { markTaken, readReceipt, receiptsIn, renew, waiting, type FormRule } from '../../../internal/publishing/receipts.ts';
import { STAGES } from './releases/stages.ts';

/** Until there are real forms, these two are made up. Only the first is low-risk, for two minutes. */
export const FORMS: { [form: string]: FormRule } = {
  'synthetic-enquiry': { fields: ['name', 'message'], offline: 120 },
  'synthetic-default': { fields: ['name', 'message'] },
};
export interface Intake {
  /** Has a folder for each stage. `apps/intake` makes them when it starts, and without one nothing happens here. */
  folder: string;
  forms?: { [form: string]: FormRule };
  /** For how many seconds the policy is current, and how often in milliseconds it is renewed. */
  fresh?: number;
  every?: number;
  most?: number;
}
/** Where a test may stop it. */
type At = (step: 'listed' | 'read' | 'committed', attempt: string) => Promise<void> | void;

/**
 * Brings what waits in one stage’s folder into the database, and only then marks it as taken. Repeating it adds nothing. What is wrong with
 * one receipt is told and doesn’t hold up the others. It throws if the database can’t be reached.
 */
export async function fetchReceipts(pool: Pool, site: string, stage: string, folder: string, all = false, at: At = () => {}, stopped = () => false): Promise<{ added: number; wrong: string[] }> {
  // In this order, so one that comes in between is marked too.
  const wrong: string[] = [], every = all ? await waiting(folder, true) : undefined; await at('listed', '');
  const unmarked = new Set(await waiting(folder)); let added = 0;
  for (const attempt of every ?? unmarked) {
    if (stopped()) break;
    const tell = (what: string) => { wrong.push(`${attempt}.json: ${what}`); };
    let found: Awaited<ReturnType<typeof readReceipt>>;
    try { found = await readReceipt(folder, stage, attempt); } catch (error) { if (!(error instanceof Unreadable)) throw error; tell(error.message); continue; }
    if (!found) continue;
    const { receipt: r, text } = found;
    await at('read', attempt);
    const { rowCount } = await pool.query('INSERT INTO intake.receipts (site, stage, id, attempt, form, received_at, body) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING', [site, stage, r.id, attempt, r.form, r.at, text]);
    added += rowCount!;
    if (!rowCount && !(await pool.query('SELECT FROM intake.receipts WHERE site = $1 AND stage = $2 AND id = $3 AND body = $4', [site, stage, r.id, text])).rowCount) { tell('another with its number is in the database'); continue; }
    await at('committed', attempt);
    if (unmarked.has(attempt)) await markTaken(folder, attempt).catch(error => tell(`it is in the database, but can’t be marked (${error.code})`));
  }
  return { added, wrong };
}

/**
 * While the server runs: says which forms are open, and fetches what came. The two go on by themselves, so a long look at what is there
 * closes no form. With the database away, or unable to take receipts, the policy isn’t renewed and runs out.
 */
export function keepIntake(pool: Pool, site: () => Promise<string | undefined>, { folder: root, forms = FORMS, fresh = 30, every = 10_000, most = 1000 }: Intake, at?: At) {
  const looked = new Set<string>(), failing = new Set<string>(), said = new Map<string, string>();
  let stopped = false; const waits = new Set<() => void>();
  // Once, not at every round.
  const say = (about: string, words: string) => { if ((said.get(about) ?? '') !== words && words) console.error(`${about}: ${words}`); said.set(about, words); };
  const there = (stage: string) => existsSync(receiptsIn(join(root, stage))), why = (error: any) => String(error?.code ?? error?.name);

  async function open(stage: string): Promise<void> {
    if (!there(stage) || failing.has(stage) || !await site()) return;
    await pool.query('SELECT FROM intake.receipts LIMIT 1').catch(error => { looked.delete(stage); throw error; });
    await renew(join(root, stage), { format: 1, stage, renewed: new Date().toISOString(), fresh, most, forms }).then(() => say(`Forms for ${stage}`, ''), error => say(`Forms for ${stage}`, `can’t say which are open (${why(error)}), so they close`));
  }
  async function fetch(stage: string): Promise<void> {
    const about = `Submissions for ${stage}`;
    if (!there(stage)) return say(about, looked.has(stage) ? 'their folder has gone. What hadn’t been fetched is only there' : '');
    try {
      const here = await site();
      if (!here) return;
      // Everything, whatever the marks say, at the start and whenever the database was away: one put back from an earlier copy may lack what was taken before.
      const { wrong } = await fetchReceipts(pool, here, stage, join(root, stage), !looked.has(stage), at, () => stopped);
      failing.delete(stage); if (!stopped) looked.add(stage);
      say(about, wrong.join('\n  '));
    } catch (error) { failing.add(stage); looked.delete(stage); say(about, `can’t be fetched (${why(error)})`); }
  }
  const go = async (work: (stage: string) => Promise<void>) => {
    while (!stopped) {
      for (const stage of Object.keys(STAGES)) if (!stopped) await work(stage).catch(() => {}); // Fetching says what is wrong with the database.
      if (!stopped) await new Promise<void>(done => { const timer = setTimeout(end, every); waits.add(end); function end() { clearTimeout(timer); waits.delete(end); done(); } });
    }
  };
  const both = Promise.all([go(open), go(fetch)]);
  return { async stop() { stopped = true; for (const end of waits) end(); await both; } };
}
