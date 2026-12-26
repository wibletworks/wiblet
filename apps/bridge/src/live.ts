import { testIntake, type InstalledIntake } from './installed-visitor.ts';
import { chmodSync, lstatSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server as Http } from 'node:http';
import { connect } from 'node:net';
import { dirname, isAbsolute, resolve } from 'node:path';
import { mountedOwner, type StageOwner } from '../../../tools/plugin-sdk/owner-mount.mts';
import { bindDispatch } from '../../../tools/plugin-sdk/dispatch-owner.mts';
import { decideOff, ownerCall } from './off-owner.ts';
import type { ordinaryStage } from './ordinary/host.ts';
import { routeOff } from '../../../tools/plugin-sdk/off-dispatch.mts';
import { receivePluginOff } from './stage-plugin.ts';
import { Pool, type PoolClient } from 'pg';
import { HURRY, isFrom, MOST, proof, proves, Refusal, signed, SIGNATURE, type Answer, type Ask } from '../../../internal/bridge/link.ts';
import { ageOf, instant, moments, type Clock, type Instant } from './clock.ts';
import { FORM } from '../../../internal/bridge/visit.ts';
import type { Acts, Open } from './acts.ts';
import { newSelf, reachFile, selfFile, tokenFile, type Reach, type Self, type Stage } from './folder.ts';
import { secretsOf, type Step } from './secrets.ts';
import type { Way } from './gate.ts';
import { areConnections, type Connections } from '../../../internal/bridge/need.ts';
import {confirmTestPolicy} from './test-forms-policy.ts';
import { visits, type Moment } from './visits.ts';

// The live side of one stage. It holds what visitors do. It answers the admin it is paired with at one socket, and that stage’s pages at another.

/** What the admin says visitors may do, for `fresh` seconds from the moment it was told: which forms are open, each by its name. */
export interface Policy { number: number; fresh: number; open: { [form: string]: Open }; /** Which connections to a service are on. Left out, none is. */ connections?: Connections }
export type State =
  | 'ready'
  /** The database can’t be reached just now. */
  | 'away'
  /** The database isn’t the one that was here. Nothing opens until a person has decided. */
  | 'lost'
  /** Keeper hasn’t made it yet. */
  | 'new';
export interface Status { speaks: 1; stage: Stage; epoch: number; name: string | null; state: State; why: string; /** The highest number of a policy it has seen. */ policy: number; open: boolean }

interface Options {
  clock?: Clock; tell?: (words: string) => void;
  /** Where this stage’s pages ask. Without it nobody can send anything. */
  visitors?: string;
  /** What forms can lead to. */
  acts?: Acts;
  owner?: StageOwner;
  testForms?: InstalledIntake;
  /** Ordinary plugins on Test: docs/plugins/ordinary-workflow.md. On another stage it isn't answered. */
  ordinary?: Pick<ReturnType<typeof ordinaryStage>, 'calls'>;
  at?: (moment: Moment | Step) => Promise<void> | void;
  /** The folder where the server supplies secrets as files. */
  files?: string | undefined;
  /** How far a request with a secret may go. For tests. */
  way?: Way;
}

