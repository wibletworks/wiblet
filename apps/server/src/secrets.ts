import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Stage } from '../../bridge/src/folder.ts';
import { NoAnswer, Refusal, type asking } from '../../../internal/bridge/link.ts';
import { digestOf, ID, type AtStage, type By, type Connections, type Held, type Line, type Need, type Seen, type Uses, type Waits } from '../../../internal/bridge/need.ts';
import { FINGERPRINT, SEALED, SEALING_KEY } from '../../../internal/bridge/seal.ts';
import { canonical } from '../../../internal/publishing/delivery.ts';
import { usable } from './agents.ts';
import { sessionHost } from './database.ts';
import type { Session } from './identity.ts';
import { STAGES } from './releases/stages.ts';

// The admin’s side of secrets. It passes on what a browser sealed and can’t open it. What a person may do here is decided in secrets.sql.

type Ask = ReturnType<typeof asking>;
/** Nothing is real on Production until an owner turns it on. */
const atFirst = (stage: Stage): Uses => stage === 'production' ? 'off' : 'separate';

/** For the policy: which connections are on, and what their secrets are for now. */
export async function connectionsOf(client: Pick<PoolClient, 'query'>, stage: Stage, needs: Need[]): Promise<Connections> {
  if (!needs.length) return {};
  const chosen = new Map((await client.query('SELECT plugin, uses FROM bridges.connections WHERE stage = $1', [stage])).rows.map(r => [r.plugin, r.uses as Uses])), all: Connections = Object.create(null);
  for (const need of needs) { const uses = chosen.get(need.plugin) ?? atFirst(stage); if (uses === 'separate') (all[need.plugin] ??= { as: uses, needs: Object.create(null) }).needs[need.name] = digestOf(need); }
  return all;
}

// One missing or unresponsive manifest must not hide another stage or be mistaken for an empty one.
export async function needsHere(needs: Bridged['needs'], id: Stage): Promise<Need[] | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([needs(id), new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 2000); })]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

/** Whether there is anything to show an owner: something needs a key, or a stage still has one that nothing needs any more. */
export async function anyKeys(pool: Pool, stages: readonly Stage[], needs: (stage: Stage) => Promise<Need[]>): Promise<boolean> {
  const found = await Promise.any(stages.map(async id => {
    const list = await needsHere(needs, id);
    if (list === null || list.length) return true;
    throw new Error('No declared keys here');
  })).catch(() => false);
  if (found) return true;
  return Boolean((await pool.query("SELECT FROM bridges.kept UNION ALL SELECT FROM bridges.waiting WHERE what IN ('put', 'remove') LIMIT 1")).rowCount);
}

/** Keeps what to seal with for when the stage is away, and counts on from the last change that it knows of. */
export async function keyFrom(pool: Pool, stage: Stage, ask: Ask, installation: string) {
  const got = await ask<{ key: string; epoch: number; turn: number }>('secrets.key', { installation });
  if (!SEALING_KEY.test(got.key) || ![got.epoch, got.turn].every(Number.isSafeInteger)) throw new NoAnswer('that isn’t a key to seal with');
  await pool.query('INSERT INTO bridges.sealing_keys AS k (stage, key, epoch) VALUES ($1, $2, $3) ON CONFLICT (stage) DO UPDATE SET key = excluded.key, epoch = excluded.epoch, at = clock_timestamp() WHERE (k.key, k.epoch) <> (excluded.key, excluded.epoch)', [stage, got.key, got.epoch]);
  await pool.query('INSERT INTO bridges.turns AS t (stage, turn) VALUES ($1, $2) ON CONFLICT (stage) DO UPDATE SET turn = excluded.turn WHERE t.turn < excluded.turn', [stage, got.turn]);
  return got;
}
/** After this database was put back from an earlier copy: what waited then may have been done since, or something newer. So nothing of it goes on. */
export const letGo = async (pool: Pool, stage: Stage): Promise<number> => (await pool.query(`UPDATE bridges.waiting SET given = jsonb_build_object('why', CASE what WHEN 'put' THEN 'copy' ELSE 'kept' END), what = 'undone' WHERE stage = $1 AND what <> 'undone'`, [stage])).rowCount ?? 0;

