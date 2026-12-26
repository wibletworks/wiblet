// One offline Test business service. No dependency on a mail adapter or queue implementation.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import type { Pool } from 'pg';
import type { Value } from '../../../internal/persistence/gateway.ts';
import { notice, type Pin, type Registry } from '../../../internal/plugin/providers.mts';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { PEOPLE_TURN, sessionHost } from './database.ts';
import type { Identity } from './identity.ts';

export const providerActions = ['status', 'configure', 'select', 'withdraw'] as const;
export type ProviderAction = typeof providerActions[number];
export type ProviderInput = { stage: 'test'; expected?: string };
type Actor = Readonly<{ site: string; human: string; actor: string; grant: string | null; issuer: string | null }>;
type Setting = Readonly<{ generation: number; configured: boolean; selected: boolean }>;
type Target = Actor & { stage: 'test'; action: ProviderAction };
export type ProviderLock = {
  registry: Registry;
  provider: Pin;
  files: ReadonlyMap<string, Uint8Array>;
  // Independent installed review of one preset. No addresses, secrets or device proofs from the client.
  profile: string;
  ready: boolean;
  configured: boolean;
  withdrawn: AbortSignal;
  current(): Promise<boolean>;
  // CAS the profile and selection, advance all affected generations and invalidate old grants.
  // Do not enable external effects. Audit and update must use the caller's held transaction.
  write(expected: number, next: Setting): Promise<boolean>;
  audit(before: number, after: number): Promise<boolean>;
};
export type ProviderHost = {
  hold(value: Value, target: Target): Promise<ProviderLock | undefined>;
};

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const digest = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
function need(ok: unknown): asserts ok { if (!ok) throw Error('Provider unavailable'); }

export function providerInput(action: ProviderAction, raw: unknown): ProviderInput | undefined {
  if (!providerActions.includes(action) || !raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const input = raw as ProviderInput;
  if (!Object.hasOwn(input, 'stage') || input.stage !== 'test') return;
  if (action === 'status') return Object.keys(input).length === 1 ? { stage: 'test' } : undefined;
  if (Object.keys(input).length === 2 && Object.hasOwn(input, 'expected') && digest(input.expected))
    return { stage: 'test', expected: input.expected! };
}

function review(lock: ProviderLock, site: string) {
  const { registry: r, provider, files } = lock;
  need(r.site === site && r.stage === 'test' && Number.isSafeInteger(r.generation) && r.generation > 0 &&
    r.generation < Number.MAX_SAFE_INTEGER && digest(lock.profile) && typeof lock.configured === 'boolean');
  const [pin] = validatePlugins([files]);
  need(pin && same({ ...pin, contract: 1 }, provider));
  const manifest = JSON.parse(new TextDecoder().decode(files.get('plugin.json')));
  const local = (x: {site: string; stage: string}) => x.site === site && x.stage === 'test';
  const entries = r.registrations.filter(x => local(x) && x.pin.id === provider.id);
  const [entry] = entries;
  need(entry && entries.length === 1 && same(entry.pin, provider) && entry.installed === true &&
    entry.enabled === true && !entry.uses && entry.provides?.length === 1 && same(entry.provides, manifest.provides) &&
    entry.provides[0].service === notice.uses && entry.provides[0].major === notice.major);
  const choices = r.bindings.filter(b => local(b) && b.service === notice.uses);
  const [choice] = choices;
  need(choices.length <= 1 && (!choice || (choice.major === notice.major &&
    choice.generation === r.generation && same(choice.provider, provider))));
  return { generation: r.generation, configured: lock.configured, selected: !!choice };
}

// Called under a session or issued-grant transaction. Never accept Actor from a request body.
export async function providerOperation(value: Value, host: ProviderHost, who: Actor,
  action: ProviderAction, raw: unknown, authorized: () => Promise<boolean>) {
  const input = providerInput(action, raw);
  const target = Object.freeze({ ...who, action, stage: 'test' as const });
  need(input && target.human && target.actor && target.site && await authorized());
  const lock = await host.hold(value, target);
  need(lock && !lock.withdrawn.aborted);
  const current = async () => need(await lock.current() && await authorized() && !lock.withdrawn.aborted);
  await current();
  const before = review(lock, target.site);
  const token = (state: Setting) => hash(['email-settings-v1', target.site, 'test', lock.provider.digest,
    lock.profile, state.generation, state.configured, state.selected]);
  const original = token(before);
  let next = before;
  if (action !== 'status') {
    need(input.expected === original);
    if (action !== 'withdraw') need(lock.ready === true);
    if (action === 'select') need(before.configured && !before.selected);
    next = { generation: before.generation + 1, configured: action !== 'withdraw', selected: action === 'select' };
    await current();
    need(await lock.write(before.generation, next));
  }
  need(await lock.audit(before.generation, next.generation));
  // Re-read the transaction's own write. A changed package, pairing, profile or unexpected
  // generation must not produce a stale success even if device approval is still present.
  const observed = await host.hold(value, target);
  need(observed && !observed.withdrawn.aborted && observed.profile === lock.profile &&
    same(observed.provider, lock.provider) && same(review(observed, target.site), next) &&
    await observed.current());
  await current();
  need(!observed.withdrawn.aborted && token(before) === original);
  return { v: 1, status: 'ok', stage: 'test', service: notice.uses, major: notice.major,
    provider: lock.provider.id, configured: next.configured, selected: next.selected,
    delivery: 'off', revision: token(next) } as const;
}

// A server-side endpoint adapter. The router supplies its configured origin and bounded same-request body.
export type ProviderTurn = { within<T>(value:Value,run:(host:ProviderHost)=>Promise<T>):Promise<T> };
export function providerSession(pool: Pool, identity: Pick<Identity, 'current'>, origin: string, host: ProviderHost | ProviderTurn) {
  return async (request: Request, wire: string) => {
    const action = providerActions.find(a => request.url === origin + '/api/plugins/email/' + a);
    const { headers, signal } = request;
    need(action && !signal.aborted && request.method === 'POST' && headers.get('origin') === origin &&
      !headers.has('authorization') && headers.get('content-type') === 'application/json' && Buffer.byteLength(wire) <= 192);
    const input = providerInput(action, JSON.parse(wire));
    need(input && JSON.stringify(input) === wire);
    const session = await identity.current(headers);
    need(session?.actor && session.id);
    return sessionHost(pool, session, PEOPLE_TURN).transact(async value => {
      const site = await value('SELECT installation.site()', []);
      need(site);
      const actor = session.actor;
      const authorized = async () => await value(`SELECT identity.hold_session($1,$2)
        AND releases.owns($3,$2) AND installation.site()=$3`, [session.id, actor, site]) === 't' && !signal.aborted;
      need(await authorized());
      if ('within' in host) need(await value('SELECT identity.hold_agent_session($1,$2)',[session.id,actor])==='t');
      const run=(held:ProviderHost)=>providerOperation(value, held, { site, actor, human: actor, grant: null, issuer: null }, action, input, authorized);
      return 'within' in host ? host.within(value,run) : run(host);
    });
  };
}
