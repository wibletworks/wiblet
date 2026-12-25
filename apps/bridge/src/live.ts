import { mkdirSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server as Http } from 'node:http';
import { connect } from 'node:net';
import { dirname } from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { isFrom, MOST, proof, proves, Refusal, signed, SIGNATURE, type Answer, type Ask } from '../../../internal/bridge/link.ts';
import { ageOf, instant, moments, type Clock, type Instant } from './clock.ts';
import { newSelf, reachFile, selfFile, tokenFile, type Reach, type Self, type Stage } from './folder.ts';

// The live side of one stage. It holds what visitors do. It answers the admin it is paired with, and nobody else yet.

/** What the admin says visitors may do, for `fresh` seconds from the moment it was told. Nothing can be open yet. */
export interface Policy { number: number; fresh: number; open: Record<string, never> }
export type State =
  | 'ready'
  /** The database can’t be reached just now. */
  | 'away'
  /** The database isn’t the one that was here. Nothing opens until a person has decided. */
  | 'lost'
  /** Keeper hasn’t made it yet. */
  | 'new';
export interface Status { speaks: 1; stage: Stage; epoch: number; name: string | null; state: State; why: string; /** The highest number of a policy it has seen. */ policy: number; open: boolean }

interface Options { clock?: Clock; tell?: (words: string) => void }

export async function runLive(stage: Stage, folder: string, link: string, { clock = instant, tell = console.log }: Options = {}) {
  const self = (): Self => selfFile.first(folder, () => newSelf(stage));
  if (self().stage !== stage) throw new Error(`${folder} belongs to ${self().stage}`);
  const times = moments(clock);

  let pool: { reach: string; is: Pool } | null = null;
  /** With the password as it is now: Keeper may have set another. */
  const database = (reach: Reach): Pool => {
    const about = JSON.stringify(reach);
    if (pool?.reach !== about) {
      void pool?.is.end();
      const is = new Pool({ host: reach.host, port: reach.port, database: reach.database, user: reach.user, password: reach.password, max: 10, connectionTimeoutMillis: 3000 });
      is.on('error', () => {});
      pool = { reach: about, is };
    }
    return pool.is;
  };
  async function look(): Promise<{ state: State; why: string; reach: Reach | null }> {
    const reach = reachFile.read(folder);
    if (!reach?.established) return { state: 'new', why: 'its database isn’t made yet', reach };
    try {
      const { rows } = await database(reach).query('SELECT name FROM live.bridge');
      return rows[0]?.name === reach.name ? { state: 'ready', why: '', reach } : { state: 'lost', why: 'another database is in its place', reach };
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      // No such database, login or table, or another password: something else answers there. Anything else is a database that can't be reached.
      return ['3D000', '28P01', '28000', '42P01', '3F000'].includes(code) ? { state: 'lost', why: 'its database is gone', reach } : { state: 'away', why: `its database doesn’t answer (${code || (error as Error).message})`, reach };
    }
  }
  async function inTurn<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
    const { state, why, reach } = await look();
    if (state !== 'ready') throw new Refusal(state, why);
    const client = await database(reach!).connect(); let broken = true;
    try {
      await client.query('BEGIN'); const done = await run(client);
      if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('the transaction did not commit');
      broken = false; return done;
    } finally { client.release(broken); }
  }
  /** The policy that counts now, or null. Asked inside the transaction that rests on it. */
  async function policyIn(client: PoolClient): Promise<{ number: number; open: Policy['open']; age: number; fresh: boolean } | null> {
    const row = (await client.query('SELECT number, fresh, wall, up, boot, open FROM live.policy')).rows[0];
    if (!row) return null;
    const age = ageOf({ wall: Number(row.wall), up: Number(row.up), boot: row.boot }, clock());
    return { number: Number(row.number), open: row.open, age, fresh: age <= row.fresh * 1000 };
  }

  const calls: { [call: string]: (given: any, moment: Instant) => Promise<unknown> } = {
    async status(): Promise<Status> {
      const { epoch } = self(), { state, why, reach } = await look();
      const policy = state === 'ready' ? await inTurn(policyIn) : null;
      return { speaks: 1, stage, epoch, name: reach?.established ? reach.name : null, state, why, policy: policy?.number ?? 0, open: policy?.fresh ?? false };
    },
    async 'policy.publish'({ number, fresh, open }: Policy, { wall, up, boot }) {
      if (!Number.isSafeInteger(number) || number < 1 || !Number.isInteger(fresh) || fresh < 1 || fresh > 300 || Object(open) !== open || Object.keys(open).length) throw new Refusal('policy', 'That isn’t a policy this Bridge can go by.');
      return inTurn(async client => {
        const { rowCount } = await client.query(`INSERT INTO live.policy (number, fresh, wall, up, boot, open) VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (single) DO UPDATE SET number = excluded.number, fresh = excluded.fresh, wall = excluded.wall, up = excluded.up, boot = excluded.boot, open = excluded.open WHERE live.policy.number < excluded.number`, [number, fresh, wall, up, boot, open]);
        if (!rowCount) throw new Refusal('older', 'It has a newer policy already.');
        return { number };
      });
    },
  };

  const answered = (text: string, status = 200) => ({ status, text, signature: signed(self().key, 'answer', text) });
  async function ask(text: string, signature: unknown) {
    const { admin, epoch } = self();
    // Before anything in it is looked at. A stranger learns only that this isn't for them.
    if (!admin || !isFrom(admin, 'ask', text, signature)) return { status: 403, text: '{}' };
    const { once, call, given, moment, ...rest } = JSON.parse(text) as Ask;
    const say = (answer: { value: unknown } | { refused: string; says: string }) => answered(JSON.stringify({ format: 1, once, moment: times.give(), ...answer } satisfies Answer));
    if (rest.format !== 1 || rest.stage !== stage || rest.epoch !== epoch || typeof once !== 'string') return say({ refused: 'pairing', says: 'That was for another pairing.' });
    const then = typeof moment === 'string' ? times.take(moment, once) : null;
    if (!then) return say({ refused: 'moment', says: 'That is too old.' });
    tokenFile.drop(folder); // Whoever signs has the pairing, so nobody needs the token again.
    if (!Object.hasOwn(calls, call)) return say({ refused: 'unknown', says: `This Bridge doesn’t know ${call}.` });
    try { return say({ value: await calls[call]!(given, then) }); } catch (error) {
      if (error instanceof Refusal) return say({ refused: error.refused, says: error.message });
      tell(`${stage}: ${call} failed (${String((error as { code?: string }).code ?? (error as Error).message).slice(0, 80)})`);
      return say({ refused: 'failed', says: 'It couldn’t be done. It isn’t certain that nothing of it was.' });
    }
  }
  /** Whoever has the token of this start becomes the admin. The same one may ask again, because the answer can get lost. */
  async function pair(text: string) {
    const { admin, proof: given } = JSON.parse(text) as { admin?: unknown; proof?: unknown }, token = tokenFile.read(folder)?.token, me = self();
    if (!token || typeof admin !== 'string' || !proves(given, proof(token, 'admin', { stage, admin })) || (me.admin && me.admin !== admin)) return { status: 403, text: '{}' };
    const { state, reach } = await look();
    if (state !== 'ready') return { status: 503, text: '{}' };
    if (!me.admin) selfFile.keep(folder, { ...me, admin }, true);
    const said = { stage, bridge: me.key.public, epoch: me.epoch, name: reach!.name };
    return { status: 200, text: JSON.stringify({ ...said, proof: proof(token, 'bridge', { ...said, admin }) }) };
  }

  const paths: { [path: string]: (text: string, signature: unknown) => Promise<{ status: number; text: string; signature?: string }> } = { '/ask': ask, '/pair': pair };
  const server = await listenIn(link, async (path, text, signature) => Object.hasOwn(paths, path) ? paths[path]!(text, signature) : { status: 404, text: '{}' }, error => tell(`${stage}: ${String((error as { code?: string }).code ?? (error as Error).message).slice(0, 80)}`));
  return { look, async stop() { await new Promise<void>(done => { server.close(() => done()); server.closeAllConnections(); }); await pool?.is.end(); } };
}