export async function runLive(stage: Stage, folder: string, link: string, { clock = instant, tell = console.log, visitors, acts = {}, owner, testForms, ordinary, at, files, way }: Options = {}) {
  if (testForms && (stage !== 'test' || !visitors || testForms.binding.stage !== stage ||
      Object.hasOwn(acts,'forms.send'))) throw Error('Expected a single private Test Forms intake');
  if (owner && (stage !== 'test' || visitors || testForms || Object.keys(acts).length))
    throw Error('Expected a private Test installation listener');
  const mounted=owner && mountedOwner(owner);
  const off=mounted?.off, decisions=mounted?.decisions;
  const self = (): Self => selfFile.first(folder, () => newSelf(stage));
  if (self().stage !== stage) throw new Error(`${folder} belongs to ${self().stage}`);
  const times = moments(clock);

  /** For the admin alone, and for everything that visitors do. So however many of those there are, a word that closes a form gets in. */
  type Way = 'admin' | 'visitors';
  let pool: { reach: string; is: { [way in Way]: Pool } } | null = null;
  /** With the password as it is now: Keeper may have set another. */
  const database = (reach: Reach, way: Way): Pool => {
    const about = JSON.stringify(reach);
    if (pool?.reach !== about) {
      void done();
      const some = (max: number) => new Pool({ host: reach.host, port: reach.port, database: reach.database, user: reach.user, password: reach.password, max, connectionTimeoutMillis: 3000 }).on('error', () => {});
      pool = { reach: about, is: { admin: some(2), visitors: some(10) } };
    }
    return pool.is[way];
  };
  const done = async () => { await Promise.all(Object.values(pool?.is ?? {}).map(is => is.end())); };
  async function look(way: Way = 'admin'): Promise<{ state: State; why: string; reach: Reach | null }> {
    const reach = reachFile.read(folder);
    if (reach && (reach.stage !== stage || reach.database !== `wiblet_${stage}` || reach.user !== `wiblet_${stage}_live`)) return { state: 'lost', why: 'another stage’s login is in its place', reach };
    if (!reach?.established) return { state: 'new', why: 'its database isn’t made yet', reach };
    try {
      const { rows } = await database(reach, way).query('SELECT name, stage FROM live.bridge');
      return rows[0]?.name === reach.name && rows[0]?.stage === stage ? { state: 'ready', why: '', reach } : { state: 'lost', why: 'another database is in its place', reach };
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      // No such database, login or table, or another password: something else answers there. Anything else is a database that can't be reached.
      return ['3D000', '28P01', '28000', '42P01', '3F000'].includes(code) ? { state: 'lost', why: 'its database is gone', reach } : { state: 'away', why: `its database doesn’t answer (${code || (error as Error).message})`, reach };
    }
  }
  async function inTurn<T>(run: (client: PoolClient) => Promise<T>, way: Way = 'admin'): Promise<T> {
    const { state, why, reach } = await look(way);
    if (state !== 'ready') throw new Refusal(state, why);
    const client = await database(reach!, way).connect(); let broken = true;
    try {
      await client.query('BEGIN'); const got = await run(client);
      if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('the transaction did not commit');
      broken = false; return got;
    } finally { client.release(broken); }
  }
  /** The policy that counts now, or null. Asked inside the transaction that rests on it. */
  async function policyIn(client: PoolClient, held = false): Promise<{ number: number; open: Policy['open']; age: () => number; seconds: number } | null> {
    // Held, a newer one waits until this is over. So nothing is taken any more once the admin has heard that it arrived. Not the row’s own lock: those who
    // share that let each other in past whoever waits to change it, so a crowd could keep a form open. Here everyone waits in line. Read after that, not with it.
    if (held) await client.query(`SELECT pg_advisory_xact_lock_shared(${POLICY})`);
    const row = (await client.query('SELECT number, fresh, wall, up, boot, open FROM live.policy')).rows[0];
    if (!row) return null;
    const age = () => ageOf({ wall: Number(row.wall), up: Number(row.up), boot: row.boot }, clock());
    return { number: Number(row.number), open: row.open, age, seconds: row.fresh };
  }

  const secrets = secretsOf({ stage, folder, epoch: () => self().epoch, inTurn, inLine: run => inTurn(run, 'visitors'), policyIn: client => policyIn(client, true), tell, files, way, at });
  const calls: { [call: string]: (given: any, moment: Instant) => Promise<unknown> } = {
    ...secrets.calls,
    ...(stage === 'test' ? ordinary?.calls : {}),
    async status(): Promise<Status> {
      const { epoch } = self(), { state, why, reach } = await look();
      const policy = state === 'ready' ? await inTurn(client => policyIn(client)) : null;
      return { speaks: 1, stage, epoch, name: reach?.established ? reach.name : null, state, why, policy: policy?.number ?? 0, open: policy !== null && policy.age() <= policy.seconds * 1000 };
    },
    async 'policy.confirmTestForms'(input:Policy,moment){
      const pinned=testForms?.binding.policy??off?.review.policy;
      if(stage!=='test'||!pinned)throw new Refusal('policy','No supervised Test policy.');
      return inTurn(async client=>{
        await client.query(`SELECT pg_advisory_xact_lock(${POLICY})`);
        return confirmTestPolicy(client,pinned,input,moment,clock);
      });
    },
    async 'policy.publish'({ number, fresh, open, connections = {} }: Policy, { wall, up, boot }) {
      if (!Number.isSafeInteger(number) || number < 1 || !Number.isInteger(fresh) || fresh < 1 || fresh > 300 || Object(open) !== open || Array.isArray(open) || !Object.entries(open).every(opens) || !areConnections(connections)) throw new Refusal('policy', 'That isn’t a policy this Bridge can go by.');
      return inTurn(async client => {
        await client.query(`SELECT pg_advisory_xact_lock(${POLICY})`);
        const { rowCount } = await client.query(`INSERT INTO live.policy (number, fresh, wall, up, boot, open) VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (single) DO UPDATE SET number = excluded.number, fresh = excluded.fresh, wall = excluded.wall, up = excluded.up, boot = excluded.boot, open = excluded.open WHERE live.policy.number < excluded.number`, [number, fresh, wall, up, boot, open]);
        if (!rowCount) throw new Refusal('older', 'It has a newer policy already.');
        await secrets.connect(client, number, connections);
        return { number };
      });
    },
  };

  const taking = visits({ acts, secret: self().key.private, inTurn: run => inTurn(run, 'visitors'), policyIn: client => policyIn(client, true), at });
  const approved = testForms && structuredClone(testForms.binding);
  const forms = testForms && approved && visits({
    acts:testIntake(testForms), secret:self().key.private, at,
    policyIn:async db => {
      const current=await policyIn(db,true);
      return current?.number===approved.policy ? current : null;
    },
    async inTurn(work) {
      const paired=()=>{
        const local=self(), reach=reachFile.read(folder);
        if (local.stage!=='test' || local.epoch!==approved.epoch || local.key.public!==approved.bridge ||
            local.admin!==approved.admin || !reach?.established || reach.stage!=='test' ||
            reach.name!==approved.database || reach.database!=='wiblet_test') throw Error('Forms pairing changed');
      };
      paired();
      const db=await testForms.connect();
      const execute=async (current:()=>Promise<void>)=>{
        await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        await db.query("SET LOCAL search_path=pg_catalog,pg_temp");
        await db.query("SET LOCAL lock_timeout='3s'");
        await db.query("SET LOCAL transaction_timeout='8s'");
        const result=await work(db);
        await current();
        paired();
        if ((await db.query('COMMIT')).command!=='COMMIT') throw Error('Forms commit unavailable');
        return result;
      };
      try {return await (testForms.noticeTurn ? testForms.noticeTurn(db,execute) : execute(async()=>{}));}
      finally { db.release(true); }
    },
  });
  /** For the pages of this stage, which alone have this socket. No signature, because nobody else is in the folder. */
  const front: typeof paths = {
    '/take': async text => {
      const body=JSON.parse(text);
      const target=forms && (body?.form==='enquiry' || body?.form==='question') ? forms : taking;
      return said(await target.take(body).catch(target===forms ? () => ({is:'away' as const}) : unlessAway({is:'away'})));
    },
    '/received': async text => said(await taking.received(JSON.parse(text)).catch(unlessAway(undefined))),
  };
  const said = (value: unknown) => value === undefined ? { status: 503, text: '{}' } : { status: 200, text: JSON.stringify(value) };
  const unlessAway = <T>(instead: T) => (error: unknown): T => { if (!(error instanceof Refusal)) tell(`${stage}: something couldn’t be taken (${String((error as { code?: string }).code ?? (error as Error).message).slice(0, 80)})`); return instead; };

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
    if (call === ownerCall) {
      try {
        if (stage!=='test' || !off || !decisions) throw Error();
        const value=await inTurn(async client=>{
          const policy=await policyIn(client,true);
          const ready=async()=>{
            const local=selfFile.read(folder), reach=reachFile.read(folder), r=off.review;
            const age=policy?.age() ?? NaN;
            if (!policy || policy.number!==r.policy || !Number.isSafeInteger(policy.seconds) || policy.seconds<=0 ||
                !Number.isFinite(age) || age<0 || age>policy.seconds*1000 ||
                !local || local.stage!==stage || local.epoch!==epoch || local.admin!==admin ||
                r.epoch!==epoch || r.admin!==admin || r.bridge!==local.key.public ||
                !reach?.established || reach.name!==r.database || reach.stage!==stage) return false;
            const {rows}=await client.query('SELECT name, stage FROM live.bridge');
            return rows.length===1 && rows[0].stage===stage && rows[0].name===r.database;
          };
          return decideOff(off,decisions,given,ready);
        });
        return say({value});
      } catch { return say({refused:'package',says:'Decision unavailable.'}); }
    }
    if (call === 'plugins.installOff' || call === 'plugin.off.exchange.v1') {
      try {
        let active: PoolClient | undefined;
        const runtime = stage === 'test' && off ? bindDispatch(off, {
          folder, write: receivePluginOff,
          async ready() {
            if (!active) return false;
            const { rows } = await active.query('SELECT name, stage FROM live.bridge');
            return rows.length === 1 && rows[0].stage === stage && rows[0].name === off.review.database;
          },
          withPolicy: run => inTurn(async client => {
            const policy = await policyIn(client, true);
            if (!policy) throw new Error('No policy');
            active = client;
            try { await run(policy); } finally { active = undefined; }
          }),
        }) : undefined;
        const routed = routeOff(runtime, call, text, signature);
        if (!routed) throw new Error('Dispatch unavailable');
        return say({ value: await routed });
      } catch { return say({ refused: 'package', says: 'Installation unavailable.' }); }
    }
    if (typeof call !== 'string' || !Object.hasOwn(calls, call)) return say({ refused: 'unknown', says: `This Bridge doesn’t know ${call}.` });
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
  const listen = (socket: string, to: typeof paths) => listenIn(socket, async (path, text, signature) => Object.hasOwn(to, path) ? to[path]!(text, signature) : { status: 404, text: '{}' }, error => tell(`${stage}: ${String((error as { code?: string }).code ?? (error as Error).message).slice(0, 80)}`), Boolean(owner || testForms));
  const stop = await startListeners([
    () => listen(link, paths), ...(visitors ? [() => listen(visitors, front)] : []),
  ], async () => { mounted?.close(); await secrets.stop(); }, done);
  return { look, gate: secrets.gate, lacks: secrets.lacks, stop };
}

