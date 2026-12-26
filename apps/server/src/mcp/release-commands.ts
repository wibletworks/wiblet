import { marked, readStage } from '../../../../internal/publishing/access.ts';
import { canonical, readDelivery, sha256 } from '../../../../internal/publishing/delivery.ts';
import { withInputSchema, type Descriptor } from '../../../../internal/operations/catalogue.mts';
import { resourceInventory } from '../../../../internal/operations/registration.mts';
import { composeOperations, defineOperation, type AuthenticatedPrincipal, type OperationHost } from './dispatch.ts';
import { stageOperations, type StageHost } from './stage-operations.ts';

type Stage = 'test' | 'production';
type Filter = { query: string; kind?: 'read' | 'change' };
type Input = Filter | { open: string; version: string };
type Item = { name: string; description: string; kind: 'read' | 'change' };
type Result = { status: 'unavailable' } | { status: 'ready'; workspace: string; stage: Stage; version: string; results: Item[] };
const unavailable = { status: 'unavailable' } as const;
const keys = (v: object, ...names: string[]) => Object.keys(v).every(k => names.includes(k));
const fold = (s: string) => s.trim().normalize('NFC').toLowerCase();
const token = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

// The only shareable data is a filter. Always rerun it as the recipient.
export function releaseFilter(raw: unknown): Filter | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !keys(raw, 'query', 'kind') ||
      !Object.hasOwn(raw, 'query') || !('query' in raw) || typeof raw.query !== 'string' || raw.query.length > 100 ||
      /[\p{Cc}\p{Cs}]/u.test(raw.query)) return;
  const query = fold(raw.query);
  if (query.length > 100) return;
  if (!('kind' in raw)) return { query };
  if (raw.kind === 'read' || raw.kind === 'change') return { query, kind: raw.kind };
}

function decode(raw: unknown): Input | undefined {
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && keys(raw, 'open', 'version') &&
      Object.keys(raw).length === 2 && 'open' in raw && typeof raw.open === 'string' &&
      /^[a-z0-9_]{1,64}$/.test(raw.open) && 'version' in raw && token(raw.version))
    return { open: raw.open, version: raw.version };
  return releaseFilter(raw);
}

// The host locks this exact site, actor, destination and permission generation
// through projection. Return null on loss of membership or discovery rights.
type Lease = {
  folder: string;
  current(): Promise<{ epoch: string; activation: string } | null>;
};
type Person = { installation: string; site: string; workspace: string; stage: Stage; actor: string; session: string };
type Viewer = Person | AuthenticatedPrincipal;

async function stamp(viewer: Viewer, lease: Lease) {
  const folder = lease.folder;
  const authority = await lease.current();
  if (!authority || !token(authority.activation) || !token(authority.epoch)) return;
  const policy = await readStage(folder);
  if (policy?.id !== viewer.stage || !await marked(folder)) return;
  const live = await readDelivery(folder).live();
  if (!live?.approved || !Number.isSafeInteger(live.generation) || live.generation <= 0 ||
      sha256(canonical(live)) !== authority.activation) return;
  return sha256(canonical([viewer, authority.epoch, authority.activation, policy]));
}

