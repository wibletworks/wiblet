// Trusted Test supervisor only. No browser route, activation, signing or provider dispatch.
import { isDeepStrictEqual as same } from 'node:util';
import { inspectProjectPlugins, readProjectPluginLock } from '../../../internal/plugin/project-lock.mts';
import { requestAcquisition, type Host, type Inputs } from '../../../tools/plugin-sdk/acquisition.mts';
import { reviewIntent, writeIntent, type Boundary } from '../../../tools/plugin-sdk/intent-writer.mts';
import { managementRoute } from '../../../tools/plugin-sdk/management.mts';
import { ownerAdmission } from './test-off-supervisor.ts';

type Pair = ReturnType<Boundary['paired']>;
type Source = {
  owner: Parameters<typeof ownerAdmission>[0];
  kit: Pick<typeof import('../../../tools/plugin-sdk/index.mjs'), 'planProject'>;
  input: Inputs;
  request: string;
  signal: AbortSignal;
  // An independently held installation and physical Test binding.
  paired(): Pair & { system: string };
  open(role: 'off_writer'): ReturnType<Boundary['connect']>;
};
function need(value: unknown): asserts value {
  if (!value) throw Error('Analytics acquisition unavailable');
}

// The owner may sign only the ordinary acquisition bytes. The resulting
// PostgreSQL receipt is separate from any Bridge delivery decision.
export async function prepareAnalyticsOff(source: Source) {
  const { request, signal, open, paired } = source;
  const input = structuredClone(source.input);
  const { site, stage, database, epoch, generation } = input.scope;
  const pair = paired.call(source);
  const { installation, publicKey, system, owner } = pair;
  const { auth, session } = ownerAdmission(source.owner, site);
  const current = () => {
    const p = paired.call(source);
    need(!signal.aborted && source.signal === signal && source.request === request &&
      source.open === open && source.paired === paired && p.ready === true && p.owner === owner && p.owner === session.actor &&
      p.site === site && p.stage === 'test' && p.name === database && p.epoch === epoch &&
      p.installation === installation && p.system === system && /^[1-9][0-9]{18}$/.test(system) &&
      publicKey.type === 'public' && publicKey.asymmetricKeyType === 'ed25519' && publicKey.equals(p.publicKey));
    return p;
  };
  current();
  const lock = readProjectPluginLock(input.manifest);
  const entry = lock.plugins[0], capture = input.captures[0];
  need(stage === 'test' && input.configuredGit.length === 0 && lock.plugins.length === 1 &&
    entry?.required && entry.source.kind === 'local' && input.captures.length === 1 &&
    capture?.origin === 'source' && capture.id === entry.id && !input.inventory.some(p => p.id === entry.id));
  const host: Host = { readProjectPluginLock, inspectProjectPlugins, isAddress: () => false,
    planProject: source.kit.planProject };
  const snapshot = { input, repositories: new Map() };
  const plan = requestAcquisition(host, input, snapshot.repositories);
  const item = inspectProjectPlugins(input);
  need(plan.status === 'pending-owner' && plan.identity === request && item.status === 'ready' &&
    item.packages.length === 1 && item.packages[0]?.action === 'acquire-off' &&
    same(item.packages[0].requested.services, { uses: [], provides: [{ service: 'analytics.events', major: 1 }] }));
  const boundary: Boundary = {
    auth, paired: current,
    async connect() {
      current();
      const db = await open.call(source, 'off_writer');
      try {
        const result = await db.query(`SELECT plugin_off.target($1,$2,$3) AS ok
          WHERE current_user=session_user AND session_user='off_writer'
          AND current_database()='wiblet_test' AND inet_server_addr() IS NULL
          AND current_setting('listen_addresses')='' AND NOT pg_is_in_recovery()
          AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
          AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname=session_user
            AND r.rolcanlogin AND r.rolconnlimit=5
            AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
            AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=r.oid OR roleid=r.oid)
            AND NOT has_schema_privilege(r.oid,'live','USAGE')
            AND NOT has_database_privilege(r.oid,current_database(),'CREATE,TEMP')
            AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_database d WHERE d.datallowconn
              AND d.datname<>current_database() AND has_database_privilege(r.oid,d.oid,'CONNECT')))`, [database, epoch, system]);
        need(result.rowCount === 1 && result.rows[0]?.ok === true);
        current();
        return db;
      } catch { db.release(true); throw Error('Test binding unavailable'); }
    },
  };
  const intent = await managementRoute({ host, snapshot(place, target) {
    current();
    need(place === site && target === stage);
    return snapshot;
  } }, auth, '/api/plugin-off/test/intent', JSON.stringify(request));
  need(intent.status === 'recorded');
  current();
  const review = await reviewIntent(host, boundary, snapshot, request);
  current();
  need(review.request.review.digest === item.digest);
  let attempted = false;
  return { message: Buffer.from(review.message), async record(signature: string) {
    need(!attempted);
    attempted = true;
    current();
    const receipt = await writeIntent(host, boundary, snapshot, review.ticket, signature);
    try {
      current();
      need(receipt.generation === generation + 1);
      return { ...receipt, activation: false, grants: false, provider: false } as const;
    } catch { throw Error('Inactive acquisition outcome unknown.'); }
  } };
}