// The second socket may already belong to another process. Only close listeners we opened.
export async function startListeners(open: (() => Promise<Http>)[], stopSecrets: () => Promise<void>, done: () => Promise<void>) {
  const servers: Http[] = [];
  let stopping: Promise<void> | undefined;
  async function shutdown() {
    const initialized = stopSecrets();
    try {
      await Promise.all(servers.map(server => new Promise<void>(resolve => {
        const forced = setTimeout(() => server.closeAllConnections(), 3000).unref();
        server.close(() => { clearTimeout(forced); resolve(); });
        server.closeIdleConnections();
      })));
      await initialized;
    } finally { await done(); }
  }
  const stop = () => stopping ??= shutdown();
  try {
    for (const listen of open) servers.push(await listen());
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}

/** The number of the lock on the policy. Any other lock of this program needs another. */
const POLICY = 1;
const opens = ([form, rule]: [string, unknown]) => {
  const { to, low = 0, ...rest } = Object(rule) as Open;
  return FORM.test(form) && typeof to === 'string' && to !== '' && Number.isInteger(low) && low >= 0 && low <= 7 * 86_400 && !Object.keys(rest).length;
};

/** Another one answers there already. */
export class Taken extends Error {}
const answers = (socket: string) => new Promise<boolean>(ok => { const c = connect(socket, () => { c.destroy(); ok(true); }).on('error', () => ok(false)); });
/** At a socket in a folder that only this account can open. What an earlier one left there is taken away, but not from one that still runs. */
async function listenIn(socket: string, answer: (path: string, text: string, signature: unknown) => Promise<{ status: number; text: string; signature?: string }>, failed: (error: unknown) => void, restricted=false): Promise<Http> {
  const server = createServer(HURRY, (req, res) => {
    void (async () => {
      const text = await whole(req);
      const said = req.method !== 'POST' ? { status: 405, text: '{}' } : text === null ? { status: 413, text: '{}' } : await answer(req.url!, text, req.headers[SIGNATURE]);
      res.writeHead(said.status, { 'content-type': 'application/json', ...(said.signature ? { [SIGNATURE]: said.signature } : {}) }).end(said.text);
    })().catch(error => { failed(error); if (res.headersSent) res.destroy(); else res.writeHead(400).end('{}'); });
  });
  const check=restricted ? privateSocket(socket) : undefined;
  if (!check) {
    if (await answers(socket)) throw new Taken(`${socket} is taken`);
    mkdirSync(dirname(socket), { recursive: true, mode: 0o700 }); rmSync(socket, { force: true });
  }
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(socket, ok); });
  try { check?.(); }
  catch (error) { await new Promise<void>(done=>server.close(()=>done())); throw error; }
  return server;
}
async function whole(req: IncomingMessage): Promise<string | null> {
  const parts: Buffer[] = []; let size = 0;
  for await (const part of req) if ((size += part.length) <= MOST) parts.push(part);
  return size > MOST ? null : Buffer.concat(parts).toString();
}

// Keeper has already allocated this directory. Never remove a prior socket,
// follow an alias or relax permissions in the supervised Test path.
export function privateSocket(path:string) {
  const folder=dirname(path), uid=process.getuid?.();
  const refusal=()=>new Error('Expected an unused private Test socket');
  const directory=()=>{
    const st=lstatSync(folder);
    if(!isAbsolute(path)||resolve(path)!==path||realpathSync(folder)!==folder||
       !st.isDirectory()||st.uid!==uid||(st.mode&0o7777)!==0o700)throw refusal();
    return st;
  };
  const before=directory();
  if(lstatSync(path,{throwIfNoEntry:false}))throw refusal();
  return ()=>{
    const after=directory(), socket=lstatSync(path);
    if(before.dev!==after.dev||before.ino!==after.ino||!socket.isSocket()||
       socket.uid!==uid||socket.nlink!==1)throw refusal();
    chmodSync(path,0o600);
    const sealed=lstatSync(path);
    if(sealed.ino!==socket.ino||sealed.dev!==socket.dev||!sealed.isSocket()||
       sealed.uid!==uid||sealed.nlink!==1||(sealed.mode&0o7777)!==0o600)throw refusal();
  };
}
