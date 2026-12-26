// Host-side building blocks. Do not load these from a project or expose a URL option.
import { randomUUID } from 'node:crypto';

function requireValid(condition) {
  if (!condition) throw Error('Invalid private session');
}

// For a short-lived trusted host process only. No persistence across invocations.
export function ephemeralVault() {
  const records = new Map();
  let closed = false;
  function current(key) {
    requireValid(!closed && typeof key === 'string' && key.length > 0);
    const record = records.get(key);
    if (record && record.value.until <= Date.now()) records.delete(key);
    return records.get(key) ?? null;
  }
  return Object.freeze({
    read: current,
    compareAndSwap(key, revision, next) {
      if ((current(key)?.revision ?? null) !== revision) return false;
      if (next === null) return records.delete(key);
      const { bearer, until } = next;
      requireValid(next.key === key && typeof bearer === 'string' && bearer.length > 0 &&
        Number.isSafeInteger(until) && until > Date.now() && until <= Date.now() + 300000);
      records.set(key, Object.freeze({ revision: randomUUID(), value: Object.freeze({ key, bearer, until }) }));
      return true;
    },
    close() { records.clear(); closed = true; },
  });
}

// Attach to an already bound literal loopback listener before opening the browser.
// The host supplies the address from the socket and Host values from raw headers.
// Do not pass proxy-derived addresses, normalised request paths or flattened headers.
export function callbackGuard(authorization, origin, callback, now = Date.now) {
  const auth = new URL(authorization), target = new URL(callback);
  const state = auth.searchParams.get('state'), issuer = origin + '/api/auth';
  requireValid(callback === target.href && target.protocol === 'http:' &&
    ['localhost','127.0.0.1','[::1]'].includes(target.hostname) &&
    target.pathname === '/callback' && !target.username && !target.password &&
    !target.search && !target.hash && Number(target.port) >= 1024 &&
    auth.protocol === 'https:' && !auth.username && !auth.password && !auth.hash &&
    auth.origin + auth.pathname === issuer + '/oauth2/authorize' &&
    new Set(auth.searchParams.keys()).size === auth.searchParams.size &&
    auth.searchParams.get('redirect_uri') === callback && auth.searchParams.get('resource') === origin + '/mcp' &&
    auth.searchParams.get('code_challenge_method') === 'S256' && state);
  let consumed = false;
  const deadline = now() + 300000;
  return ({ method, peer, hosts, path }) => {
    if (consumed || now() >= deadline || method !== 'GET' || !['127.0.0.1','::1'].includes(peer) ||
        (target.hostname !== 'localhost' && target.hostname !== (peer === '::1' ? '[::1]' : peer)) ||
        !Array.isArray(hosts) || hosts.length !== 1 || hosts[0] !== target.host ||
        typeof path !== 'string' || !/^\/callback\?[!-~]{1,8192}$/.test(path) || path.includes('#')) return null;
    const raw = target.origin + path;
    const q = new URL(raw).searchParams;
    if (q.size !== 3 || q.get('state') !== state || q.get('iss') !== issuer || !q.get('code')) return null;
    consumed = true;
    return raw;
  };
}
