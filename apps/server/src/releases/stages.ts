import type { Pool, PoolClient } from 'pg';
import { marked, readStage, writeStage } from '../../../../internal/publishing/access.ts';
import { Unreadable } from '../../../../internal/publishing/delivery.ts';

/** What a stage is set to. A change takes a new version of its rules, so it ends approvals that haven’t gone out. */
export interface Terms {
  /** Who may look: anyone at its address, or someone who was let in from Wiblet. */
  access: 'open' | 'private';
  /** Whether search engines may list its pages. */
  search: boolean;
  /** A stage that has to serve the same pages first, and to have been checked. Left out when there is none. */
  after?: StageId | null;
  /** False if a copy for it can’t be approved in one act with one for the stage before it. Left out when it can. */
  together?: false | null;
  /** Reports that must have passed before a copy goes out: the version that counts now, by check. Left out when there are none. */
  needs?: { [check: string]: string } | null;
  /** Other addresses that have to give the same release, as one of a cache in front of it. Asked only while it is open. Left out when there are none. */
  fronts?: string[] | null;
}
/** A test site from before there were stages has no terms. It goes on as it was. */
export const BEFORE: Terms = { access: 'open', search: false };

/** The stages there can be, in the order work moves through them. `letter` begins the names of their releases. */
export const STAGES = {
  dev: { label: 'Development', letter: 'd', terms: { access: 'private', search: false } },
  test: { label: 'Test site', letter: 't', terms: { access: 'private', search: false } },
  production: { label: 'Production', letter: 'p', terms: { access: 'open', search: true } },
} as const satisfies { [id: string]: { label: string; letter: string; terms: Terms } };
export type StageId = keyof typeof STAGES;
/** The stage that one approval can cover together with this one. */
export const WITH: { [stage: string]: StageId | undefined } = { production: 'test' };
export const isStage = (id: string): id is StageId => Object.hasOwn(STAGES, id);
export const letterOf = (id: string) => isStage(id) ? STAGES[id].letter : 't';

export const TERMS = `SELECT t.body FROM releases.terms t WHERE t.site = $1 AND t.destination = $2 ORDER BY t.version DESC LIMIT 1`;

/** One transaction of the operator’s own. */
export async function within<T>(admin: Pool, work: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await admin.connect();
  let broken = true; // Closing the connection rolls back whatever was open.
  try {
    await c.query('BEGIN');
    const done = await work(c);
    if ((await c.query('COMMIT')).command !== 'COMMIT') throw new Error('the transaction did not commit');
    broken = false;
    return done;
  } finally { c.release(broken); }
}
/** Takes the stage’s turn, so no switch, approval or ticket is under way there until this ends. */
export const hold = async (c: PoolClient, site: string, stage: string) => (await c.query('SELECT id FROM releases.destinations WHERE site = $1 AND id = $2 FOR UPDATE', [site, stage])).rowCount === 1;
export const termsOf = async (c: Pick<PoolClient, 'query'>, site: string, stage: string): Promise<Terms | undefined> => (await c.query(TERMS, [site, stage])).rows[0]?.body;

/** Changes some terms, or gives a stage its first. False if nothing changed. Everything else it was set to stays, and the folder is put right in any case. */
export async function setTerms(admin: Pool, site: string, stage: string, folder: string, wanted: Partial<Terms> | ((was: Terms) => Partial<Terms>)): Promise<boolean> {
  const next = await within(admin, async c => {
    if (!await hold(c, site, stage)) throw new Error(`there is no ${stage}`);
    const was = await termsOf(c, site, stage), change = typeof wanted === 'function' ? wanted(was ?? BEFORE) : wanted, now = Object.fromEntries(Object.entries({ ...was ?? BEFORE, ...change }).filter(([, v]) => v !== null)) as unknown as Terms;
    if (was && Object.entries(now).every(([k, v]) => JSON.stringify(was[k as keyof Terms]) === JSON.stringify(v)) && Object.keys(now).length === Object.keys(was).length) return null;
    // Closed before anyone is told so. If this stops half-way the folder is stricter than the record, never the other way.
    if (now.access === 'private') await writeStage(folder, { id: stage, ...now });
    await putTerms(c, site, stage, now);
    return now;
  });
  // From the record, in a turn of its own: someone may have closed the stage again meanwhile.
  await within(admin, async c => { await hold(c, site, stage); await mend(folder, stage, await termsOf(c, site, stage)); });
  return !!next;
}
/** Under a new version of the same rules. */
const putTerms = (c: PoolClient, site: string, stage: string, terms: Terms) => c.query(`WITH v AS (INSERT INTO releases.policies (site, destination, version, independent)
    SELECT site, destination, version + 1, independent FROM releases.policies WHERE site = $1 AND destination = $2 ORDER BY version DESC LIMIT 1 RETURNING *)
  INSERT INTO releases.terms (site, destination, version, body) SELECT site, destination, version, $3 FROM v`, [site, stage, terms]);

/** Another address for a stage. A copy made for the old one can’t go out. */
export async function setAddress(admin: Pool, site: string, stage: string, url: string): Promise<boolean> {
  return within(admin, async c => {
    await hold(c, site, stage);
    if (!(await c.query('UPDATE releases.destinations SET url = $3 WHERE site = $1 AND id = $2 AND url <> $3', [site, stage, url])).rowCount) return false;
    await putTerms(c, site, stage, await termsOf(c, site, stage) ?? BEFORE);
    return true;
  });
}

/** Ends every visit to a stage, and every copy of its that is shown, which an open one can have too. Called in its turn and before the change it belongs to is committed: a stop in between closes visits and changes no right. */
export async function endVisits(c: PoolClient, site: string, stage: string, folder: string): Promise<void> {
  const terms = await termsOf(c, site, stage);
  if (terms) await writeStage(folder, { id: stage, ...terms });
}

export type Right = 'prepare' | 'approve' | 'publish';
/** What one person may do on one stage, in place of what they could. */
export async function allow(admin: Pool, site: string, stage: string, folder: string, actor: string, rights: Right[]): Promise<void> {
  await within(admin, async c => {
    await hold(c, site, stage);
    const { rowCount } = await c.query('SELECT FROM releases.grants WHERE site = $1 AND destination = $2 AND actor = $3 AND action <> ALL ($4::text[])', [site, stage, actor, rights]);
    if (rowCount) await endVisits(c, site, stage, folder);
    await c.query('DELETE FROM releases.grants WHERE site = $1 AND destination = $2 AND actor = $3 AND action <> ALL ($4::text[])', [site, stage, actor, rights]);
    await c.query(`INSERT INTO releases.grants (site, destination, actor, action) SELECT $1, $2, $3, unnest($4::text[])
      ON CONFLICT (site, destination, actor, action) DO UPDATE SET expires_at = NULL WHERE releases.grants.expires_at IS NOT NULL`, [site, stage, actor, rights]);
  });
}

/** Puts a folder right that doesn’t say what the record does, as after a stop half-way or a lost file. The record is what counts. `terms` were read in the stage’s turn. */
export async function mend(folder: string, stage: string, terms: Terms | undefined): Promise<void> {
  if (!terms) return;
  const has = await readStage(folder).catch(error => { if (error instanceof Unreadable) return null; throw error; });
  if (!has || has.id !== stage || has.access !== terms.access || has.search !== terms.search || !await marked(folder)) await writeStage(folder, { id: stage, ...terms });
}
