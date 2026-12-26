import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import type { Pool } from 'pg';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import type { Value } from '../../../internal/persistence/gateway.ts';
import { PEOPLE_TURN } from '../src/database.ts';
import { providerSettingsRoute } from '../src/provider-settings-route.ts';
import { providerSession, type ProviderHost } from '../src/provider-settings.ts';

const root = fileURLToPath(new URL('../../../plugins/resend/', import.meta.url));
const files = new Map(readdirSync(root, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => {
  const path = join(f.parentPath, f.name);
  return [relative(root, path), readFileSync(path)] as const;
}));
const provider = { ...validatePlugins([files])[0]!, contract: 1 as const };
const { provides } = JSON.parse(files.get('plugin.json')!.toString());
const scope = { site: 'site', stage: 'test' } as const;
const origin = 'https://admin.invalid';
export function settingsKit() {
  const authority = new AbortController();
  const state = { owner: true, session: true, ready: true, audit: true, device: true, drift: false, commits: 0,
    onWrite: () => {}, profile: 'e'.repeat(64), authority };
  const audit: Array<Parameters<ProviderHost['hold']>[1]> = [];
  let policy = { generation: 1, configured: false, selected: false };
  let pending = policy, records = audit.length;
  const begin = () => { pending = policy; records = audit.length; };
  const commit = () => { policy = pending; state.commits++; };
  const rollback = () => { audit.length = records; pending = policy; };
  const host: ProviderHost = { async hold(_value, target) {
    if (target.human !== 'owner' || target.site !== scope.site || target.stage !== scope.stage || !state.device) return;
    const { generation, configured, selected } = pending;
    return {
      registry: { ...scope, generation, registrations: [{ ...scope, pin: provider, installed: true, enabled: true, provides }],
        bindings: selected ? [{ ...scope, service: 'email.transactional', major: 1, provider, generation }] : [], ownerGrants: [] },
      provider, files: state.drift ? new Map(files).set('extra', Buffer.from('changed')) : files,
      profile: state.profile, configured, ready: state.ready, withdrawn: authority.signal,
      async current() { return state.device; },
      async write(expected, next) {
        if (pending.generation !== expected) return false;
        pending = next;
        state.onWrite();
        return true;
      },
      async audit() { audit.push(target); return state.audit; },
    };
  } };
  const value: Value = async sql => {
    if (sql === PEOPLE_TURN) return;
    if (sql === 'SELECT installation.site()') return scope.site;
    if (sql.includes('hold_session')) return state.session && (!sql.includes('releases.owns') || state.owner) ? 't' : 'f';
    throw Error('Unexpected statement');
  };
  const pool = { async connect() { return {
    on() {}, off() {}, release(error: unknown) { if (error) rollback(); },
    async query(q: string | {text: string; values: string[]}) {
      if (typeof q !== 'string') return { rows: [[await value(q.text, q.values)]] };
      if (q.startsWith('BEGIN')) begin();
      else if (q === 'COMMIT') commit();
      else throw Error('Unexpected transaction');
      return { command: q };
    },
  }; } } as unknown as Pool;
  const args: Parameters<typeof providerSession> = [pool, { current: async () => state.session ? { id: 'session', actor: 'owner', name: 'Example' } : null }, origin, host];
  const endpoint = providerSession(...args);
  const route = providerSettingsRoute(...args);
  const human = (action: string, input: unknown = { stage: 'test' }, headers: Record<string,string> = {}) =>
    endpoint(new Request(origin + '/api/plugins/email/' + action, { method: 'POST',
      headers: { origin, 'content-type': 'application/json', ...headers } }), JSON.stringify(input));
  return { route, state, host, human, audit, begin, commit, rollback, policy: () => policy, provider };
}
