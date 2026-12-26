// Trusted Test-only dispatcher seam. Call only after the Bridge consumed the
// outer moment and checked pairing. Never expose this as a payload handler.
import { isDeepStrictEqual as same } from 'node:util';
import { reachFile, selfFile } from '../../apps/bridge/src/folder.ts';
import { MOST, Refusal, isFrom } from '../../internal/bridge/link.ts';
import { inspectionFingerprint } from './paired-off.mts';
import { reservedReceiver } from './reserved-receiver.mts';
import { exchangeReceiver } from './signed-sender.mts';

const install = 'plugins.installOff', control = 'plugin.off.exchange.v1';
type Receiver = Parameters<typeof reservedReceiver>[0];
type Lease = {
  // The owner decision and durable association are read independently of given.
  current(): Promise<{
    action: 'install-off'; stage: 'test'; owner: string; job: string; fingerprint: string;
  } | undefined>;
  reservation(): Promise<string | null>;
  policy: { number: number; seconds: number; age(): number };
};
type Runtime = Omit<Receiver,'held'> & {
  ready(): Promise<boolean>;
  serialize(use: (lease: Lease) => Promise<void>): Promise<void>;
};
function check(ok: unknown): asserts ok { if (!ok) throw Error('Unavailable'); }

// Only an unrelated call returns undefined synchronously. A recognized call
// always returns a promise, including when the runtime is absent or closed.
export function routeOff(runtime: Runtime | undefined, call: unknown, request: string, signature: unknown) {
  if (call !== install && call !== control) return undefined;
  return dispatch(runtime,call,request,signature);
}

async function dispatch(runtime: Runtime | undefined, call: string, request: string, signature: unknown) {
  try {
    check(runtime);
    const { review, folder, original, host, connect, write } = runtime;
    const fingerprint = inspectionFingerprint(review);
    const { owner, admin, bridge, epoch, database, policy } = review;
    const job = original.job;
    check(typeof request === 'string' && Buffer.byteLength(request) <= MOST &&
      typeof signature === 'string' && signature.length === 86 &&
      Buffer.from(signature,'base64url').toString('base64url') === signature &&
      isFrom(admin,'ask',request,signature));
    const { moment, once, given } = JSON.parse(request);
    check(typeof once === 'string' && /^[A-Za-z0-9_-]{24}$/.test(once) &&
      typeof moment === 'string' && moment.length > 0 && moment.length <= 512 &&
      request === JSON.stringify({format:1,stage:'test',epoch,moment,once,call,given}));
    const reserving = call === control && given.mode === 'reserve';
    const nonce = call === install ? once : given.once;
    check(typeof nonce === 'string' && /^[A-Za-z0-9_-]{24}$/.test(nonce) &&
      (call === install || ((reserving || given.mode === 'confirm') && once !== nonce)));
    const scope = {action:'install-off',stage:'test',owner,job,fingerprint} as const;
    const fixed = { review, folder, original, host, connect };
    let entered = false, finished = false, result: unknown;
    try {
      await runtime.serialize(async lease => {
        check(!entered && !finished);
        entered = true;
        const current = async (beforeReserve = false) => {
          check(!finished && same(await lease.current(),scope) &&
            await lease.reservation() === (beforeReserve ? null : nonce) && await runtime.ready() === true);
          const self = selfFile.read(folder), reach = reachFile.read(folder);
          const age = lease.policy.age();
          check(!finished && Number.isFinite(age) && age >= 0 && lease.policy.number === policy &&
            Number.isSafeInteger(lease.policy.seconds) && lease.policy.seconds > 0 &&
            age <= lease.policy.seconds * 1000 && runtime.folder === folder && runtime.original === original &&
            original.job === job && inspectionFingerprint(runtime.review) === fingerprint &&
            self?.stage === 'test' && self.epoch === epoch && self.key.public === bridge && self.admin === admin &&
            reach?.stage === 'test' && reach.established === true && reach.name === database &&
            reach.database === 'wiblet_test' && reach.user === 'wiblet_test_live');
          return {...scope,once:nonce};
        };
        await current(reserving);
        const value = call === install
          ? await reservedReceiver({...fixed,write,held:use=>use(()=>current())}).verifiedInstall(request,signature)
          : await exchangeReceiver({...fixed,ready:()=>runtime.ready()})[control](given);
        check(value);
        await current();
        result = value;
      });
    } finally { finished = true; }
    check(entered && result && inspectionFingerprint(runtime.review) === fingerprint);
    return result;
  } catch { throw new Refusal('package','Installation unavailable.'); }
}