/** What it says when no other time will be better. The value it was about can’t be used any more, so it is let go. */
const FOR_GOOD = ['earlier', 'again', 'sealed', 'file', 'value', 'request', 'installation', 'older'];
interface Reached { ask: Ask; installation: string; /** Something there needs a key. */ needed: boolean; /** Says again what is open. It runs out while the stage is busy with one after the other. */ say: () => Promise<unknown> }
/**
 * Gives a stage what waits for it, one at a time, removals first. Whatever stops in between, it still waits, and the stage does the same one only once.
 * So nothing is said to be done before the stage has said so. One that goes wrong doesn’t keep the others.
 */
export async function handOver(pool: Pool, stage: Stage, { ask, installation, needed, say }: Reached, removalsOnly = false): Promise<void> {
  const all = (await pool.query("SELECT plugin, name, turn, what FROM bridges.waits($1) ORDER BY what = 'put', given ? 'why', turn", [stage])).rows;
  if (!removalsOnly && (needed || all.length)) await keyFrom(pool, stage, ask, installation);
  for (const { plugin, name, turn: expected, what } of all) {
    // Refresh after picking a turn. The following statement snapshot is the authorization point.
    // Revocation or replacement committed before it wins. After it the request is in flight.
    if (removalsOnly && what !== 'remove') continue;
    if (!removalsOnly) await say();
    const { rows: [one] } = await pool.query('SELECT * FROM bridges.waits($1) WHERE plugin = $2 AND name = $3 AND turn = $4 AND what = $5', [stage, plugin, name, expected, what]);
    if (!one) continue;
    const turn = Number(one.turn), by: By = { id: one.by, name: one.by_name }, mine = 'stage = $1 AND plugin = $2 AND name = $3 AND turn = $4', of = [stage, plugin, name, turn], { why: _, ...given } = JSON.parse(one.given);
    const undo = (why: string) => pool.query(`UPDATE bridges.waiting SET what = 'undone', given = $5 WHERE ${mine}`, [...of, JSON.stringify({ why })]), done = () => pool.query(`DELETE FROM bridges.waiting WHERE ${mine}`, of);
    if (given.scope !== 'stage' || (one.what === 'put' && given.shared !== false)) { await undo('legacy'); continue; }
    if (one.what === 'put' && one.may !== 't') { await undo('owner'); continue; } // They typed it while they still owned the site.
    try {
      await (one.what === 'put' ? ask('secrets.put', { ...given, typing: one.typing, turn, by }, 9000) : ask('secrets.remove', { scope: 'stage', plugin, name, turn, by }));
      if (one.what === 'remove') {
        // A replacement may have committed while the stage was answering.
        await pool.query(`WITH removed AS (
          DELETE FROM bridges.waiting WHERE ${mine} AND what = 'remove' RETURNING stage, plugin, name
        ) DELETE FROM bridges.kept k USING removed r WHERE (k.stage, k.plugin, k.name) = (r.stage, r.plugin, r.name)`, of);
      } else await done();
    } catch (error) {
      if (!(error instanceof Refusal || error instanceof NoAnswer)) throw error;
      if (error instanceof Refusal && FOR_GOOD.includes(error.refused)) { await (one.what === 'remove' ? done() : undo(error.refused)); continue; }
      // It waits on, behind the others.
      await pool.query(`UPDATE bridges.waiting SET given = given || $5 WHERE ${mine}`, [...of, JSON.stringify({ why: error instanceof Refusal ? error.refused : 'silent' })]);
      if (error instanceof NoAnswer && !await ask('status', null, 2000).then(() => true, () => false)) return; // Nobody is there, for the others either.
    }
  }
}

