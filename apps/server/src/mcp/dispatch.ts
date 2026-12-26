import { draftDescriptors } from './draft-routes.ts';
import { withInputSchema, type Binding, type Descriptor } from '../../../../internal/operations/catalogue.mts';
import { registeredService, type HeldResource, type Principal, type ResourceScope } from '../../../../internal/operations/registration.mts';

/** Resolved on the server for this request. No bearer token or authority flag. */
export type AuthenticatedPrincipal = Principal & Readonly<{
  installation: string; workspace: string; grant: string; client: string;
}>;

type Target<I> = { action: 'list' } | { action: 'call'; input: I };
export type OperationHost<T, I> = {
  /** Hold the issuer, resource and business policy until commit. Roll back on throw.
   * Resolve saved rights on the server. The target is a selector, never authority. */
  hold<R>(principal: AuthenticatedPrincipal, descriptor: Descriptor, target: Target<I>,
    run: (held: HeldResource<T> & { grant: string; client: string }) => Promise<R>): Promise<R>;
};
type Json = null | boolean | string | number | Json[] | { [key: string]: Json };
type Schema = Readonly<{ type: 'object'; additionalProperties: false; properties: Record<string, Json>; required?: string[] }>;
type Tool = {
  name: string; description: string; inputSchema: Schema; annotations: { readOnlyHint: boolean };
};
type Result = { status: 'ok'; output: Json } | { status: 'denied' | 'invalid' | 'unavailable' | 'unknown' };
type Service = {
  describe(principal: AuthenticatedPrincipal): Promise<Tool | undefined>;
  call(principal: AuthenticatedPrincipal, raw: unknown): Promise<Result>;
};
export type Operation = Readonly<{ descriptor: Descriptor }>;
const services = new WeakMap<Operation, Service>();
const denied = Object.freeze({ status: 'denied' } as const);

/** One trusted application adapter. Never load a service from client or plugin metadata. */
export function defineOperation<T, I, O extends Json>(options: OperationHost<T, I> & {
  binding: Binding;
  inputSchema: Schema;
  decode(raw: unknown): I | undefined;
  run(transaction: T, scope: ResourceScope, input: I): Promise<O>;
  project(result: O, scope: ResourceScope): O | undefined;
}): Operation {
  const { binding, hold, decode, run, project } = options;
  const schema = structuredClone(options.inputSchema);
  if (schema.type !== 'object' || schema.additionalProperties !== false || !schema.properties ||
      typeof schema.properties !== 'object' || Array.isArray(schema.properties) ||
      [hold, decode, run, project].some(f => typeof f !== 'function')) throw Error('Incomplete operation');
  // Only decoded input ever reaches the host. The same value selects and runs the operation.
  const service = registeredService<T, I, O>(withInputSchema(binding, schema), { decode: value => value as I, run, project });
  const { descriptor } = service;
  const operation = Object.freeze({ descriptor });
  const held = (p: AuthenticatedPrincipal, target: Target<I>) =>
    <R>(use: (resource: HeldResource<T>) => Promise<R>) => hold(p, descriptor, target, resource => {
      const { scope } = resource;
      const matches = () => resource.grant === p.grant && resource.client === p.client && scope.installation === p.installation &&
        scope.workspace === p.workspace && scope.site === p.site && scope.stage === p.stage &&
        scope.agent === p.agent && scope.sponsor === p.sponsor;
      return use({ ...resource, allowed: async d => matches() && await resource.allowed(d) === true && matches() });
    });
  services.set(operation, {
    async describe(p) {
      if (!await service.discover(held(p, { action: 'list' }))) return;
      return { name: descriptor.name, description: descriptor.purpose, inputSchema: structuredClone(schema),
        annotations: { readOnlyHint: descriptor.retry === 'read' } };
    },
    async call(p, raw) {
      // A guessed hidden tool must answer like an unknown one, even on malformed input.
      if (!await service.discover(held(p, { action: 'list' }))) return denied;
      let input: I | undefined;
      try { input = decode(structuredClone(raw)); } catch { return { status: 'invalid' }; }
      if (input === undefined) return { status: 'invalid' };
      return service.call(held(p, { action: 'call', input }), input);
    },
  });
  return operation;
}

/** Compose once per installed inventory. Bind one fresh principal per transport request. */
export function composeOperations(modules: readonly Operation[], reservedNames: readonly string[]) {
  const registry = new Map<string, Service>();
  const reserved = new Set([...draftDescriptors.map(d => d.name), ...reservedNames]);
  for (const operation of modules) {
    const service = services.get(operation);
    if (!service) throw Error('Unknown operation binding');
    const name = operation.descriptor.name;
    if (reserved.has(name) || registry.has(name)) throw Error('Operation name collision: ' + name);
    registry.set(name, service);
  }
  return (principal: AuthenticatedPrincipal) => {
    const { installation, workspace, site, stage, agent, sponsor, grant, client } = principal;
    if (![installation, workspace, site, agent, sponsor, grant, client].every(v => typeof v === 'string' && v.trim()) ||
        !['dev', 'test', 'production'].includes(stage) || agent === sponsor) throw Error('Invalid principal');
    const p = Object.freeze({ installation, workspace, site, stage, agent, sponsor, grant, client });
    return Object.freeze({
      async list() {
        const tools: Tool[] = [];
        for (const service of registry.values()) {
          const tool = await service.describe(p);
          if (tool) tools.push(tool);
        }
        return tools;
      },
      async call(name: string, input: unknown): Promise<Result> {
        return registry.get(name)?.call(p, input) ?? denied;
      },
    });
  };
}

/** Matches the binding that the proposed network adapter must verify. A development adapter can supply
 * the equivalent server-resolved binding. No client may populate it from tool arguments. */
export type VerifiedBinding = Readonly<{ creatorId: string; grantId: string; clientId: string }>;
export function operationTools(bind: ReturnType<typeof composeOperations>,
  resolve: (binding: VerifiedBinding) => Promise<AuthenticatedPrincipal | null>) {
  return Object.freeze({
    async resolve(binding: VerifiedBinding) {
      const { creatorId, grantId, clientId } = binding;
      const verified = Object.freeze({ creatorId, grantId, clientId });
      const found = await resolve(verified);
      if (!found || found.sponsor !== creatorId || found.grant !== grantId || found.client !== clientId) return null;
      const p = Object.freeze({ ...found });
      const api = bind(p);
      // A connection cannot silently move to another stage or principal.
      let closed = false;
      async function current() {
        if (closed) return false;
        const live = await resolve(verified);
        const matches = live?.installation === p.installation && live.workspace === p.workspace &&
          live.site === p.site && live.stage === p.stage && live.agent === p.agent &&
          live.sponsor === creatorId && live.grant === grantId && live.client === clientId;
        if (!matches) closed = true;
        return !closed;
      }
      return Object.freeze({
        async list() {
          if (!await current()) return [];
          const tools = await api.list();
          return await current() ? tools : [];
        },
        async call(name: string, input: unknown) {
          try {
            if (!await current()) return denied;
          } catch { return { status: 'unavailable' } as const; }
          return api.call(name, input);
        },
      });
    },
    list: (api: ReturnType<typeof bind>) => api.list(),
    async call(api: ReturnType<typeof bind>, name: string, input: Record<string, unknown>) {
      const result = await api.call(name, input);
      return { isError: result.status !== 'ok', structuredContent: result,
        content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
    },
  });
}
