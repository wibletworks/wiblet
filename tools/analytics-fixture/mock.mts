// Standalone, synchronous test host. Only the harness gets grant and source methods.
import { fixture, panel, type Provider, type Host, type Scope, type Attribution,
  type Source, type Request, type Result } from './provider.mts';

type Op = Request['operation'];
const operations = ['inspect', 'plan', 'configure'] as const;
const exact = (o: unknown, keys: string[]) => !!o && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));

export function validate(p: Provider) {
  if (!exact(p, ['id', 'publisher', 'version', 'status', 'provides', 'admin', 'mappings', 'operations'])
    || ![p.id, p.publisher].every(s => typeof s === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(s))
    || typeof p.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(p.version) || p.status !== 'fixture'
    || !Array.isArray(p.provides) || p.provides.length !== 1 || !exact(p.provides[0], ['service', 'major'])
    || p.provides[0].service !== 'analytics.events' || p.provides[0].major !== 1
    || !exact(p.mappings, ['page.served', 'forms.submission.accepted'])
    || p.mappings['page.served'] !== 'pageview' || p.mappings['forms.submission.accepted'] !== 'conversion'
    || !exact(p.admin, ['slot', 'title', 'read', 'controls']) || p.admin.slot !== 'page.insights'
    || p.admin.title !== 'Analytics' || p.admin.read !== 'inspect'
    || JSON.stringify(p.admin.controls) !== '["plan","configure"]'
    || !exact(p.operations, [...operations])) throw Error('Invalid provider');
  for (const op of operations) {
    const d = p.operations[op];
    if (!exact(d, ['id', 'major', 'kind', 'right']) || d.id !== 'plugin.' + p.id + '.' + op
      || d.major !== 1 || d.kind !== ({ inspect: 'read', plan: 'plan', configure: 'settings' })[op]
      || d.right !== (op === 'inspect' ? 'read' : 'handle')) throw Error('Invalid operation');
  }
}

function tool(p: Provider, op: Op) {
  const read = op === 'inspect';
  return {
    name: p.operations[op].id.replaceAll('.', '_') + '_v1',
    description: op + ' synthetic analytics for the bound page release',
    annotations: { readOnlyHint: op !== 'configure' },
    inputSchema: { type: 'object', additionalProperties: false,
      properties: read ? {} : { expected: { type: 'integer', minimum: 1 },
        mode: { type: 'string', enum: ['off', 'capture'] } },
      required: read ? [] : ['expected', 'mode'] },
  };
}

export function register(input: Provider, binding: Scope, served: Attribution) {
  const provider = structuredClone(input);
  validate(provider);
  const scope = structuredClone(binding);
  const page = structuredClone(served);
  if (!exact(scope, ['installation', 'site', 'stage', 'instance'])
    || !exact(page, ['page', 'release', 'templateVersion', 'contentRevision'])) throw Error('Invalid scope');

  // Each handle is tied to this registration, one actor grant and a fixed selection.
  type Grant = { rights: Set<Op>; expires: number };
  const grants = new Map<string, Grant>();
  let active: Grant | undefined;
  let revision = 1;
  let time = 0;
  let health: ReturnType<Host['health']> = 'ready';
  const idle = () => { if (active) throw Error('Authority locked'); };
  const eligible = (g: Grant) => g.expires > time && g.rights.has('inspect');

  type Period = { current: boolean };
  const periods = new WeakMap<object, Period>();
  const sources = new Map<string, { period: Period; fact: Source } | null>();
  const app = fixture(provider, scope, page, {
    allowed: (_s, _p, op) => !!active && eligible(active) && active.rights.has(op),
    withAuthorityLock(_s, _p, run) {
      if (!active) throw Error('Missing authority');
      return run(() => revision);
    },
    now: () => time,
    health: () => health,
    resolve(ref) {
      const row = sources.get(ref);
      return row?.period.current ? row.fact : null;
    },
  });

  function consent() {
    idle();
    const ticket = Object.freeze({});
    const period = { current: true };
    periods.set(ticket, period);
    return { ticket, withdraw() { idle(); period.current = false; } };
  }

  // The source owns globally unique synthetic occurrence IDs. A retry can never rebind
  // an occurrence to a newer consent period, a new generation or another event kind.
  function record(event: string, ticket: object, kind: Source['kind']) {
    idle();
    if (typeof event !== 'string' || !/^[a-f0-9]{32}$/.test(event)) throw Error('Invalid occurrence');
    if (!sources.has(event)) {
      const period = periods.get(ticket);
      const generation = app.sourceGeneration();
      const source = kind === 'page.served' ? { origin: 'navigation', kind } as const
        : { origin: 'committed', kind } as const;
      sources.set(event, period?.current && generation ? { period, fact: {
        ...scope, ...page, ...source, event, major: 1, generation, surface: 'public',
        grantedAtSource: true, stillGranted: true,
      } } : null);
    }
    return () => { idle(); return app.observe(event); };
  }

  function grant(actor: string, rights: readonly Op[], expires: number) {
    idle();
    if (!actor || !Number.isSafeInteger(expires) || rights.some(op => !operations.includes(op))) throw Error('Invalid grant');
    const g = { rights: new Set(rights), expires };
    grants.set(actor, g);
    revision++;
    function locked<T>(denied: T, run: () => T): T {
      if (active || grants.get(actor) !== g || !eligible(g)) return denied;
      const before = revision;
      active = g;
      try {
        const value = run();
        return before === revision && grants.get(actor) === g && eligible(g) ? value : denied;
      } catch { return denied; }
      finally { active = undefined; }
    }
    return client(provider, app, locked);
  }
  return {
    grant, consent,
    revoke(actor: string) { idle(); grants.delete(actor); revision++; },
    advance(ms: number) {
      idle();
      if (!Number.isSafeInteger(ms) || ms < 0 || !Number.isSafeInteger(time + ms)) throw Error('Invalid time');
      time += ms;
    },
    reportHealth(state: typeof health) { idle(); health = state; },
    navigation: (event: string, ticket: object) => record(event, ticket, 'page.served'),
    committedAcceptance: (event: string, ticket: object) => record(event, ticket, 'forms.submission.accepted'),
  };
}