// A stage read may finish after another write or its delivery. Lock the same counter
// that changes advance, and only reconcile a key with no pending delivery.
export async function reconcileKept(pool: Pool, stage: Stage, turn: number, plugin: string, name: string, found?: { of: string; title: string }) {
  const guard = `EXISTS (SELECT FROM bridges.turns WHERE stage = $1 AND turn = $4 FOR UPDATE)
    AND NOT EXISTS (SELECT FROM bridges.waiting WHERE stage = $1 AND plugin = $2 AND name = $3)`;
  const of = [stage, plugin, name, turn];
  if (found) await pool.query(`INSERT INTO bridges.kept (stage, plugin, name, called, title)
    SELECT $1, $2, $3, $5, $6 WHERE ${guard} ON CONFLICT DO NOTHING`, [...of, found.of, found.title]);
  else await pool.query(`DELETE FROM bridges.kept WHERE stage = $1 AND plugin = $2 AND name = $3 AND ${guard}`, of);
}

interface Bridged {
  installation: string;
  needs: (stage: Stage) => Promise<Need[]>;
  /** How it is, and a way to ask it if it can be used. */
  reach: (stage: Stage) => Promise<{ now: { is: string }; ask?: Ask }>;
  /** Says at once what is open, and hands over what waits. */
  tell: (stage: Stage) => Promise<unknown>;
}
/** How long a person waits for the stages. What isn’t done by then goes on by itself. */
const PATIENCE = 6000;
const only = (v: unknown, ...keys: string[]): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).every(k => keys.includes(k));
const isStage = (v: unknown): v is Stage => typeof v === 'string' && Object.hasOwn(STAGES, v);

