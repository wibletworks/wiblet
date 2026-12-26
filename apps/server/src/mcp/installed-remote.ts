import type { Pool } from 'pg';
import { draftsHost, PEOPLE_TURN } from '../database.ts';
import { betterAuthIdentity, identityOptions, type Identity } from '../identity.ts';
import type { Host } from '../../../../internal/persistence/gateway.ts';
import { installedCredentialTools, type CredentialIssuer } from './installed-credentials.ts';
import { clientDocuments, remoteManagement, type BrowserPage } from './oauth.ts';
import { endpoints } from './network.ts';

type Target = Parameters<typeof installedCredentialTools>[1];
export function credentialAdmission(identity: Pick<Identity,'current'>, database: Host, site: string) {
  return async (headers: Headers) => {
    const session = await identity.current(headers);
    if (!session) return null;
    const { id, actor } = session;
    return database.transact(async value => {
      if (await value('SELECT installation.site()',[]) !== site ||
          await value('SELECT identity.hold_agent_session($1,$2)',[id,actor]) !== 't' ||
          !await value('SELECT hold_credential_owner($1,$2)',[site,actor])) return null;
      return { id, actor };
    });
  };
}

// For the private HTTPS management listener only. Never fall through to the
// local Workbench's password-only session or accept a client-supplied issuer.
export function installedRemote(settings: {
  origin: string; identity: Pool; drafts: Pool; secret: string; target: Target;
  callbacks: readonly string[]; issuer: CredentialIssuer;
  render: (page: BrowserPage) => Promise<string>;
}) {
  const { origin, identity, drafts, secret, target, callbacks, issuer, render } = settings;
  endpoints(origin);
  if (!issuer?.hold || !render || !callbacks.length) throw Error('Incomplete private management configuration');
  const database = draftsHost(drafts,async value => { await value(PEOPLE_TURN,[]); });
  const admit = credentialAdmission(betterAuthIdentity(identity,origin,secret),database,target.site);
  return remoteManagement(identityOptions(identity,origin,secret,false),origin,callbacks,
    installedCredentialTools(database,target,issuer),clientDocuments([]),render,admit);
}
