import type { Host } from '../../../internal/persistence/gateway.ts';
import type { Session } from './identity.ts';
import { agentAccess } from './agents.ts';
import { installedCredentials } from './agent-credentials.ts';

// The legacy API stays available on fixed sites. Only installed, enrolled owners
// can use the permanent granular term or replace an existing raw credential.
export function installedAgentAccess(host: Host, session: Session, site: string, management?: Host) {
  const legacy = agentAccess(host, session.actor, site);
  const service = management && installedCredentials(management, site, { session });
  return {
    ...legacy,
    async list() {
      if (!management) return legacy.list();
      return management.transact(async value => {
        const list = await agentAccess({ transact: run => run(value) }, session.actor, site).list();
        if (list.agents.some(a => Object(a).preset === 'owner-v1') &&
            await value("SELECT to_regclass('installation.owner_enrolments')::text",[])) {
          const ids = await value(`SELECT coalesce(json_agg(e.actor),'[]')::text
            FROM installation.owner_enrolments e JOIN drafts.delegations d ON d.actor=e.actor
            WHERE d.site=$1 AND e.stage='test' AND e.workspace='main'`,[site]);
          const bound = new Set<string>(JSON.parse(ids!));
          list.agents = list.agents.map(a => Object(a).preset === 'owner-v1' && bound.has(Object(a).id)
            ? { ...Object(a), preset: 'test-owner' } : a);
        }
        if (!list.owner || await value('SELECT installation.site()', []) !== site ||
            await value('SELECT identity.hold_agent_session($1,$2)', [session.id,session.actor]) !== 't' ||
            !await value('SELECT hold_credential_owner($1,$2)', [site,session.actor])) return list;
        // Full Owner remains unavailable until the complete owner surface is installed.
        return { ...list, capabilities: { neverExpires: true } };
      });
    },
    async issue(body: unknown) {
      if (Object.hasOwn(Object(body), 'preset')) return 'invalid' as const;
      if (!service || Object(body).hours !== 'never') return legacy.issue(body);
      const result = await service.issue(body);
      if (result.status === 'issued' && result.token)
        return { id: result.id, expiresAt: result.expiresAt, token: result.token };
      if (result.status === 'invalid' || result.status === 'denied' || result.status === 'repeated') return result.status;
      throw new Error('Unknown credential outcome');
    },
    async rotate(target: string, body: unknown) {
      if (!service) return 'denied' as const;
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.hasOwn(body,'target')) return 'invalid' as const;
      const result = await service.rotate({ ...body, target });
      if (result.status === 'rotated' && result.token) return result;
      if (result.status === 'invalid' || result.status === 'denied' || result.status === 'repeated') return result.status;
      throw new Error('Unknown credential outcome');
    },
  };
}
