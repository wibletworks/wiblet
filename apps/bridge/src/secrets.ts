import { createHash, timingSafeEqual } from 'node:crypto';
import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { PoolClient } from 'pg';
import { digestOf, ID, isNeed, type By, type Connections, type Did, type Held, type Line, type Need, type Typed } from '../../../internal/bridge/need.ts';
import { FINGERPRINT, fingerprintOf, LONGEST, newSealingPair, SEALED, SHORTEST, unseal } from '../../../internal/bridge/seal.ts';
import { Refusal } from '../../../internal/bridge/link.ts';
import { sealingFile, type Sealing, type Stage } from './folder.ts';
import { isBy, send, sign, type Came, type Sent, type Way } from './gate.ts';

// The secrets of one stage: takes them sealed, opens one when it is needed, and lets nobody have it. docs/architecture/07b-secrets.md

/** Where a test can stop everything, as if the computer had gone. */
export type Step = 'typed' | 'tried' | 'changed';
interface Needs {
  stage: Stage; folder: string;
  /** The number of the pairing now. */
  epoch: () => number;
  /** For the admin alone. */
  inTurn: <T>(run: (client: PoolClient) => Promise<T>) => Promise<T>;
  /** For code, which visitors set off. */
  inLine: <T>(run: (client: PoolClient) => Promise<T>) => Promise<T>;
  policyIn: (client: PoolClient) => Promise<{ number: number; age: () => number; seconds: number } | null>;
  tell: (words: string) => void;
  /** The folder where whoever runs the server puts values as files. */
  files?: string | undefined;
  way?: Way | undefined;
  at?: ((step: Step) => Promise<void> | void) | undefined;
}
type Slot = { slot: 'now' | 'next' | 'before'; typing: string; turn: number; need: Need; digest: string; sealed: string | null; sealed_for: string; shared: boolean; state: Typed['state']; by_name: string; at: Date; until: Date | null };
type Key = { plugin: string; name: string };
/** How long the service has to say that one is right. */
const TRYING = 4000;
/** How many wrong ones an hour somebody may compare with the one that is used. */
const GUESSES = 5;

