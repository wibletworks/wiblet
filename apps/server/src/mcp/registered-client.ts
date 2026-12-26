import type { Value } from '../../../../internal/persistence/gateway.ts';
import { endpoints } from './network.ts';

export type Deployment = Readonly<{ installation:string; site:string; workspace:string; stage:'test' }>;
export type Registration = Readonly<{ origin:string; callback:string; clientId:string }>;

export function deployment(input: Deployment) {
  const { installation, site, workspace, stage } = input;
  if (stage!=='test' || !installation.trim() || !site.trim() || !workspace.trim()) throw Error('Invalid Test deployment');
  return Object.freeze({ installation, site, workspace, stage });
}

export function registration(input: Registration) {
  const { origin, callback, clientId } = input;
  const { resource } = endpoints(origin);
  const url = new URL(callback);
  if (url.href !== callback || url.username || url.password || /[#*]/.test(callback) ||
      !(url.protocol === 'https:' || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:[1-9]\d{0,4})?\//.test(callback)) ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(clientId)) throw Error('Invalid installed public client');
  return Object.freeze({ origin, resource, callback, clientId });
}

/** One trusted public client. Approval is held inside the issuer transaction, never cached. */
export function registeredClient(input: Registration) {
  const { resource, callback, clientId } = registration(input);
  return async (value: Value, target: Deployment, actor: string, client: string) => {
    const { installation, workspace, site, stage } = target;
    if (client !== clientId || stage !== 'test' || !actor.trim()) return false;
    return await value('SELECT installation.hold_test_client($1,$2,$3,$4,$5,$6,$7,$8)',
      [installation,workspace,site,stage,actor,client,resource,callback]) === 't' &&
      await value('SELECT identity.hold_test_registration($1,$2,$3,$4)',[actor,client,resource,callback]) === 't';
  };
}
