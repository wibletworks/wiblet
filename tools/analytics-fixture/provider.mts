// Proposed public interfaces. Synthetic host only. No plugin loader or network.
export type Scope = Readonly<{
  installation: string; site: string; stage: 'dev' | 'test'; instance: string;
}>;
export type Attribution = Readonly<{
  page: string; release: string; templateVersion: string; contentRevision: string;
}>;
export type Source = Scope & Attribution & Readonly<{
  event: string; major: 1; surface: 'public'; generation: number;
  grantedAtSource: boolean; stillGranted: boolean;
}> & (
  | { origin: 'navigation'; kind: 'page.served' }
  | { origin: 'committed'; kind: 'forms.submission.accepted' }
);
export type Capture = Scope & Attribution & {
  event: string; name: 'pageview' | 'conversion'; major: 1;
};
type Mode = 'off' | 'capture';
type Change = { expected: number; mode: Mode };
export type Request =
  | { operation: 'inspect' }
  | { operation: 'plan' | 'configure'; change: Change };

export type Provider = Readonly<{
  id: string; publisher: string; version: string; status: 'fixture';
  provides: readonly [{ service: 'analytics.events'; major: 1 }];
  mappings: Readonly<{ 'page.served': 'pageview'; 'forms.submission.accepted': 'conversion' }>;
  admin: { slot: 'page.insights'; title: 'Analytics'; read: 'inspect'; controls: readonly ['plan', 'configure'] };
  operations: Readonly<Record<Request['operation'], {
    id: string; major: 1; kind: 'read' | 'plan' | 'settings'; right: 'read' | 'handle';
  }>>;
}>;

export type Host = {
  // Scope and release come from the host. A grant covers this entire stage and page.
  allowed(scope: Scope, page: Attribution, operation: Request['operation']): boolean;
  // Serialize discovery with grant changes. Revision changes even for equivalent replacements.
  withAuthorityLock<T>(scope: Scope, page: Attribution, run: (revision: () => number) => T): T;
  // Return only an eligible host fact with current policy for this recipient.
  resolve(ref: string): Source | null;
  health(): 'ready' | 'offline' | 'rate-limited' | 'revoked';
  now(): number;
};
type Counts = { pageviews: number; conversions: number; asOf: number };
type Report = ({ state: 'fresh' } & Counts)
  | { state: 'unavailable'; reason: 'off' | 'offline' | 'rate-limited' | 'revoked' }
  | ({ state: 'stale'; reason: 'offline' | 'rate-limited' | 'revoked' } & Counts);
type Snapshot = Scope & Attribution & {
  mode: Mode; generation: number; report: Report; captures: Capture[]; changes: Change[];
};
export type Result = { status: 'denied' | 'invalid' | 'conflict' | 'unavailable' }
  | { status: 'ok'; data: Snapshot; proposed?: Change };

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}

// Only opaque host-minted synthetic identifiers. Never derive these from routes or form fields.
const valid = (id: string) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);