export function secretsOf(pool: Pool, session: Session, site: string, { installation, needs, reach, tell }: Bridged) {
  const host = sessionHost(pool, session), { actor } = session;
  const known = async () => host.transact(async value => JSON.parse(await value('SELECT bridges.read_secrets($1, $2)', [site, actor]) ?? 'null')) as Promise<{ stages: string[]; turns: Partial<Record<Stage, number>>; keys: { [stage in Stage]?: { key: string; epoch: number } }; uses: { stage: Stage; plugin: string; uses: Uses }[]; waiting: ({ stage: Stage; plugin: string; name: string } & Waits)[]; kept: Omit<Seen['kept'][number], 'waiting'>[]; /** The last act. */ last: number; acts: { id: number; at: string; by?: string | null; what: string; plugin?: string; stages: string[]; uses?: Uses | null }[] } | null>;
  const usesOf = (has: NonNullable<Awaited<ReturnType<typeof known>>>, plugin: string, stage: Stage): Uses => {
    const mode = has.uses.find(u => u.plugin === plugin && u.stage === stage)?.uses ?? atFirst(stage);
    return mode === 'separate' ? mode : 'off';
  };
  const placesOf = async (has: { stages: string[] }) => Promise.all((Object.keys(STAGES) as Stage[]).filter(id => has.stages.includes(id)).map(async id => ({ id, needs: await needsHere(needs, id) })));

  return {
    /** Null for anyone but an owner. An agent is refused in the database, whatever it asks with. */
    async read(): Promise<Seen | null> {
      const has = await known();
      if (!has) return null;
      const places = (await placesOf(has)).filter(p => !p.needs || p.needs.length || has.kept.some(k => k.stage === p.id));
      const asked = await Promise.all(places.map(async ({ id, needs }) => {
        if (!needs) return { id, needs: [], trouble: 'needs', key: null, held: null, lines: [] };
        const none = (trouble: string | null) => ({ id, needs, trouble, key: null, held: null, lines: [] });
        try {
          const { now, ask } = await reach(id);
          if (!ask) return none(['absent', 'new', 'away'].includes(now.is) ? null : now.is);
          const key = await keyFrom(pool, id, ask, installation);
          const [held, lines] = await Promise.all([ask<Held[]>('secrets.list', { of: needs }), ask<Line[]>('secrets.record')]);
          return { id, needs, trouble: null, key, held, lines };
        } catch (error) { if (error instanceof NoAnswer) return none(null); if (error instanceof Refusal) return none(error.refused); return none('read'); }
      }));
      const waits = (stage: Stage, plugin: string, name: string): Waits | null => { const w = has.waiting.find(w => w.stage === stage && w.plugin === plugin && w.name === name); return w ? { what: w.what, why: w.why, by: w.by, at: w.at } : null; };
      const kept: Seen['kept'] = [], same = (a: { plugin: string; name: string }) => (b: { plugin: string; name: string }) => a.plugin === b.plugin && a.name === b.name;
      for (const { id, needs, held, trouble } of asked) {
        if (trouble === 'needs') {
          // Unknown requirements say nothing about whether an existing key is still wanted.
          for (const k of has.kept.filter(k => k.stage === id)) kept.push({ ...k, waiting: waits(id, k.plugin, k.name) });
          for (const w of has.waiting) if (w.stage === id && w.what !== 'undone' && !kept.some(k => k.stage === id && same(w)(k)))
            kept.push({ stage: id, plugin: w.plugin, name: w.name, of: w.plugin, title: w.name, waiting: waits(id, w.plugin, w.name) });
          continue;
        }
        // What the stage has itself is what counts. What is noted here is for when it is away, and for the words.
        const noted = has.kept.filter(k => k.stage === id), there = held?.filter(h => h.now || h.before || h.next?.state === 'untried');
        const now = there ? [...there.map(h => { const { of, title } = noted.find(same(h)) ?? { of: h.plugin, title: h.name }; return { stage: id, plugin: h.plugin, name: h.name, of, title }; }), ...noted.filter(k => !there.some(same(k)) && waits(id, k.plugin, k.name))] : noted;
        const turn = has.turns[id];
        if (there && turn !== undefined) {
          for (const k of noted) if (!now.some(same(k))) await reconcileKept(pool, id, turn, k.plugin, k.name);
          for (const k of now) if (!noted.some(same(k)) && !waits(id, k.plugin, k.name))
            await reconcileKept(pool, id, turn, k.plugin, k.name, needs.find(same(k)) ?? k);
        }
        kept.push(...now.filter(k => !needs.some(same(k))).map(k => ({ ...k, waiting: waits(id, k.plugin, k.name) })));
      }
      const all: Seen['needs'] = [], uses: Seen['uses'] = Object.create(null);
      for (const { id, needs, held } of asked) for (const need of needs) {
        let one = all.find(n => n.plugin === need.plugin && n.name === need.name);
        if (!one) { const { plugin, of, name, title, for: what, optional, test } = need; all.push(one = { plugin, of, name, title, for: what, ...(optional ? { optional } : {}), ...(test ? { test } : {}), at: {} }); }
        one.at[id] = { digest: digestOf(need), to: need.call?.to ?? [], tries: !!need.call?.try, checks: !!need.checks, ...(need.signs ? { signing: true } : {}), plain: !!need.call && !(typeof need.call.as === 'object' && 'basic' in need.call.as), held: held?.find(same(need)) ?? null, waiting: waits(id, need.plugin, need.name) };
        (uses[need.plugin] ??= Object.create(null))[id] = usesOf(has, need.plugin, id);
      }
      const record: Seen['record'] = [
        ...asked.flatMap(({ id, lines }) => lines.map(({ id: n, ...line }) => ({ ...line, id: `${id}-${n}`, stage: id }))),
        // Acknowledging risk happens in admin, even if the stage has yet to receive anything.
        ...has.acts.filter(a => a.what === 'reuse').map(a => ({ id: `admin-${a.id}`, at: new Date(a.at).toISOString(), by: null, stage: a.stages[0]!, plugin: '', name: null, what: 'reuse' })),
        // The rest a stage says itself, once it has done it.
        ...has.acts.filter(a => a.what === 'use').map(a => ({ id: `admin-${a.id}`, at: new Date(a.at).toISOString(), by: a.by ?? null, stage: a.stages[0]!, plugin: a.plugin!, name: null, what: a.what, uses: a.uses! })),
      ].sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0).slice(0, 50);
      return { status: 'ok', installation, needs: all, uses, kept, record,
        stages: asked.map(({ id, trouble, key, held }) => ({ id, label: STAGES[id].label, reached: held !== null, trouble, key: key?.key ?? has.keys[id]?.key ?? null, epoch: key?.epoch ?? has.keys[id]?.epoch ?? null })) };
    },

    /** One change, once for each operation ID. Whatever isn’t exactly one is refused, so a value that was sent unsealed goes no further than this. */
    async change(sent: unknown): Promise<Said> {
      const has = await known();
      if (!has) return { status: 'denied' };
      const { operationId, change } = only(sent, 'operationId', 'change') ? sent : {}, attempt = usable(operationId);
      if (!attempt || !only(change, 'do', 'plugin', 'name', 'stage', 'stages', 'uses', 'reuse') || typeof change.plugin !== 'string' || !ID.test(change.plugin)) return { status: 'invalid' };
      const { plugin } = change;
      // Reject old multi-stage payloads before reading any destination.
      const target = change.stage, stages = change.stages;
      const selected = change.do === 'put' ? Object.keys(Object(stages))
        : change.do === 'remove' && Array.isArray(stages) ? stages
        : [only(target, 'id', 'digest') ? target.id : target];
      if (selected.length !== 1 || !isStage(selected[0])) return { status: 'invalid' };
      const places = await placesOf({ stages: has.stages.filter(id => selected[0] === id) });
      if (change.do !== 'remove' && places.some(p => !p.needs)) return { status: 'away' };
      const at = (stage: unknown) => places.find(p => p.id === stage)?.needs?.filter(n => n.plugin === plugin) ?? [];
      const one = (stage: unknown, name = change.name) => at(stage).find(n => n.name === name);
      const sum = createHash('sha256').update(canonical(change)).digest('hex'), { last } = has;
      const keep = (asked: Asked) => host.transact(async value => JSON.parse((await value('SELECT bridges.change_secrets($1, $2, $3, $4, $5::jsonb)', [site, actor, attempt, sum, JSON.stringify(asked)] as string[]))!)) as Promise<{ status: 'saved' | 'denied' | 'mismatch' | 'stale' | 'new'; by: string }>;
      let timer: NodeJS.Timeout | undefined; const patience = new Promise<void>(ok => { timer = setTimeout(ok, PATIENCE); });
      /** What doesn’t get there now waits, and goes on by itself. */
      const told = (stages: Stage[]) => Promise.race([Promise.all(stages.map(stage => tell(stage).catch(() => {}))), patience]);
      try {
        let asked: Asked;
        if (change.do === 'use') {
          const { stage, uses } = change;
          if (!only(change, 'do', 'plugin', 'stage', 'uses') || !isStage(stage) || (uses !== 'separate' && uses !== 'off')) return { status: 'invalid' };
          if (!at(stage).length) return { status: 'stale' };
          asked = { do: 'use', plugin, uses, stages: [stage], last };
        } else if (typeof change.name !== 'string' || !ID.test(change.name)) return { status: 'invalid' };
        else if (change.do === 'allow' || change.do === 'try') {
          const { stage } = change, named = only(stage, 'id', 'digest') ? stage : null;
          if (!only(change, 'do', 'plugin', 'name', 'stage') || !named || !isStage(named.id)) return { status: 'invalid' };
          const need = one(named.id);
          if (!need || digestOf(need) !== named.digest) return { status: 'stale' }; // It asks for something else than what they saw.
          asked = { do: change.do, plugin, name: change.name, stages: [named.id], last };
        } else if (change.do === 'put') {
          const { stages, reuse } = change, stage = selected[0];
          if (!only(change, 'do', 'plugin', 'name', 'stages', 'reuse') || !only(stages, stage) || typeof reuse !== 'boolean') return { status: 'invalid' };
          const copy = stages[stage], need = one(stage);
          if (!isCopy(copy)) return { status: 'invalid' };
          if (!need || digestOf(need) !== copy.digest) return { status: 'stale' };
          if (reuse && (stage === 'production' || !need.call || need.signs || need.checks)) return { status: 'invalid' };
          const given = { need, ...sealedOf(copy), scope: 'stage', shared: false };
          asked = { do: 'put', plugin, name: change.name, stages: [stage], reuse, last,
            does: [{ stage, name: need.name, what: 'put', of: need.of, title: need.title, given }] };
        } else if (change.do === 'remove') {
          const { stages, name } = change;
          if (!only(change, 'do', 'plugin', 'name', 'stages') || !Array.isArray(stages) || !stages.length || !stages.every(isStage) || new Set(stages).size !== stages.length) return { status: 'invalid' };
          const knownAt = (id: Stage) => has.stages.includes(id) && (one(id)
            || has.kept.some(k => k.stage === id && k.plugin === plugin && k.name === name)
            || has.waiting.some(w => w.stage === id && w.plugin === plugin && w.name === name && w.what !== 'undone'));
          if (!stages.every(knownAt)) return { status: 'stale' };
          asked = { do: 'remove', plugin, name, stages, does: stages.map(stage => ({ stage, name, what: 'remove', given: { scope: 'stage' } })), last };
        } else return { status: 'invalid' };

        const { status, by } = await keep(asked);
        if (status !== 'saved') return { status: status as Said['status'] };
        if (asked.do !== 'allow' && asked.do !== 'try') { await told(asked.stages); return { status }; }
        const [stage] = asked.stages as [Stage], need = one(stage)!, who: By = { id: actor, name: by };
        await told([stage]); // So that it goes by what is on now.
        const { ask } = await reach(stage);
        if (!ask) return { status: 'away' };
        const said = await ask<{ state?: string }>(`secrets.${asked.do}`, asked.do === 'allow' ? { need, by: who } : { plugin, name: need.name, by: who }, PATIENCE);
        return { status, ...(said.state ? { state: said.state } : {}) };
      } catch (error) {
        if (error instanceof Refusal && ['missing', 'again', 'sealed', 'typed'].includes(error.refused)) return { status: 'stale' };
        // It began, or may have. The same one again says how it went, and does it once.
        if (error instanceof Refusal && error.refused === 'failed' || error instanceof NoAnswer && !/^(ECONNREFUSED|ENOENT)$/.test(error.message)) return { status: 'unknown' };
        if (error instanceof Refusal || error instanceof NoAnswer) return { status: 'away' };
        throw error;
      } finally { clearTimeout(timer); }
    },
  };
}

interface Said { status: 'saved' | 'denied' | 'invalid' | 'stale' | 'mismatch' | 'away' | 'unknown'; state?: string }
/** A value as a browser sealed it for one stage. */
interface Copy { sealed: string; to: string; epoch: number; digest: string }
const isCopy = (v: unknown): v is Copy => only(v, 'sealed', 'to', 'epoch', 'digest') && typeof v.sealed === 'string' && SEALED.test(v.sealed) && typeof v.to === 'string' && FINGERPRINT.test(v.to) && Number.isSafeInteger(v.epoch) && typeof v.digest === 'string';
const sealedOf = ({ sealed, to, epoch }: Copy) => ({ sealed, to, epoch });
interface Does { stage: Stage; name: string; what: 'put' | 'remove'; of?: string; title?: string; given: object }
interface Asked { do: string; plugin: string; name?: string; uses?: Uses; reuse?: boolean; stages: Stage[]; does?: Does[]; last: number }
