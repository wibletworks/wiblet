// Unmounted Test-only sender. The runtime owns the authenticated admission and
// private socket. Only status may negotiate a moment. Never retry a mutation.
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { peerFile, reachFile, selfFile } from '../../apps/bridge/src/folder.ts';
import { isFrom, MOST, newOnce, post, SIGNATURE, signed } from '../../internal/bridge/link.ts';
import { reopenOff } from '../../internal/plugin/store.mts';
import type { Value } from '../../internal/persistence/gateway.ts';
import type { Admission } from './management.mts';
import { inspectionFingerprint, type Review } from './paired-off.mts';
import { stageExchange } from './stage-receipt.mts';

type StageArgs = Parameters<typeof stageExchange>;
type Approval = { action: 'install-off'; stage: 'test'; pin: Review['pin']; job: string; fingerprint: string };
type Sender = {
  auth: Admission; socket: string; folder: string; store: string; review: Review; job: string;
  // Independent explicit owner decision, read and held on the session transaction.
  approved(value: Value, session: string, owner: string): Promise<Approval | undefined>;
};
type Stage = {
  host: StageArgs[0]; connect: StageArgs[1]; original: StageArgs[3]; review: Review; folder: string;
  ready(): Promise<boolean>;
};
type Envelope = { text: string; signature: string };
type Message = { mode: 'reserve' | 'confirm'; fingerprint: string; job: string;
  once: string; moment: string; positions: number[]; signature: string; answer?: Envelope };
const control = 'plugin.off.exchange.v1';
const ack = (m: Message) => ({ mode: m.mode, fingerprint: m.fingerprint, job: m.job, once: m.once,
  digest: createHash('sha256').update(JSON.stringify(m)).digest('hex') });
function check(ok: unknown): asserts ok { if (!ok) throw Error('Unavailable'); }

function install(r: Review, files: ReadonlyMap<string, Uint8Array>, order: number[], once: string, moment: string) {
  const paths = [...files.keys()].sort();
  check(order.length === paths.length && order.length <= 256 && new Set(order).size === paths.length);
  const pairs = order.map(i => {
    const path = paths[i];
    check(Number.isInteger(i) && path);
    return [path, Buffer.from(files.get(path)!).toString('base64')];
  });
  const { id, publisher, version, digest } = r.pin;
  const given = { stage: 'test', action: 'install-off', owner: r.owner,
    pin: { id, publisher, version, digest }, files: pairs };
  const text = JSON.stringify({ format: 1, stage: 'test', epoch: r.epoch, moment, once, call: 'plugins.installOff', given });
  check(Buffer.byteLength(text) <= MOST - 4096);
  return text;
}

// Only install in the paired, signature- and freshness-checked Bridge call
// table. The control request cannot supply a store, package, key or job source.
export function exchangeReceiver(stage: Stage) {
  return { [control]: async (input: unknown) => {
    try {
      const m = structuredClone(input) as Message;
      const r = structuredClone(stage.review);
      const { mode, once, moment, signature, positions, fingerprint, job } = m;
      check((mode === 'reserve' || mode === 'confirm') && Array.isArray(positions) &&
        same(m, { mode, once, moment, signature, positions, fingerprint, job,
          ...(mode === 'confirm' ? { answer: m.answer } : {}) }) &&
        fingerprint === inspectionFingerprint(r) && job === stage.original.job);
      const current = async () => {
        check(await stage.ready() === true);
        const self = selfFile.read(stage.folder), reach = reachFile.read(stage.folder);
        check(self?.stage === 'test' && self.admin === r.admin && self.key.public === r.bridge &&
          self.epoch === r.epoch && reach?.established === true && reach.stage === 'test' &&
          reach.name === r.database && reach.database === 'wiblet_test' &&
          fingerprint === inspectionFingerprint(stage.review) && job === stage.original.job);
      };
      await current();
      const captures = stage.original.input.captures.filter(c => c.id === r.pin.id && c.sourcePin === r.sourcePin);
      check(captures.length === 1);
      const ask = { text: install(r, captures[0]!.files, positions, once, moment), signature };
      check(await stageExchange(stage.host, stage.connect, stage.review, stage.original,
        mode === 'reserve' ? { mode, ask } : { mode, ask, answer: m.answer! }));
      await current();
      return ack(m);
    } catch { return null; }
  }};
}

