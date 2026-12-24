import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import type { Report } from '../../../admin/src/release-contracts.ts';
import type { Value } from '../../../../internal/persistence/gateway.ts';
import { canonical, sha256, Unreadable, type Manifest } from '../../../../internal/publishing/delivery.ts';
import { draftsHost } from '../database.ts';
import type { Publishing } from './gateway.ts';
import { TERMS, type Terms } from './stages.ts';

// Reports on fixed copies by a program of the operator’s own, a runner. Its name is the one check it may answer for.

const json = async <T>(value: Value, statement: string, values: string[]) => { const said = await value(statement, values); return said === undefined ? undefined : JSON.parse(said) as T; };
/** What has been said about one copy by each check it needs. `policy` is the version of the terms that counts now. */
export async function reportsOn(value: Value, site: string, { id, digest }: { id: string; digest: string }, needs: Terms['needs'], policy: number): Promise<Report[]> {
  const out: Report[] = [];
  for (const [check, version] of Object.entries(needs ?? {})) {
    const said = (await json<(Report['said'][number] & { terms: number })[]>(value, `SELECT coalesce(json_agg(json_build_object('passed', e.passed, 'version', e.version, 'terms', e.terms, 'at', e.at, 'found', e.found) ORDER BY e.id DESC), '[]')
      FROM releases.evidence e JOIN releases.runners r ON r.id = e.runner WHERE e.candidate = $1 AND e.digest = $2 AND r.site = $3 AND r.name = $4 AND r.until > clock_timestamp()`, [id, digest, site, check]))!
      .map(({ terms, ...r }) => ({ ...r, counts: r.version === version && terms === policy }));
    const now = said.filter(r => r.counts), failed = now.find(r => !r.passed), passed = now.some(r => r.passed), state = failed ? passed ? 'unstable' : 'failed' : passed ? 'passed' : 'missing';
    const found = failed ? failed.found.slice(0, 3).map(f => `${f.path}: ${f.what}`).join('. ') + (failed.found.length > 3 ? `. And ${failed.found.length - 3} more` : '') : '';
    out.push({ check, version, state, said, message: {
      missing: `The report “${check}” is missing. ${said.length ? 'There is one, from an older version of the check or from before the rules changed, which doesn’t count.' : 'It hasn’t come yet.'} That doesn’t mean that something is wrong with the site.`,
      failed: `The check “${check}” failed. ${found}.`, unstable: `The check “${check}” failed on this copy and passed another time, so nobody can rely on it. ${found}.`, passed: `The check “${check}” passed.`,
    }[state] });
  }
  return out;
}

/** The token is in this answer and nowhere else. Null if there is a runner with that name already. */
export async function addRunner(db: Pick<Pool, 'query'>, site: string, name: string): Promise<string | null> {
  const token = `wiblet_runner_${randomBytes(32).toString('base64url')}`;
  return (await db.query("INSERT INTO releases.runners (site, name, hash) VALUES ($1, $2, $3) ON CONFLICT (site, name) WHERE until = 'infinity' DO NOTHING", [site, name, hashed(token)])).rowCount ? token : null;
}
/** Its token opens nothing any more, and nothing it said counts. Its reports stay on record. */
export const endRunner = async (db: Pick<Pool, 'query'>, site: string, name: string) => (await db.query("UPDATE releases.runners SET until = clock_timestamp() WHERE site = $1 AND name = $2 AND until = 'infinity'", [site, name])).rowCount === 1;
const hashed = (token: string) => createHash('sha256').update(token).digest('hex');

interface Runner { id: string; name: string }
interface Copy { id: string; digest: string; bundle: string; pages: { path: string }[]; failed: boolean; passed: boolean; stage: string; terms: number; version: string }
/** How many requests one runner may send in a minute, and how many reports one copy takes from it. */
const RATE = 1200, REPORTS = 20;
const sent = new Map<string, { minute: number; n: number }>();
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\p{C}\p{Zl}\p{Zp}]/u.test(v);
const shaped = (v: any, ...keys: string[]) => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).sort().join() === keys.sort().join();

/**
 * The three addresses of a runner. `read` gives the body, which is asked for only once the token is known. It hears of copies that its check has to pass
 * and that could still go out, and of nothing else: every other copy, and anything that isn’t one, gets the same `denied`.
 */