export function client(provider: Provider,
  app: Pick<ReturnType<typeof fixture>, 'api' | 'admin' | 'discover' | 'mcp'>,
  locked: <T>(denied: T, run: () => T) => T) {
  const denied: Result = { status: 'denied' };
  function api(request: Request): Result {
    const decoded = structuredClone(request);
    return locked<Result>({ ...denied }, () => app.api(decoded));
  }
  function admin(request: Request) {
    const decoded = structuredClone(request);
    return locked<{ result: Result; model: ReturnType<typeof panel> }>({ result: { ...denied }, model: null }, () => {
      const result = app.admin(decoded);
      return { result, model: panel(provider, result, app.discover()) };
    });
  }

  function mcp(line: string): string | undefined {
    let m;
    try { m = JSON.parse(line); } catch { return JSON.stringify({ jsonrpc: '2.0', id: null,
      error: { code: -32700, message: 'Invalid JSON' } }); }
    if (m?.jsonrpc !== '2.0' || !(typeof m.id === 'string' || Number.isSafeInteger(m.id))) return;
    const reply = (result: unknown) => JSON.stringify({ jsonrpc: '2.0', id: m.id, result });
    const fail = (code: number) => JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code, message: 'Unavailable' } });
    if (m.method === 'initialize') return reply({ protocolVersion: '2025-11-25', capabilities: { tools: {} },
      serverInfo: { name: 'analytics-fixture', version: '1.0.0' } });
    if (m.method !== 'tools/list' && m.method !== 'tools/call') return fail(-32601);
    return locked(m.method === 'tools/list' ? reply({ tools: [] }) : fail(-32602), () => {
      const available = app.discover();
      const selected = operations.filter(op => available.some(d => d.id === provider.operations[op].id));
      if (m.method === 'tools/list') return reply({ tools: selected.map(op => tool(provider, op)) });
      const op = selected.find(op => tool(provider, op).name === m.params?.name);
      if (!exact(m, ['jsonrpc', 'id', 'method', 'params']) || !op || !exact(m.params, ['name', 'arguments'])) return fail(-32602);
      const args = m.params.arguments;
      if (!exact(args, op === 'inspect' ? [] : ['mode', 'expected'])) return fail(-32602);
      const result = app.mcp(op === 'inspect' ? { operation: op } : { operation: op, change: args });
      return reply({ isError: result.status !== 'ok', structuredContent: result,
        content: [{ type: 'text', text: JSON.stringify(result) }] });
    });
  }
  function submit(body: string) {
    const form = new URLSearchParams(body);
    const op = form.get('operation');
    const mode = form.get('mode');
    const expected = form.get('expected');
    if ([...form].length !== 3 || (op !== 'plan' && op !== 'configure')
      || (mode !== 'capture' && mode !== 'off') || !expected || !/^[1-9][0-9]*$/.test(expected)) {
      return { result: { status: 'invalid' } as Result, model: null };
    }
    return admin({ operation: op, change: { mode, expected: Number(expected) } });
  }
  function cli(line: string) {
    try { return JSON.stringify(api(JSON.parse(line))); }
    catch { return JSON.stringify({ status: 'invalid' }); }
  }
  return { api, admin, submit, cli, mcp };
}
