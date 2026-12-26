// Installation setup only. Never pass this object or the writer to serving code.
import { readFileSync } from 'node:fs';
import { betterAuth } from 'better-auth';
import type { Pool } from 'pg';
import { PEOPLE_TURN, draftsHost } from '../database.ts';
import { createIdentityTables, identitySetupOptions } from '../identity.ts';
import { strictIdentity } from '../strict-identity.ts';
import { authenticatorSchema, enrolmentSchema } from '../authenticator.ts';
import { registration, registeredClient, deployment, type Deployment, type Registration } from './registered-client.ts';

const migration = (name: string) => readFileSync(new URL(name+'.sql',import.meta.url),'utf8');

export function prepareRegistration(pools: { writer: Pool; identity: Pool },
    selected: Deployment, input: Registration, secret: string) {
  const target = deployment(selected);
  const { site, stage, installation, workspace } = target;
  const config = registration(input);
  const { clientId, resource, callback, origin } = config;
  const { writer, identity } = pools;
  const policy = registeredClient(config);
  const turn = draftsHost(writer,async value=>{ await value(PEOPLE_TURN,[]); });
  async function check() {
    const { rows } = await writer.query(`SELECT id::text, current_database() AS db, pg_postmaster_start_time() AS started
      FROM installation.installation WHERE current_user='postgres' AND session_user=current_user`);
    const login = await identity.query(`SELECT current_database() AS db, pg_postmaster_start_time() AS started
      WHERE current_user='wiblet_identity' AND session_user=current_user AND current_schema()='identity'`);
    if (rows.length!==1 || rows[0].id!==installation || login.rows.length!==1 ||
        login.rows[0].db!==rows[0].db || +login.rows[0].started!==+rows[0].started) throw Error('Wrong installation or login');
  }
  return Object.freeze({
    async prepareEnrolment() {
      await check();
      await identity.query(enrolmentSchema);
    },
    async migrate() {
      await check();
      await createIdentityTables(identity,secret,origin);
      await identity.query(authenticatorSchema+';\n'+migration('registered-identity'));
      await writer.query(migration('registered-client'));
    },
    async register() {
      await check();
      const ready=await identity.query('SELECT singleton FROM identity.wiblet_strict_sessions WHERE singleton');
      if (ready.rowCount!==1) throw Error('Strict admission is not active');
      const options = await identitySetupOptions(identity,secret,origin);
      const { adapter } = await betterAuth(options).$context;
      await adapter.transaction(async tx=>{
        const now = new Date();
        const row = await tx.create({ model:'oauthClient', forceAllowId:true, data:{
          id:clientId,clientId,name:clientId,scopes:['mcp','offline_access'],redirectUris:[callback],
          grantTypes:['authorization_code','refresh_token'],responseTypes:['code'],tokenEndpointAuthMethod:'none',
          disabled:false,skipConsent:false,requirePKCE:true,createdAt:now,updatedAt:now } });
        if (row.id!==clientId) throw Error('Unexpected client registration');
        await tx.create({model:'oauthClientResource',data:{clientId,resourceId:resource,createdAt:now}});
      });
    },
    // Separate installation-writer decision, never called from registration, consent, CLI or an MCP tool.
    async approve(headers: Headers) {
      const held = new Headers(headers);
      if (held.get('origin')!==origin) return false;
      await check();
      const management = strictIdentity(identity,origin,secret);
      const session = await management.current(held);
      if (!session) return false;
      const { actor } = session;
      return turn.transact(async value=>{
        const inserted = await value(`INSERT INTO installation.test_oauth_clients
          (client,installation,workspace,site,stage,creator,tenure,credentials,resource,callback)
          SELECT $1,i.id,$3,s.id,$5,o.actor,o.owner_epoch,o.credentials_epoch,$7,$8
          FROM installation.installation i CROSS JOIN installation.sites s JOIN drafts.site_owners o ON o.site=s.id
          WHERE i.id::text=$2 AND i.claimed_at IS NOT NULL AND s.id=$4 AND o.actor=$6
          ON CONFLICT DO NOTHING RETURNING client`,[clientId,installation,workspace,site,stage,actor,resource,callback]);
        if (inserted!==clientId) return false;
        // Do not invoke the identity-owned function with installation writer authority.
        await value('SET LOCAL ROLE wiblet_drafts',[]);
        // The ordinary writer driver parses booleans, the drafts driver returns raw text.
        const text: typeof value = async (statement,args) => {
          const result: unknown = await value(statement,args);
          return result===true ? 't' : result===false ? 'f' : result as string | undefined;
        };
        if (await text('SELECT identity.hold_strict_session($1, $2)',[session.id,actor])!=='t' ||
            !await policy(text,target,actor,clientId)) throw Error('Client approval refused');
        const now = await management.current(held);
        if (now?.actor!==actor || now.id!==session.id) throw Error('Admission ended');
        return true;
      });
    },
    // Operator withdrawal applies to all current references, including descendants on this client.
    async withdraw() {
      await check();
      return turn.transact(async value=>
        await value(`UPDATE installation.test_oauth_clients SET withdrawn=clock_timestamp()
          WHERE client=$1 AND installation::text=$2 AND workspace=$3 AND site=$4 AND stage=$5
          AND resource=$6 AND callback=$7 AND withdrawn IS NULL RETURNING client`,
          [clientId,installation,workspace,site,stage,resource,callback])===clientId);
    },
  });
}