async function search(viewer: Viewer, lease: Lease, input: Input, list: () => Promise<Descriptor[]>): Promise<Result> {
  const { workspace, stage } = viewer;
  if (stage !== 'test' && stage !== 'production') return unavailable;
  const before = await stamp(viewer, lease);
  if (!before) return unavailable;
  const visible = await list();
  const version = sha256(canonical([before, visible.map(d => d.fingerprint)]));
  // One request-local index for this release and viewer. Never store private
  // task names in a browser-wide or cross-principal cache.
  const index = new Map<string, Item>();
  for (const d of visible) index.set(d.name, {
    name: d.name, description: d.purpose, kind: d.retry === 'read' ? 'read' : 'change',
  });
  let results: Item[];
  if ('open' in input) {
    if (input.version !== version) return unavailable;
    const item = index.get(input.open);
    if (!item) return unavailable;
    results = [item];
  } else {
    // Every word has to be there, in any order. A person types “served page” where the name has an underscore.
    const words = input.query.split(/\s+/).filter(Boolean);
    const rank = (r: Item) => r.name === input.query ? 0 : words.every(w => r.name.includes(w)) ? 1 : 2;
    results = [...index.values()].filter(r => (!input.kind || input.kind === r.kind) &&
      words.every(w => r.name.includes(w) || fold(r.description).includes(w)))
      .sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  // Never release even a partial list if visibility changed during discovery.
  if (version !== sha256(canonical([before, (await list()).map(d => d.fingerprint)])) ||
      await stamp(viewer, lease) !== before) return unavailable;
  return { status: 'ready', workspace, stage, version, results };
}

export type AdminReleaseLease = Lease & { viewer: Person; allowed(command: Descriptor): Promise<boolean> };
export async function adminReleaseCommands(hold: <T>(run: (lease: AdminReleaseLease) => Promise<T>) => Promise<T>,
  raw: unknown): Promise<Result> {
  try {
    const input = decode(structuredClone(raw));
    if (!input) return unavailable;
    return await hold(async lease => {
      const { installation, site, workspace, stage, actor, session } = lease.viewer;
      if (![installation, site, workspace, actor, session].every(s => typeof s === 'string' && s.trim())) return unavailable;
      // Get the canonical definitions only. Human checks never impersonate an agent.
      const { modules } = stageOperations(stage, { async hold() { throw Error('Discovery only'); } });
      return search({ installation, site, workspace, stage, actor, session }, lease, input, async () => {
        const visible: Descriptor[] = [];
        for (const { descriptor } of modules) if (await lease.allowed(descriptor) === true) visible.push(descriptor);
        return visible;
      });
    });
  } catch { return unavailable; }
}

type AgentLease = Lease & { stageHost: StageHost };
export type CommandHost = OperationHost<AgentLease, Input>;

// Requires its own pin. The second, transaction-bound host is restricted to
// list operations and checks the agent's existing stage grants independently.
export function releaseCommandOperation(stage: Stage, host: CommandHost) {
  if (stage !== 'test' && stage !== 'production') throw Error('Invalid stage');
  const id = 'core.' + stage + '.release.commands';
  const inputSchema = { type: 'object' as const, additionalProperties: false as const,
    properties: { query: { type: 'string', maxLength: 100 }, kind: { enum: ['read','change'] },
      open: { type: 'string', pattern: '^[a-z0-9_]{1,64}$' }, version: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
    oneOf: [{ required: ['query'], not: { anyOf: [{ required: ['open'] }, { required: ['version'] }] } },
      { required: ['open','version'], maxProperties: 2 }],
  };
  const binding = withInputSchema({
    owner: 'core', id, major: 1, kind: 'read', target: 'stage', revision: sha256(id + '/1'),
    purpose: 'Find permitted ' + stage + ' release commands by query and optional kind. Open a name with its version for a description only.',
    input: 'release-command-query', output: 'release-command-list', errors: 'unavailable', checks: ['current-release','creator','command-grants'],
    preconditions: ['exact-destination'], retry: 'read', retention: 'no-query-log', jobs: 'none', preview: null,
    verify: id, reverse: null, guide: 'apps/server/src/mcp/release-commands.md',
  }, inputSchema);
  const module = defineOperation<AgentLease & { principal: AuthenticatedPrincipal }, Input, Result>({
    binding, inputSchema, decode,
    hold(p, d, target, run) {
      if (p.stage !== stage) throw Error('Wrong stage');
      return host.hold(p, d, target, held => {
        if (held.scope.destination !== stage || held.scope.source.kind !== 'core' ||
            held.scope.source.revision !== d.revision) throw Error('Wrong release source');
        const tx = held.transaction;
        const transaction = { principal: p, folder: tx.folder, stageHost: tx.stageHost, current: () => tx.current() };
        // Check the search pin before accessing the delivery folder. Discovery
        // itself must close when the issuer or destination goes away.
        let initial: string | undefined;
        return run({ ...held, transaction, async allowed(op) {
          if (!await held.allowed(op)) return false;
          const now = await stamp(p, transaction);
          if (!now) return false;
          initial ??= now;
          return initial === now;
        } });
      });
    },
    async run(tx, _scope, input) {
      // Registry discovery deliberately collapses exceptions to absent tools.
      // Distinguish a failed host lookup from a normal denied descriptor.
      let failed = false;
      const { modules } = stageOperations(stage, {
        async hold(p, descriptor, target, use) {
          if (target.action !== 'list') throw Error('Discovery only');
          let refusal: unknown;
          try {
            return await tx.stageHost.hold(p, descriptor, target, async held => {
              try {
                return await use({ ...held, async allowed(op) {
                  try { return await held.allowed(op); }
                  catch { failed = true; throw Error('Stage check failed'); }
                } });
              } catch (error) {
                // A normal closed registry pin rejects the held callback.
                refusal = error;
                throw error;
              }
            });
          } catch (error) {
            if (!refusal || error !== refusal) failed = true;
            throw error;
          }
        },
      });
      const api = composeOperations(modules, [])(tx.principal);
      return search(tx.principal, tx, input, async () => {
        const names = new Set((await api.list()).map(tool => tool.name));
        if (failed) throw Error('Incomplete release command list');
        return modules.map(m => m.descriptor).filter(d => names.has(d.name));
      });
    },
    project: result => result,
  });
  return { module, inventory: resourceInventory([binding]) };
}
