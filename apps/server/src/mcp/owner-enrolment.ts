import type { Pool } from 'pg';
import { isDeepStrictEqual } from 'node:util';
import { PEOPLE_TURN, sessionHost } from '../database.ts';
import type { Identity } from '../identity.ts';
import { installedCredentials } from '../agent-credentials.ts';
import { registeredIssuer } from './generation.ts';
import { deployment, registeredClient, registration, type Deployment, type Registration } from './registered-client.ts';

import type { GuideRegistry } from '../installed-manual.ts';
import type { ApprovedIssuer } from './installed-https.ts';
import type { Value } from '../../../../internal/persistence/gateway.ts';

export type TestLease = { registry: GuideRegistry; signal: AbortSignal };
async function release(value: Value, site: string, lease: TestLease) {
  if (lease.signal.aborted) return;
  const held = await lease.registry.withCurrent(value,site,'test',async b =>
    b.state === 'active' && b.site === site && b.stage === 'test' && Number.isSafeInteger(b.generation) &&
    b.generation > 0 && /^[0-9a-f]{64}$/.test(b.release) ? { generation: b.generation, release: b.release } : undefined);
  return lease.signal.aborted ? undefined : held;
}

// currentIssued calls readIssued on consent, discovery, and before and after each operation.
export function privateTestIssuer(source: ApprovedIssuer, lease: TestLease): ApprovedIssuer {
  return { ...source, async readIssued(value,grant) {
    const row = await source.readIssued(value,grant);
    if (!row || row.mode !== 'owner-v1' || row.principal.stage !== 'test') return null;
    const { site, sponsor } = row.principal;
    if (!await release(value,site,lease) ||
        await value('SELECT installation.hold_private_test($1,$2)',[site,sponsor]) !== 't' || lease.signal.aborted) return null;
    return row;
  } };
}

const path = '/api/agents/test-connection';
class Refused extends Error {}
function reply(status: number, data: unknown) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

// Private Test only. Mount behind the ordinary bounded management request reader.
// Neither the owner nor the client nor the stage is selected by the request.
export function testConnection(drafts: Pool, identity: Pick<Identity,'current'>, selected: Deployment, input: Registration,
    management: string, lease: TestLease) {
  const target = deployment(selected), client = registration(input);
  const source = registeredIssuer(target,client), approved = registeredClient(client);
  const { installation, workspace, site, stage } = target;
  const { clientId, resource, callback } = client;
  const details = Object.freeze({ installation, workspace, site, stage, clientId, resource, callback, authority: 'test-owner' });
  return async (request: Request) => {
    const url = new URL(request.url);
    if (url.pathname !== path) return null;
    const write = request.method === 'POST';
    if (url.origin !== management || lease.signal.aborted || url.search || request.headers.has('authorization') ||
        (!write && request.method !== 'GET') || request.headers.get('x-wiblet-review') !== 'test-owner' ||
        (write && (request.headers.get('origin') !== management ||
          request.headers.get('content-type')?.split(';')[0] !== 'application/json'))) return reply(403, { status: 'denied' });
    try {
      const session = await identity.current(request.headers);
      if (!session) return reply(401, { status: 'sign-in' });
      const body = write ? await request.json().catch(() => null) : null;
      const { operationId, hours, review: submitted } = (body ?? {}) as Record<string,unknown>;
      if (write && (!isDeepStrictEqual(body, { review: submitted, operationId, hours, confirm: true }) ||
          typeof operationId !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(operationId) ||
          (hours !== 'never' && !(typeof hours === 'number' && Number.isInteger(hours) && hours >= 1 && hours <= 720)))) return reply(422, { status: 'invalid' });
      return await sessionHost(drafts,session,PEOPLE_TURN).transact(async value => {
        const hold = async () => {
          const epoch = await value('SELECT installation.hold_test_enrolment($1,$2,$3)', [site,session.actor,session.id]);
          if (!epoch || !/^[1-9]\d*:[1-9]\d*$/.test(epoch) || !await approved(value,target,session.actor,clientId))
            throw new Refused();
          return epoch;
        };
        const before = await hold();
        const response = await lease.registry.withCurrent(value,site,'test',async b => {
          if (lease.signal.aborted || b.state !== 'active' || b.site !== site || b.stage !== 'test' ||
              !Number.isSafeInteger(b.generation) || b.generation < 1 || !/^[0-9a-f]{64}$/.test(b.release)) throw new Refused();
          const stamp = { generation: b.generation, release: b.release };
          const review = { ...details, ...stamp };
          if (write && !isDeepStrictEqual(submitted,review)) throw new Refused();
          if (!write) return reply(200, review);
          const service = installedCredentials({ transact: run => run(value) },site,{ session });
          const issued = await service.issue({ operationId, client: clientId, hours, preset: 'owner-v1' });
          if (issued.status === 'repeated') throw Error('Check the original request');
          if (issued.status !== 'issued') throw new Refused();
          const grant = await value(`INSERT INTO installation.owner_enrolments(actor,installation,workspace,stage,client_id)
            VALUES ($1,$2,$3,$4,$5) RETURNING grant_id`, [issued.id,installation,workspace,stage,clientId]);
          const current = grant && await source.readIssued(value,grant);
          if (!current || current.principal.agent !== issued.id || current.principal.sponsor !== session.actor ||
              before !== String(current.ownerEpoch) + ':' + String(current.credentialsEpoch) ||
              await hold() !== before || lease.signal.aborted)
            throw new Refused();
          return reply(201, { grant, resource, expiresAt: issued.expiresAt });
        });
        if (!response || lease.signal.aborted) throw new Refused();
        return response;
      });
    } catch (error) {
      return error instanceof Refused ? reply(403, { status: 'denied' }) : reply(503, { status: 'unknown' });
    }
  };
}