export async function sendReviewedOff(host: Sender) {
  let attempted = false;
  try {
    const { auth, socket, folder, store, job } = host;
    const r = structuredClone(host.review), fingerprint = inspectionFingerprint(r);
    const session = structuredClone(await auth.current());
    check(session?.actor === r.owner && await auth.site() === r.site && isAbsolute(socket));
    const peer = peerFile.read(folder);
    check(peer?.stage === 'test' && peer.name === r.database && peer.epoch === r.epoch &&
      peer.bridge === r.bridge && peer.key.public === r.admin);
    return await auth.held(session).transact(async value => {
      check(!attempted); // Never replay a mutation on transaction callback retry.
      const authorize = async () => {
        check(await value('SELECT installation.off_pending($1,$2,$3,$4)',
          [session.id, session.actor, r.site, r.request]) === r.installation);
        check(same(await host.approved(value, session.id, r.owner),
          { action: 'install-off', stage: 'test', pin: r.pin, job, fingerprint }));
        check(host.socket === socket && host.folder === folder && host.store === store && host.job === job &&
          same(peerFile.read(folder), peer) && inspectionFingerprint(host.review) === fingerprint);
      };
      await authorize();
      const { files } = await reopenOff(store, r.pin);
      const seal = (text: string) => ({ text, signature: signed(peer.key, 'ask', text) });
      let moment = '';
      const round = async (wire: Envelope, once: string) => {
        const reply = await post(socket, '/ask', wire.text, { [SIGNATURE]: wire.signature });
        check(reply.status === 200 && reply.signature && Buffer.byteLength(reply.text) <= 8192 &&
          isFrom(r.bridge, 'answer', reply.text, reply.signature));
        const body = JSON.parse(reply.text);
        check(JSON.stringify(body) === reply.text && body.format === 1 && body.once === once &&
          typeof body.moment === 'string' && body.moment.length > 0 && body.moment.length <= 512);
        moment = body.moment;
        return { body, answer: { text: reply.text, signature: reply.signature } };
      };
      const call = async (name: string, given: unknown) => {
        const once = newOnce();
        return (await round(seal(JSON.stringify({ format: 1, stage: 'test', epoch: r.epoch, moment, once,
          call: name, given })), once)).body;
      };
      const ready = async () => {
        const { value: status, refused } = await call('status', null);
        check(!refused && status?.speaks === 1 && status.stage === 'test' && status.name === r.database &&
          status.epoch === r.epoch && status.policy === r.policy && status.state === 'ready');
      };
      check((await call('status', null)).refused === 'moment');
      await ready();
      const once = newOnce(), positions = Array.from(files.keys(), (_, i) => i);
      const ask = seal(install(r, files, positions, once, moment));
      const message: Message = { mode: 'reserve', fingerprint, job, once, moment, positions, signature: ask.signature };
      const exchange = async (m: Message) => {
        const result = await call(control, m);
        check(same(result, { format: 1, once: result.once, moment, value: ack(m) }));
      };
      await authorize();
      check(!attempted);
      attempted = true;
      await exchange(message);
      await ready();
      await reopenOff(store, r.pin);
      await authorize();
      const { body, answer } = await round(ask, once);
      check(same(body, { format: 1, once, moment, value: { ...r.pin, state: 'off' } }));
      await exchange({ ...message, mode: 'confirm', answer });
      await ready();
      await authorize();
      return { status: 'confirmed-off' as const, pin: r.pin };
    });
  } catch { return { status: attempted ? 'reconcile' as const : 'unavailable' as const }; }
}