// A trusted store may materialise one scoped snapshot inside its transaction.
export type State = { captures: Map<string, Capture>; changes: Change[] };
export function fixture(declaration: Provider, binding: Scope, served: Attribution, host: Host, state?: State) {
  const { installation, site, stage, instance } = binding;
  const { page, release, templateVersion, contentRevision } = served;
  if (!(stage === 'dev' || stage === 'test') ||
    ![installation, site, instance, page, release, templateVersion, contentRevision].every(valid)) {
    throw Error('Invalid fixture target');
  }
  const scope = Object.freeze({ installation, site, stage, instance });
  const target = Object.freeze({ page, release, templateVersion, contentRevision });
  const captures = state?.captures ?? new Map<string, Capture>();
  const changes: Change[] = state?.changes ?? [];
  let mode: Mode = changes.at(-1)?.mode ?? 'off';
  let generation = changes.length + 1;
  let cached: Counts | undefined;

  function report(): Report {
    if (mode === 'off') return { state: 'unavailable', reason: 'off' };
    try {
      const health = host.health();
      if (health === 'ready') {
        const asOf = host.now();
        if (!Number.isSafeInteger(asOf) || asOf < 0 || asOf > 8_640_000_000_000_000) throw Error();
        const pageviews = [...captures.values()].filter(row => row.name === 'pageview').length;
        cached = { asOf, pageviews, conversions: captures.size - pageviews };
        return { state: 'fresh', ...cached };
      }
      const reason = health === 'rate-limited' || health === 'revoked' ? health : 'offline';
      if (reason === 'revoked') cached = undefined;
      if (cached) return { state: 'stale', reason, ...cached };
      return { state: 'unavailable', reason };
    } catch {
      return { state: 'unavailable', reason: 'offline' };
    }
  }

  // Only the host can resolve a reference. Call after navigation or source commit.
  function observe(ref: string) {
    if (mode === 'off') return 'off';
    try {
      const fact = host.resolve(ref);
      if (!fact || fact.major !== 1 || fact.surface !== 'public' || !valid(fact.event)
        || fact.installation !== installation || fact.site !== site || fact.stage !== stage
        || fact.instance !== instance || fact.page !== page || fact.release !== release
        || fact.contentRevision !== contentRevision || fact.templateVersion !== templateVersion
        || fact.generation !== generation || fact.grantedAtSource !== true || fact.stillGranted !== true
        || !(fact.origin === 'navigation' && fact.kind === 'page.served'
          || fact.origin === 'committed' && fact.kind === 'forms.submission.accepted')) return 'off';
      const name = declaration.mappings[fact.kind];
      const key = fact.event;
      if (captures.has(key)) return 'duplicate';
      captures.set(key, { ...scope, ...target, name, major: 1, event: fact.event });
      return 'captured';
    } catch {
      return 'unavailable';
    }
  }

  // Decoded JSON only. All four surfaces use this same handler and current authority.
  function call(request: Request): Result {
    try {
      const op = request?.operation;
      if (op !== 'inspect' && op !== 'plan' && op !== 'configure') return { status: 'invalid' };
      if (!exact(request, op === 'inspect' ? ['operation'] : ['operation', 'change'])) return { status: 'invalid' };
      const allowed = () => host.allowed(scope, target, 'inspect') === true &&
        (op === 'inspect' || host.allowed(scope, target, op) === true);
      if (!allowed()) return { status: 'denied' };
      let proposed: Change | undefined;
      if (request.operation !== 'inspect') {
        const change = request.change;
        if (!exact(change, ['expected', 'mode']) || !Number.isSafeInteger(change.expected)
          || change.expected < 1 || (change.mode !== 'off' && change.mode !== 'capture')) return { status: 'invalid' };
        if (change.expected !== generation) return { status: 'conflict' };
        const next = { expected: generation, mode: change.mode };
        if (op === 'plan') proposed = next;
        else {
          if (!allowed()) return { status: 'denied' };
          changes.push(next);
          generation++;
          mode = next.mode;
          cached = undefined;
        }
      }
      const data = { ...scope, ...target, mode, generation, report: report(),
        captures: [...captures.values()].map(row => ({ ...row })), changes: changes.map(row => ({ ...row })) };
      if (!allowed()) return { status: 'denied' };
      return { status: 'ok', data, ...(proposed ? { proposed } : {}) };
    } catch {
      return { status: 'unavailable' };
    }
  }

  function discover() {
    try {
      return host.withAuthorityLock(scope, target, revision => {
        const initial = revision();
        const check = host.allowed;
        if (!Number.isSafeInteger(initial) || initial < 1 || check.call(host, scope, target, 'inspect') !== true) return [];
        const operations = Object.keys(declaration.operations) as Request['operation'][];
        const selected = operations.filter(op => op === 'inspect' || check.call(host, scope, target, op) === true);
        const candidates = selected.map(op => ({ ...declaration.operations[op], registered: false as const }));
        // Recheck the prerequisite last. A replacement can preserve every boolean decision.
        for (const op of selected.reverse()) {
          if (check.call(host, scope, target, op) !== true) return [];
        }
        return revision() === initial && host.allowed === check ? candidates : [];
      });
    } catch {
      return [];
    }
  }
  return { sourceGeneration: () => mode === 'capture' ? generation : null, observe, discover, api: call, cli: call, mcp: call, admin: call };
}

// Native components only. Keep the timestamp visible and the missing counts absent.
export function panel(declaration: Provider, result: Result, permitted: ReturnType<ReturnType<typeof fixture>['discover']> = []) {
  if (result.status !== 'ok') return null;
  const { stage, page, release, mode, report } = result.data;
  const recovery = {
    off: 'Capture is off.',
    offline: 'Check the report service.',
    'rate-limited': 'Wait before refreshing.',
    revoked: 'Ask the owner to review access.',
  };
  return {
    ...declaration.admin, stage, page, release, mode, generation: result.data.generation,
    ...(result.proposed ? { proposed: result.proposed.mode } : {}),
    controls: declaration.admin.controls.filter(op => permitted.some(d => d.id === declaration.operations[op].id)),
    status: report.state === 'fresh' ? 'Fresh' : report.state + '. ' + recovery[report.reason],
    metrics: report.state === 'unavailable' ? null : {
      asOf: report.asOf, pageviews: report.pageviews, conversions: report.conversions,
    },
  };
}