export async function askRunner(pool: Pool, site: string, all: Publishing[], header: string | undefined, name: string, read: () => Promise<unknown>): Promise<{ status: number; answer: object }> {
  const token = /^Bearer (wiblet_runner_[\w-]{43})$/i.exec(header ?? '')?.[1];
  const prove = async (value: Value) => token && await json<Runner>(value, "SELECT json_build_object('id', id::text, 'name', name) FROM releases.runners WHERE site = $1 AND hash = $2 AND until > clock_timestamp()", [site, hashed(token)]) || undefined;
  const refuse = (status: number, error: string) => ({ status, answer: { error } }), host = draftsHost(pool, async () => {});
  const known = await host.transact(prove);
  if (!known) return refuse(401, 'invalid-proof');
  const minute = Math.floor(Date.now() / 60_000), before = sent.get(known.id), n = before?.minute === minute ? before.n + 1 : 1;
  sent.set(known.id, { minute, n });
  if (n > RATE) return refuse(429, 'too-many');
  const input = await read() as any;

  return host.transact(async value => {
    await value("SELECT set_config('transaction_timeout', '7s', true)", []);
    const me = await prove(value); // It may have been removed while the body came.
    if (!me) return refuse(401, 'invalid-proof');
    /** Copies that could still go out on a stage that needs this check. One that can’t be read has none. */
    const open = async (id = ''): Promise<Copy[]> => {
      const found: Copy[] = [];
      for (const { destination: stage, delivery } of all) {
        const live = await delivery.live().catch(error => { if (error instanceof Unreadable) return null; throw error; }), needs = live && (await json<Terms>(value, TERMS, [site, stage]))?.needs, version = needs && Object.hasOwn(needs, me.name) && needs[me.name];
        // A folder that is behind the record was put back from an earlier day. Nothing goes out there until that is settled.
        if (!live || !version || await value('SELECT (max(generation) > $3::bigint)::text FROM releases.activations WHERE site = $1 AND destination = $2', [site, stage, String(live.generation)]) === 'true') continue;
        const terms = (await value('SELECT max(version) FROM releases.policies WHERE site = $1 AND destination = $2', [site, stage]))!;
        found.push(...(await json<Omit<Copy, 'stage' | 'terms' | 'version'>[]>(value, `SELECT coalesce(json_agg(json_build_object('id', id, 'digest', digest, 'bundle', bundle, 'pages', pages, 'failed', failed, 'passed', passed) ORDER BY n DESC), '[]') FROM (
            SELECT c.n, c.id, c.digest, c.bundle, c.fixed -> 'pages' AS pages, coalesce(e.failed, false) AS failed, coalesce(e.passed, false) AS passed FROM releases.candidates c,
              LATERAL (SELECT bool_or(passed) AS passed, bool_or(NOT passed) AS failed FROM releases.evidence WHERE candidate = c.id AND digest = c.digest AND runner = $4::bigint AND terms = $5::bigint AND version = $6) e
            WHERE c.site = $1 AND c.destination = $2 AND c.base_generation = $3::bigint AND c.fixed -> 'destination' ->> 'url' = (SELECT url FROM releases.destinations WHERE site = $1 AND id = $2) AND CASE WHEN $7 = '' THEN e.passed IS NOT TRUE ELSE c.id = $7 END
              AND NOT EXISTS (SELECT FROM releases.activations a WHERE a.candidate = c.id) ORDER BY c.n DESC LIMIT 50) x`, [site, stage, String(live.generation), me.id, terms, version, id]))!.map(c => ({ ...c, stage, terms: Number(terms), version })));
      }
      return found;
    };
    const manifest = async (c: Copy) => (await json<Manifest>(value, 'SELECT manifest FROM releases.bundles WHERE hash = $1', [c.bundle]))!;

    if (name === 'waiting' && shaped(input)) return { status: 200, answer: { check: me.name, copies: (await open()).map(c => ({ candidateId: c.id, digest: c.digest, stage: c.stage, terms: c.terms, version: c.version, failed: c.failed, pages: c.pages.map(x => x.path) })) } };
    if (name === 'file' && shaped(input, 'candidateId', 'path') && text(input.candidateId, 200) && text(input.path, 2000)) {
      const [c] = await open(input.candidateId);
      if (!c || c.passed) return refuse(403, 'denied');
      const m = await manifest(c), page = m.pages.find(x => x.path === input.path), picture = m.media.find(x => x.path === input.path), file = page ?? picture;
      if (!file) return refuse(404, 'not-found');
      return { status: 200, answer: { type: picture && !page ? picture.type : 'text/html; charset=utf-8', data: (await value("SELECT encode(bytes, 'base64') FROM releases.files WHERE hash = $1", [file.file]))! } };
    }
    if (name === 'report' && shaped(input, 'candidateId', 'digest', 'terms', 'version', 'passed', 'found') && text(input.candidateId, 200) && text(input.digest, 200) && Number.isSafeInteger(input.terms) && text(input.version, 40) && /^[\w.-]+$/.test(input.version)
      && typeof input.passed === 'boolean' && Array.isArray(input.found) && input.found.length <= 50 && input.passed === !input.found.length && input.found.every((f: any) => shaped(f, 'path', 'what') && text(f.path, 2000) && text(f.what, 300))) {
      const { candidateId, digest, terms, version, passed, found } = input, answer = sha256(canonical({ passed, found })), same = [candidateId, me.id, digest, String(terms), version, answer];
      // The answer to it may have been lost. It counts once, also if the copy has gone out since.
      if (await value('SELECT id FROM releases.evidence WHERE candidate = $1 AND runner = $2::bigint AND digest = $3 AND terms = $4::bigint AND version = $5 AND answer = $6', same)) return { status: 200, answer: { status: 'kept' } };
      const [c] = await open(candidateId);
      if (!c) return refuse(403, 'denied');
      if (c.digest !== digest || c.terms !== terms) return refuse(409, 'changed');
      const pages = new Set((await manifest(c)).pages.map(x => x.path));
      if (!found.every((f: { path: string }) => pages.has(f.path))) return refuse(400, 'invalid');
      if (Number(await value('SELECT count(*) FROM releases.evidence WHERE candidate = $1 AND runner = $2::bigint', [candidateId, me.id])) >= REPORTS) return refuse(409, 'full');
      await value('INSERT INTO releases.evidence (candidate, runner, digest, terms, version, answer, passed, found) VALUES ($1, $2::bigint, $3, $4::bigint, $5, $6, $7::boolean, $8::jsonb) ON CONFLICT DO NOTHING', [...same, String(passed), JSON.stringify(found)]);
      return { status: 201, answer: { status: 'kept' } };
    }
    return ['waiting', 'file', 'report'].includes(name) ? refuse(400, 'invalid') : refuse(404, 'not-found');
  });
}
