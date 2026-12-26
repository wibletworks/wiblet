import { createHash } from 'node:crypto';
import { catalogue, selected, type Binding, type Descriptor } from './catalogue.mts';

export type Stage = 'dev' | 'test' | 'production';
export type Principal = Readonly<{ site: string; stage: Stage; agent: string; sponsor: string }>;
export type Pin = Pick<Descriptor, 'owner' | 'id' | 'major' | 'fingerprint'>;
const hash = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const matches = (d: Descriptor, p: Pin) => d.owner === p.owner && d.id === p.id &&
  d.major === p.major && d.fingerprint === p.fingerprint;

/** Application-owned registrations only. An installation supplies just the mounted
 * bindings. No URL, plugin manifest, help topic or bearer request can add one. */
export function inventory(bindings: readonly Binding[]) {
  const descriptors = catalogue(bindings);
  return Object.freeze({
    descriptors,
    review(mode: 'full' | 'granular', requested: readonly Pin[]) {
      if ((mode !== 'full' && mode !== 'granular') || !Array.isArray(requested) || !requested.length ||
          requested.length > descriptors.length || mode === 'full' && requested.length !== descriptors.length ||
          requested.some(p => !p || !descriptors.some(d => matches(d, p)))) return null;
      const pins = new Set(requested.map(p => p.fingerprint));
      if (pins.size !== requested.length) return null;
      return Object.freeze(selected(pins, descriptors).map(({ owner, id, major, fingerprint }) =>
        Object.freeze({ owner, id, major, fingerprint })));
    },
    // Even a full selection is a frozen list. Caller checks live rights and target for each result.
    visible(saved: readonly Pin[]) {
      return Object.freeze(descriptors.filter(d => saved.some(p => matches(d, p))));
    },
  });
}

/** Shared identity for a typed request and its separate status operation. The
 * caller derives principal under locks. Target and policy pins come from the
 * domain service, never from a generic execute-by-ID endpoint. */