export function secretsOf({ stage, folder, epoch, inTurn, inLine, policyIn, tell, files = '/run/secrets', way = {}, at = () => {} }: Needs) {
  if (!isAbsolute(files)) { tell(`${stage}: WIBLET_SECRETS has to name a folder, from the first / on. Nothing is read from there.`); files = '/nowhere'; }
  let pair: Promise<Sealing & { print: string }> | null = null;
  /** The stage’s own pair, made the first time that nobody finds one. */
  const own = () => pair ??= (async () => {
    let kept: Sealing | null = sealingFile.read(folder);
    if (!kept) { const key = await newSealingPair(); kept = sealingFile.first(folder, (): Sealing => ({ format: 1, stage, installation: null, key })); }
    if (kept.stage !== stage) throw new Refusal('away', `${folder} has the key of ${kept.stage}.`);
    return { ...kept, print: await fingerprintOf(kept.key.public) };
  })().catch(error => { pair = null; throw error instanceof Refusal ? error : new Refusal('away', error instanceof Error && error.name !== 'TypeError' ? error.message : 'Its own key can’t be read.'); });

  const note = (client: PoolClient, { plugin, name }: Key, what: Did, by: By | null) => client.query('INSERT INTO live.secret_record (plugin, name, what, by, by_name) VALUES ($1, $2, $3, $4, $5)', [plugin, name, what, by?.id ?? null, by?.name ?? null]);
  /** One change of a secret at a time. */
  const alone = (client: PoolClient, { plugin, name }: Key) => client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wiblet secret ${plugin} ${name}`]);
  const slots = async (client: PoolClient, { plugin, name }: Key): Promise<{ [slot in Slot['slot']]?: Slot }> => {
    await client.query("DELETE FROM live.secrets WHERE slot = 'before' AND until <= clock_timestamp()");
    return Object.fromEntries((await client.query('SELECT * FROM live.secrets WHERE plugin = $1 AND name = $2', [plugin, name])).rows.map(r => [r.slot, { ...r, turn: Number(r.turn) }]));
  };
  const allowedOf = async (client: PoolClient, { plugin, name }: Key): Promise<{ need: Need; digest: string } | undefined> => (await client.query('SELECT need, digest FROM live.allowed WHERE plugin = $1 AND name = $2', [plugin, name])).rows[0];

  /** What the server supplies, or null. It wins over what was typed, so one that is there and can’t be used is no reason to go back to that. */
  function supplied({ plugin, name }: Key, need?: Need): Buffer | 'unusable' | null {
    let fd: number;
    try { fd = openSync(join(files, `wiblet_${stage}_${plugin}_${name}`), 'r'); } catch (error) { return ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '') ? null : 'unusable'; }
    try {
      if (!fstatSync(fd).isFile() || fstatSync(fd).size > LONGEST + 2) return 'unusable';
      const value = Buffer.from(readFileSync(fd).toString().trim());
      return isValue(value, need) ? value : 'unusable';
    } catch { return 'unusable'; } finally { closeSync(fd); }
  }
  /** Puts on record when the server begins or ends to supply one. Nobody did that here, so nobody is named. */
  async function noticed(client: PoolClient, key: Key, need?: Need): Promise<Held['file']> {
    const file = supplied(key, need), is = file !== null, last = (await client.query("SELECT what FROM live.secret_record WHERE plugin = $1 AND name = $2 AND what IN ('file', 'no-file') ORDER BY id DESC LIMIT 1", [key.plugin, key.name])).rows[0]?.what === 'file';
    if (is !== last) await note(client, key, is ? 'file' : 'no-file', null);
    if (file instanceof Buffer) file.fill(0);
    return file === null ? null : file === 'unusable' ? 'unusable' : 'fine';
  }

  /** For that need and for no other, whatever stands beside it. */
  async function opened(need: Need, sealed: string | null, sealedFor: string): Promise<Buffer> {
    const mine = await own(), { plugin, name } = need;
    if (!sealed || sealedFor !== mine.print) throw new Refusal('again', 'It has to be entered again.');
    const value = mine.installation && await unseal(mine.key.private, sealed, { installation: mine.installation, stage, plugin, name, use: digestOf(need) });
    if (!value) throw new Refusal('sealed', 'That was sealed for something else.');
    return Buffer.from(value.buffer);
  }

  /** What the policy says of one secret now: what it is for, by digest, and whether it is Production’s. `stale` is for a message that a service signed: it is still looked at while the admin is away. */
  async function standing(client: PoolClient, { plugin, name }: Key, stale = false): Promise<{ use: string; shared: boolean }> {
    const policy = await policyIn(client), told = (await client.query('SELECT number, connections FROM live.connections')).rows[0] as { number: string; connections: Connections } | undefined;
    if (!policy || !stale && policy.age() > policy.seconds * 1000) throw new Refusal('closed', 'Nothing leaves while the admin hasn’t said that it may.');
    const on = Number(told?.number) === policy.number && Object.hasOwn(told!.connections, plugin) ? told!.connections[plugin]! : null;
    if (!on) throw new Refusal('off', 'This connection is off.');
    if (!Object.hasOwn(on.needs, name)) throw new Refusal('asks', 'Nothing there needs that one.');
    return { use: on.needs[name]!, shared: on.as === 'same' };
  }

  /** Everything that uses a secret comes through here. `run` has the values as long as it takes, the one that counts first. */
  async function using<K extends 'call' | 'signs' | 'checks', T>(key: Key, what: K, run: (values: Buffer[], as: NonNullable<Need[K]>) => Promise<T> | T): Promise<T> {
    if (![key.plugin, key.name].every(id => typeof id === 'string' && ID.test(id))) throw new Refusal('unknown', 'There is no such secret.');
    const { need, typed, file } = await inLine(async client => {
      const { use, shared } = await standing(client, key, what === 'checks'), allowed = await allowedOf(client, key), file = supplied(key, allowed?.need), { now, before } = file === null ? await slots(client, key) : {}, one = file === null ? now : allowed;
      if (file === null && !now) throw new Refusal('missing', 'Nobody has entered it.');
      if (one?.digest !== use) throw new Refusal('asks', file === null ? 'It was entered for something else than it is used for now.' : 'An owner hasn’t allowed what this is for now.');
      if (!one.need[what]) throw new Refusal('asks', 'That isn’t what this secret is for.');
      // One that was typed for this stage alone isn’t Production’s, and the other way round.
      if (now && now.shared !== shared) throw new Refusal('missing', `Nobody has entered it since ${shared ? 'this stage uses Production’s' : 'this stage has its own'}.`);
      return { need: one.need, file, typed: [now, what === 'checks' ? before : undefined].filter(s => s !== undefined) };
    });
    if (file === 'unusable') throw new Refusal('missing', 'What the server supplies can’t be used.');
    const values = file ? [file] : [];
    try {
      for (const [n, { need, sealed, sealed_for }] of typed.entries()) { const value = await opened(need, sealed, sealed_for).catch(error => { if (!n) throw error; }); if (value) values.push(value); }
      const done = await run(values, need[what] as NonNullable<Need[K]>);
      await inLine(client => client.query('UPDATE live.allowed SET used_on = current_date WHERE plugin = $1 AND name = $2 AND used_on IS DISTINCT FROM current_date', [key.plugin, key.name])).catch(() => {}); // It has been used, whether or not that can be written down.
      return done;
    } finally { for (const value of values) value.fill(0); }
  }

  /** What code may have done with a secret. It names one and never gets it. */
  const gate = {
    /** The answer to one request, whatever its status. One that has the secret in it isn’t passed on. */
    async request(plugin: string, name: string, sent: Sent): Promise<Came> {
      const { echo, ...came } = await using({ plugin, name }, 'call', ([value], call) => send(value!, call, sent, way));
      if (!echo) return came;
      await inLine(client => note(client, { plugin, name }, 'echoed', null)).catch(() => {});
      tell(`${stage}: a service sent ${plugin}.${name} back, so its answer wasn’t passed on.`);
      throw new Refusal('echo', 'The service sent the secret back, so its answer wasn’t passed on.');
    },
    sign: (plugin: string, name: string, text: string): Promise<string> => using({ plugin, name }, 'signs', ([value], mac) => {
      if (typeof text !== 'string' || Buffer.byteLength(text) > 1_000_000) throw new Refusal('request', 'That can’t be signed.');
      return sign(value!, mac, text);
    }),
    /** Whether the service that has this secret signed exactly this. For a while after a change the one before counts too. */
    isFrom: (plugin: string, name: string, text: string | Buffer, signature: unknown): Promise<boolean> => using({ plugin, name }, 'checks', (values, mac) => isBy(values, mac, text, signature)),
  };

  /** Asks the service whether it is the right one. Anything but a clear answer is `untried`. */
  async function tried(key: Key, need: Need, value: Buffer): Promise<Typed['state']> {
    if (!need.call?.try) return 'untried';
    try {
      if ((await inTurn(client => standing(client, key))).use !== digestOf(need)) return 'untried';
      const { status } = await send(value, need.call, { method: 'GET', address: need.call.try }, { ...way, wait: Math.min(way.wait ?? TRYING, TRYING) });
      return status >= 200 && status < 300 ? 'works' : status === 401 || status === 403 ? 'refused' : 'untried';
    } catch (error) { if (error instanceof Refusal) return 'untried'; throw error; }
  }
  async function allowIn(client: PoolClient, need: Need, by: By) {
    const digest = digestOf(need), { rowCount } = await client.query(`INSERT INTO live.allowed AS a (plugin, name, need, digest, by, by_name) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (plugin, name) DO UPDATE SET need = excluded.need, digest = excluded.digest, by = excluded.by, by_name = excluded.by_name, at = clock_timestamp() WHERE a.digest <> excluded.digest`, [need.plugin, need.name, need, digest, by.id, by.name]);
    if (rowCount) await note(client, need, 'allowed', by);
  }
  /** What the service said of the newer one. If another came meanwhile, this was for nothing. */
  async function settle(client: PoolClient, key: Key, turn: number, state: Typed['state'], by: By): Promise<Typed['state']> {
    await alone(client, key);
    const { now, next, before } = await slots(client, key), mine = 'plugin = $1 AND name = $2 AND slot = $3', of = (slot: Slot['slot']) => [key.plugin, key.name, slot];
    if (next?.turn !== turn || !next.sealed) return now?.turn === turn ? now.state : 'untried';
    const { need } = next, alike = now?.sealed_for === next.sealed_for && now.digest === next.digest;
    if (need.call?.try) await note(client, key, state, by);
    if (state === 'refused') { await client.query(`UPDATE live.secrets SET state = 'refused', sealed = NULL WHERE ${mine}`, of('next')); return state; }
    // Nothing says that it is wrong, and nothing says that it is right. So one that is there and could go on stays.
    if (state === 'untried' && need.call?.try && alike && now.shared === next.shared) return state;
    if (before) await client.query(`DELETE FROM live.secrets WHERE ${mine}`, of('before'));
    if (now) {
      if (need.checks && alike) await client.query(`UPDATE live.secrets SET slot = 'before', until = clock_timestamp() + interval '1 day' WHERE ${mine}`, of('now'));
      else await client.query(`DELETE FROM live.secrets WHERE ${mine}`, of('now'));
      await note(client, key, 'replaced', by);
    }
    await client.query(`UPDATE live.secrets SET slot = 'now', state = $4 WHERE ${mine}`, [...of('next'), state]);
    return state;
  }
  /** Which change of it was the last one here. */
  const lastOf = async (client: PoolClient, { plugin, name }: Key) => Number((await client.query('SELECT turn FROM live.secret_turns WHERE plugin = $1 AND name = $2', [plugin, name])).rows[0]?.turn ?? 0);
  const keepTurn = (client: PoolClient, { plugin, name }: Key, turn: number) => client.query('INSERT INTO live.secret_turns (plugin, name, turn) VALUES ($1, $2, $3) ON CONFLICT (plugin, name) DO UPDATE SET turn = excluded.turn', [plugin, name, turn]);
  const OLDER = new Refusal('older', 'Something newer was done with it already.');

  /** What someone typed, opened, once it is clear that it is for here. Fill it with zeros after use. */
  async function received({ need, sealed, to, epoch: meant, by }: { need: Need; sealed: string; to: string; epoch: number; by: By }): Promise<Buffer> {
    if (!isNeed(need) || !isBy_(by) || typeof sealed !== 'string' || !SEALED.test(sealed) || typeof to !== 'string' || !FINGERPRINT.test(to)) throw new Refusal('request', 'That isn’t a sealed value.');
    if (meant !== epoch()) throw new Refusal('earlier', 'That was sealed for an earlier pairing.');
    if (to !== (await own()).print) throw new Refusal('again', 'That was sealed for a key this Bridge no longer has.');
    return opened(need, sealed, to);
  }

  const calls: { [call: string]: (given: any) => Promise<unknown> } = {
    /** Its public key, for whoever seals, and the last change that it knows of. The first installation that asks is the one that its values are for. */
    async 'secrets.key'(given) {
      const { installation } = Object(given) as { installation?: unknown };
      if (typeof installation !== 'string' || !/^[\w-]{1,100}$/.test(installation)) throw new Refusal('installation', 'Say which installation asks.');
      const mine = await own();
      if (!mine.installation) { sealingFile.keep(folder, { format: 1, stage, installation, key: mine.key }, true); mine.installation = installation; }
      if (mine.installation !== installation) throw new Refusal('installation', 'Its key is for another installation.');
      const turn = await inTurn(async client => Number((await client.query('SELECT max(turn) AS turn FROM live.secret_turns')).rows[0].turn ?? 0));
      return { key: mine.key.public, epoch: epoch(), turn };
    },
    /** What there is of each, and of those that are asked for. */
    async 'secrets.list'(given): Promise<Held[]> {
      const { of = [] } = Object(given) as { of?: Need[] };
      if (!Array.isArray(of) || of.length > 500 || !of.every(isNeed)) throw new Refusal('request', 'That isn’t a list of secrets.');
      const { print } = await own();
      return inTurn(async client => {
        await client.query("DELETE FROM live.secrets WHERE slot = 'before' AND until <= clock_timestamp()");
        const { rows: allowed } = await client.query("SELECT plugin, name, need, digest, to_char(used_on, 'YYYY-MM-DD') AS used FROM live.allowed ORDER BY plugin, name"), { rows } = await client.query('SELECT * FROM live.secrets') as { rows: (Slot & Key)[] };
        const all = new Map([...of, ...allowed, ...rows].map(({ plugin, name }) => [`${plugin} ${name}`, { plugin, name }])), held: Held[] = [];
        for (const key of all.values()) {
          const mine = (r: Key) => r.plugin === key.plugin && r.name === key.name, slot = (s: Slot['slot']) => rows.find(r => mine(r) && r.slot === s), now = slot('now'), next = slot('next'), yes = allowed.find(mine);
          const told = (s: Slot): Typed => ({ typing: s.typing, state: s.state, shared: s.shared, by: s.by_name, at: s.at.toISOString(), use: s.digest, to: s.need.call?.to ?? [] });
          held.push({ ...key, allowed: yes?.digest ?? null, to: yes?.need.call?.to ?? [], now: now ? { ...told(now), ...(now.sealed_for === print ? {} : { again: true as const }) } : null, next: next ? told(next) : null, before: slot('before')?.until!.toISOString() ?? null, file: await noticed(client, key, of.find(mine) ?? yes?.need), used: yes?.used ?? null });
        }
        return held;
      });
    },
    /** Fifty lines of what was done, the newest first, or those before one of them. */
    async 'secrets.record'(given): Promise<Line[]> {
      const { before } = Object(given) as { before?: unknown };
      if (before !== undefined && !Number.isSafeInteger(before)) throw new Refusal('request', 'That isn’t a line of the record.');
      return inTurn(async client => (await client.query('SELECT id, at, plugin, name, what, by_name AS by FROM live.secret_record WHERE $1::bigint IS NULL OR id < $1 ORDER BY id DESC LIMIT 50', [before ?? null])).rows.map(r => ({ ...r, id: Number(r.id), at: r.at.toISOString() })));
    },
    /** An owner says yes to what a plugin wants to do with one that the server supplies. One that was typed has to be typed again, because it opens only for what it was typed for. */
    async 'secrets.allow'(given) {
      const { need, by } = Object(given) as { need: Need; by: By };
      if (!isNeed(need) || !isBy_(by)) throw new Refusal('request', 'That can’t be allowed.');
      const file = supplied(need); if (file === null) throw new Refusal('typed', 'The server doesn’t supply this one, so it has to be entered.');
      if (file instanceof Buffer) file.fill(0);
      await inTurn(async client => { await alone(client, need); await allowIn(client, need, by); });
      return { digest: digestOf(need) };
    },
    /** Takes one, tries it and lets it count. Asked again with the same `turn`, it goes on from where it was, or says what came of it. One with a lower turn is refused. */
    async 'secrets.put'(given: { need: Need; typing: string; turn: number; sealed: string; to: string; epoch: number; shared: boolean; by: By }) {
      const { need, typing, turn, sealed, to, shared, by } = Object(given) as typeof given;
      if (!UUID.test(typing) || !isTurn(turn) || typeof shared !== 'boolean') throw new Refusal('request', 'That isn’t a sealed value.');
      const value = await received(Object(given));
      try {
        const key: Key = { plugin: need.plugin, name: need.name };
        if (supplied(key) !== null) throw new Refusal('file', 'The server supplies this one.');
        if (!isValue(value, need)) throw new Refusal('value', 'That can’t be a value for this.');
        const known = await inTurn(async client => {
          await alone(client, key);
          const { now, next } = await slots(client, key), last = await lastOf(client, key), digest = digestOf(need);
          if (turn < last) throw OLDER;
          if (turn === last) {
            const one = [next, now].find(s => s?.turn === turn);
            if (!one || one.digest !== digest) throw OLDER; // It isn’t the one that came then.
            return one.slot === 'next' && one.sealed ? null : one.state;
          }
          await keepTurn(client, key, turn); await allowIn(client, need, by); await note(client, key, 'typed', by);
          await client.query("DELETE FROM live.secrets WHERE plugin = $1 AND name = $2 AND slot = 'next'", [key.plugin, key.name]);
          await client.query("INSERT INTO live.secrets (plugin, name, slot, typing, turn, need, digest, sealed, sealed_for, shared, state, by, by_name) VALUES ($1, $2, 'next', $3, $4, $5, $6, $7, $8, $9, 'untried', $10, $11)", [key.plugin, key.name, typing, turn, need, digest, sealed, to, shared, by.id, by.name]);
          return null;
        });
        if (known) return { state: known };
        await at('typed');
        const state = await tried(key, need, value); await at('tried');
        const settled = await inTurn(client => settle(client, key, turn, state, by)); await at('changed');
        return { state: settled };
      } finally { value.fill(0); }
    },
    /**
     * Whether what someone typed is the one that is used here. It changes nothing, and it is on record. Whoever has the admin could guess with it, so only a
     * few wrong ones are looked at in an hour, whoever asks.
     */
    async 'secrets.same'(given: { need: Need; sealed: string; to: string; epoch: number; by: By }) {
      const { need, by } = Object(given) as typeof given, value = await received(Object(given));
      try {
        return await inTurn(async client => {
          await alone(client, need);
          const wrong = (await client.query("SELECT count(*)::int AS n FROM live.secret_record WHERE plugin = $1 AND name = $2 AND what = 'other' AND at > clock_timestamp() - interval '1 hour'", [need.plugin, need.name])).rows[0].n as number;
          if (wrong >= GUESSES) throw new Refusal('often', 'Too many wrong ones were compared with it in the last hour.');
          const file = supplied(need, need), { now } = file === null ? await slots(client, need) : {};
          if (file === 'unusable' || !file && now?.digest !== digestOf(need)) throw new Refusal('missing', 'There is none to compare it with.');
          const used = file ?? await opened(now!.need, now!.sealed, now!.sealed_for), sum = (of: Buffer) => createHash('sha256').update(of).digest();
          const is = timingSafeEqual(sum(used), sum(value)); used.fill(0);
          await note(client, need, is ? 'same' : 'other', by);
          return { is, typing: now?.typing ?? null };
        });
      } finally { value.fill(0); }
    },
    /** Asks the service again: about a newer one that waits for that, or about the one that is used. */
    async 'secrets.try'(given) {
      const { plugin, name, by } = Object(given) as Key & { by: By }, key = { plugin, name };
      if (!isKey(key) || !isBy_(by)) throw new Refusal('request', 'That can’t be tried.');
      const { allowed, now, next } = await inTurn(async client => ({ allowed: await allowedOf(client, key), ...await slots(client, key) })), file = supplied(key, allowed?.need), one = next?.sealed ? next : now, need = file ? allowed?.need : one?.need;
      if (file === 'unusable') throw new Refusal('missing', 'What the server supplies can’t be used.');
      if (!need?.call?.try) throw new Refusal('missing', 'There is nothing to try.');
      const value = file ?? await opened(need, one!.sealed, one!.sealed_for);
      try {
        const state = await tried(key, need, value);
        return { state: await inTurn(async client => {
          if (!file && one!.slot === 'next') return settle(client, key, one!.turn, state, by);
          await alone(client, key); await note(client, key, state, by);
          if (!file && state !== 'untried') await client.query("UPDATE live.secrets SET state = $3 WHERE plugin = $1 AND name = $2 AND slot = 'now' AND turn = $4", [plugin, name, state, one!.turn]);
          return state;
        }) };
      } finally { value.fill(0); }
    },
    /** At once, with one that waits and one that is still believed. Its turn is kept, so no earlier one comes back. */
    async 'secrets.remove'(given) {
      const { plugin, name, turn, by } = Object(given) as Key & { turn: number; by: By }, key = { plugin, name };
      if (!isKey(key) || !isTurn(turn) || !isBy_(by)) throw new Refusal('request', 'That can’t be removed.');
      return inTurn(async client => {
        await alone(client, key);
        const last = await lastOf(client, key);
        if (turn < last) throw OLDER;
        if (turn === last) return { removed: false }; // It was done, and the answer got lost.
        await keepTurn(client, key, turn);
        const { rowCount } = await client.query('DELETE FROM live.secrets WHERE plugin = $1 AND name = $2', [plugin, name]);
        if (rowCount) await note(client, key, 'removed', by); else if (supplied(key) !== null) throw new Refusal('file', 'The server supplies this one.');
        return { removed: Boolean(rowCount) };
      });
    },
  };

  /** Inside the transaction that takes a policy: what is on now. */
  async function connect(client: PoolClient, number: number, connections: Connections) {
    // Without any, whatever is there belongs to an older policy and counts for nothing.
    if (Object.keys(connections).length) await client.query('INSERT INTO live.connections (number, connections) VALUES ($1, $2) ON CONFLICT (single) DO UPDATE SET number = excluded.number, connections = excluded.connections', [number, connections]);
  }

  /**
   * For publishing, before a switch: which of what a release needs isn’t here. It can go out without those in `may`, and not without those in `must`.
   * Whether a connection is on is a person’s choice and not asked.
   */
  async function lacks(needs: Need[]): Promise<{ must: Key[]; may: Key[] }> {
    const { print } = await own(), must: Key[] = [], may: Key[] = [];
    await inTurn(async client => {
      const told = (await client.query('SELECT connections FROM live.connections')).rows[0]?.connections as Connections | undefined;
      for (const need of needs) {
        const { plugin, name } = need, digest = digestOf(need), file = supplied(need, need), { now } = await slots(client, need), on = told && Object.hasOwn(told, plugin) ? told[plugin] : undefined;
        if (!(file instanceof Buffer ? (await allowedOf(client, need))?.digest === digest : file === null && now?.sealed_for === print && now.digest === digest && (!on || now.shared === (on.as === 'same')))) (need.optional ? may : must).push({ plugin, name });
        if (file instanceof Buffer) file.fill(0);
      }
    });
    return { must, may };
  }

  void own().catch(error => tell(`${stage}: its own key for secrets isn’t there (${error.message})`));
  // What a service signed with the one before is believed for a while, and then nothing of that one stays, also if nobody looks.
  const sweep = setInterval(() => { void inTurn(client => client.query("DELETE FROM live.secrets WHERE slot = 'before' AND until <= clock_timestamp()")).catch(() => {}); }, 600_000); sweep.unref();
  return { calls, gate, connect, lacks, stop: () => clearInterval(sweep) };
}
export type Gate = ReturnType<typeof secretsOf>['gate'];

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isTurn = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const isKey = (v: unknown): v is Key => { const { plugin, name } = Object(v) as Partial<Key>; return typeof plugin === 'string' && ID.test(plugin) && typeof name === 'string' && ID.test(name); };
const isBy_ = (v: unknown): v is By => { const { id, name } = Object(v) as Partial<By>; return typeof id === 'string' && id !== '' && id.length <= 200 && typeof name === 'string' && name.length <= 200; };
/** Long enough that it isn’t in an answer by chance, on one line, and something that fits where it goes. */
function isValue(value: Buffer, need?: Need): boolean {
  if (value.length < SHORTEST || value.length > LONGEST) return false;
  const text = value.toString(), as = need?.call?.as;
  return Buffer.from(text).equals(value) && text.trim() === text && !/\p{Cc}/u.test(text) && (!as || typeof as === 'object' && 'basic' in as || /^[\x21-\x7e]+$/.test(text));
}
