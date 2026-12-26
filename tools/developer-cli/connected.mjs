// Trusted hosts supply one fresh, caller-bound transport per invocation. No credential,
// principal, origin, selector or operation name is taken from project files or argv.
/**
 * @typedef {{status: number | undefined, said?: unknown}} Reply
 * @typedef {{kind: 'person', get: (path: '/api/account' | '/api/source') => Promise<Reply>}} Person
 * @typedef {{kind: 'agent', ask: (path: '/api/agent/site', body: object) => Promise<Reply>}} Agent
 * @typedef {{list: () => Promise<readonly unknown[]>, call: (name: string, input: object) => Promise<unknown>}} Operations
 * @typedef {() => Promise<((Person | Agent) & { operations?: Operations }) | null>} Resolve
 */

const health = 'core_diagnostics_health_v1';
const manuals = ['search', 'describe', 'read', 'related'].map(verb => 'core_docs_' + verb + '_v1');
const verbs = ['auth status', 'source status', 'doctor --target test', 'docs list', 'mcp list'];

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const record = v => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
/** @param {unknown} v */
function expiry(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) && new Date(t).toISOString().replace('.000Z', 'Z') === v.replace('.000Z', 'Z') ? t : null;
}
/** @param {object} result */
const success = result => ({ code: 0, stdout: JSON.stringify({ format: 1, ok: true, result }) + '\n' });
const errors = {
  usage: 'Use auth status, source status, doctor --target test, docs list or mcp list with --json.',
  denied: 'Check the current session and permission for this operation.',
  unavailable: 'No verified response. Check the installation and client compatibility.',
};
/** @param {keyof typeof errors} code */
const fail = code => ({ code: code === 'usage' ? 2 : 1, stdout: JSON.stringify({
  format: 1, ok: false, error: { code, message: errors[code] },
}) + '\n' });

/** @param {unknown} data */
function source(data) {
  if (!record(data) || !(data.site === null || (record(data.site) && typeof data.site.name === 'string')) ||
      !Array.isArray(data.ways) || !Array.isArray(data.projects) || !Array.isArray(data.keys) ||
      !Array.isArray(data.servers) || (data.repository !== undefined && !record(data.repository)) ||
      (data.way !== undefined && !['new', 'folder', 'git', 'example'].some(w => w === data.way)) ||
      (data.busy !== undefined && !['reading', 'fetching', 'checking', 'bringing-in', 'making'].some(b => b === data.busy))) {
    return fail('unavailable');
  }
  return success({ sitePresent: data.site !== null, selection: data.way ?? null,
    repositoryPresent: !!data.repository, busy: data.busy ?? null, freshness: 'unchecked' });
}

/** @param {Person | Agent} client @param {boolean} forSource */
async function status(client, forSource) {
  if (forSource && client.kind !== 'person') return fail('denied');
  const { status, said } = client.kind === 'person'
    ? await client.get(forSource ? '/api/source' : '/api/account')
    : await client.ask('/api/agent/site', {});
  if (status === 401 || status === 403) return fail('denied');
  if (status !== 200 || !record(said)) return fail('unavailable');
  if (forSource) return source(said);
  if (client.kind === 'person') {
    if (!Array.isArray(said.sessions)) return fail('unavailable');
    const current = said.sessions.filter(s => record(s) && s.current === true);
    if (current.length !== 1) return fail('denied');
    const until = expiry(current[0].until);
    return until === null ? fail('unavailable') : until <= Date.now() ? fail('denied')
      : success({ kind: client.kind, expiresAt: new Date(until).toISOString() });
  }
  if (said.status === 'denied' || said.status === 'fields-only') return fail('denied');
  const until = expiry(said.until);
  if (said.status !== 'ok' || typeof said.whole !== 'boolean' || typeof said.mayChange !== 'boolean' ||
      !Array.isArray(said.collections) || until === null) return fail('unavailable');
  return until <= Date.now() ? fail('denied') : success({ kind: client.kind,
    expiresAt: new Date(until).toISOString(), wholeSiteContent: said.whole,
    mayChangeDrafts: said.mayChange, visibleCollections: said.collections.length });
}

/** @param {Operations} api @param {string} verb */
async function discovery(api, verb) {
  const tools = await api.list();
  if (!Array.isArray(tools) || tools.length > 1024) return fail('unavailable');
  const names = new Set();
  for (const tool of tools) {
    if (!record(tool) || typeof tool.name !== 'string' || !/^[a-z][a-z0-9_]{0,119}_v[1-9][0-9]{0,5}$/.test(tool.name) ||
        names.has(tool.name)) return fail('unavailable');
    names.add(tool.name);
  }
  if (verb !== 'doctor --target test') {
    return success({ tools: [...names].filter(n => verb === 'mcp list' || manuals.includes(n)).sort() });
  }
  if (!names.has(health)) return fail('denied');
  // Authorize again at call time. Discovery is never an execution grant.
  const result = await api.call(health, {});
  if (!record(result)) return fail('unavailable');
  if (result.status === 'denied') return fail('denied');
  const out = result.output;
  if (result.status !== 'ok' || !record(out) || out.stage !== 'test' || out.major !== 1 ||
      out.component !== 'management' || out.vantage !== 'host') return fail('unavailable');
  if (out.status === 'unknown' && ['probe_unavailable', 'probe_stale'].some(r => r === out.reason)) {
    return success({ stage: 'test', status: 'unknown', reason: out.reason });
  }
  const now = Date.now();
  if (typeof out.checked !== 'number' || typeof out.expires !== 'number' ||
      !Number.isSafeInteger(out.checked) || !Number.isSafeInteger(out.expires) ||
      out.checked < 0 || out.checked > now || out.expires <= now ||
      !((out.status === 'healthy' && out.reason === 'probe_ok' && out.lastSuccess === out.checked) ||
        (out.status === 'degraded' && out.reason === 'probe_degraded' &&
          (out.lastSuccess === null || (typeof out.lastSuccess === 'number' && Number.isSafeInteger(out.lastSuccess) &&
            out.lastSuccess >= 0 && out.lastSuccess <= out.checked))))) return fail('unavailable');
  return success({ stage: 'test', status: out.status, reason: out.reason, checked: out.checked, expires: out.expires });
}

/** @param {readonly string[]} args @param {Resolve} resolve */
export async function connected(args, resolve) {
  const verb = verbs.find(v => {
    const words = [...v.split(' '), '--json'];
    return args.length === words.length && words.every((w, i) => args[i] === w);
  });
  if (!verb) return fail('usage');
  try {
    const client = await resolve();
    if (!client || (client.kind !== 'person' && client.kind !== 'agent')) return fail('denied');
    if (verb.endsWith(' status')) return await status(client, verb === 'source status');
    return client.operations ? await discovery(client.operations, verb) : fail('denied');
  } catch {
    return fail('unavailable');
  }
}