export function reviewPair(request: Binding, status: Binding) {
  if (request.kind !== 'request' || status.kind !== 'read' || request.additional?.length ||
      request.owner !== status.owner || request.target !== status.target ||
      request.verify !== status.id || request.major !== status.major || request.revision !== status.revision)
    throw Error('Mismatched review pair');
  const pair = inventory([request, status]);
  const [write, read] = pair.descriptors;
  const contract = hash(['review-v1', write!.fingerprint, read!.fingerprint]);
  return Object.freeze({ ...pair, request: write!, status: read!, contract,
    receipt(scope: Principal, operationId: string, target: string, digest: string, policy: string) {
      if (![scope.site, scope.agent, scope.sponsor, target, policy].every(x => typeof x === 'string' && !!x && x.length <= 256)
          || !['dev','test','production'].includes(scope.stage) || !/^[A-Za-z0-9_.:-]{1,100}$/.test(operationId)
          || !/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid review receipt');
      return hash([contract, scope.site, scope.stage, scope.agent, scope.sponsor, operationId, target, digest, policy]);
    },
  });
}

/** Closed scope for dynamic SEO/plugin bindings. The domain service owns the
 * canonical restrictions and their digest (fields, locales, rows, budget, etc.).
 * This additional ceiling never replaces source authorization or filtering. */
export type ResourceScope = Principal & Readonly<{
  installation: string; workspace: string; destination: string;
  resource: string; restrictions: string;
  source: { kind: 'core'; revision: string } |
          { kind: 'plugin'; packageDigest: string; binding: string } |
          { kind: 'property'; packageDigest: string; binding: string; property: string };
}>;
function pinScope(scope: ResourceScope) {
  const { installation, workspace, site, stage, destination, agent, sponsor, resource, restrictions, source } = scope;
  const word = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 256 && !/[\u0000-\u001f*]/.test(v);
  const hex = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
  if (![installation, workspace, site, destination, agent, sponsor, resource].every(word) ||
      !['dev','test','production'].includes(stage) || !hex(restrictions) || !source) return null;
  const context = [installation, workspace, site, stage, destination, agent, sponsor, resource, restrictions, source.kind];
  if (source.kind === 'core') return hex(source.revision) ? hash([...context, source.revision]) : null;
  if (!hex(source.packageDigest) || !word(source.binding)) return null;
  if (source.kind === 'plugin') return hash([...context, source.packageDigest, source.binding]);
  return source.kind === 'property' && word(source.property)
    ? hash([...context, source.packageDigest, source.binding, source.property]) : null;
}
export function resourceInventory(bindings: readonly Binding[]) {
  const active = inventory(bindings);
  return Object.freeze({
    review(scope: ResourceScope, mode: 'full' | 'granular', requested: readonly Pin[], expires: number | null) {
      const target = pinScope(scope), pins = active.review(mode, requested);
      return target && pins && (expires === null || Number.isSafeInteger(expires) && expires > 0)
        ? Object.freeze({ version: 1 as const, target, mode, pins, expires }) : null;
    },
    // Resolve only a host-owned stored snapshot. The host supplies current
    // effective restrictions, source binding and time under its transaction.
    visible(scope: ResourceScope, saved: { version: 1; target: string; pins: readonly Pin[]; expires: number | null } | null, now: number) {
      if (!saved || saved.version !== 1 || !Number.isSafeInteger(now) || now < 0 ||
          !Object.hasOwn(saved, 'expires') || (saved.expires !== null && (!Number.isSafeInteger(saved.expires) || saved.expires <= now)) || !Array.isArray(saved.pins) ||
          typeof saved.target !== 'string' || saved.target !== pinScope(scope)) return [];
      return active.visible(saved.pins);
    },
  });
}

type Saved = ReturnType<ReturnType<typeof resourceInventory>['review']>;
export type HeldResource<T> = {
  transaction: T; scope: ResourceScope; saved: Saved;
  /** Must check current actor, sponsor, resource policy and target, including any cost/effect grants. */
  allowed: (operation: Descriptor) => Promise<boolean>;
  now: () => number;
};
type Hold<T> = <R>(run: (context: HeldResource<T>) => Promise<R>) => Promise<R>;
class Closed extends Error {}

/** Bind one operation in trusted code. Hold must roll back on throw. Use typed
 * domain services and durable outboxes, never a callback that sends externally.
 * No caller-supplied operation name, principal or routing parameter. */
export function registeredService<T, Input, Output>(binding: Binding, service: {
  decode: (body: unknown) => Input | undefined;
  run: (transaction: T, scope: ResourceScope, input: Input) => Promise<Output>;
  project: (result: Output, scope: ResourceScope) => Output | undefined;
}) {
  const [descriptor] = catalogue([binding]);
  const registry = resourceInventory([binding]);
  const { decode, run, project } = service;
  const checked = async (context: HeldResource<T>) => {
    if (!registry.visible(context.scope, context.saved, context.now()).length ||
        !await context.allowed(descriptor!) || !registry.visible(context.scope, context.saved, context.now()).length)
      throw new Closed();
  };
  return Object.freeze({
    descriptor: descriptor!,
    async discover(hold: Hold<T>) {
      try { return await hold(async context => { await checked(context); return descriptor!; }); }
      catch { return undefined; }
    },
    async call(hold: Hold<T>, body: unknown) {
      let started = false;
      try {
        return await hold(async context => {
          await checked(context);
          const input = decode(body);
          if (input === undefined) return { status: 'invalid' } as const;
          started = true;
          const result = await run(context.transaction, context.scope, input);
          const output = project(result, context.scope);
          if (output === undefined) throw Error('Invalid service projection');
          await checked(context);
          return { status: 'ok', output } as const;
        });
      } catch (error) {
        if (error instanceof Closed) return { status: 'denied' } as const;
        return { status: !started || descriptor!.retry === 'read' ? 'unavailable' : 'unknown' } as const;
      }
    },
  });
}