/** Another one answers there already. */
export class Taken extends Error {}
const answers = (socket: string) => new Promise<boolean>(ok => { const c = connect(socket, () => { c.destroy(); ok(true); }).on('error', () => ok(false)); });
/** At a socket in a folder that only this account can open. What an earlier one left there is taken away, but not from one that still runs. */
async function listenIn(socket: string, answer: (path: string, text: string, signature: unknown) => Promise<{ status: number; text: string; signature?: string }>, failed: (error: unknown) => void): Promise<Http> {
  const server = createServer((req, res) => {
    void (async () => {
      const text = await whole(req);
      const said = req.method !== 'POST' ? { status: 405, text: '{}' } : text === null ? { status: 413, text: '{}' } : await answer(req.url!, text, req.headers[SIGNATURE]);
      res.writeHead(said.status, { 'content-type': 'application/json', ...(said.signature ? { [SIGNATURE]: said.signature } : {}) }).end(said.text);
    })().catch(error => { failed(error); if (res.headersSent) res.destroy(); else res.writeHead(400).end('{}'); });
  });
  server.requestTimeout = 10_000;
  if (await answers(socket)) throw new Taken(`${socket} is taken`);
  mkdirSync(dirname(socket), { recursive: true, mode: 0o700 }); rmSync(socket, { force: true });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(socket, ok); });
  return server;
}
async function whole(req: IncomingMessage): Promise<string | null> {
  const parts: Buffer[] = []; let size = 0;
  for await (const part of req) if ((size += part.length) <= MOST) parts.push(part);
  return size > MOST ? null : Buffer.concat(parts).toString();
}
