// Server-only route. An intent never authorizes a fetch, signature, job, grant or activation.
import { requestAcquisition, type Host, type Inputs, type Repository } from './acquisition.mts';
type Stage = Inputs['scope']['stage'];
type Session = { id: string; actor: string; name: string };
type Value = (sql: string, values: string[]) => Promise<string | undefined>;
type Transaction = { transact<T>(run: (value: Value) => Promise<T>): Promise<T> };
export type Management = {
  host: Host;
  // Read only already captured bytes for the exact pinned stage. Never initiate transport.
  snapshot(site: string, stage: Stage): { input: Inputs; repositories: ReadonlyMap<string, Repository> };
};
export type Admission = {
  current(): Promise<Session | null>;
  site(): Promise<string | undefined>;
  held(session: Session): Transaction;
};
const hash = /^[0-9a-f]{64}$/;
const closed = { v: 1, activation: false, approval: false, grants: false, registered: false } as const;
const denied = { status: 'unavailable' } as const;
function parts(version: string) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error();
  return version.split('.').map(n => BigInt(n));
}
function older(next: string, previous: string) {
  const a = parts(next), b = parts(previous);
  for (const i of [0,1,2]) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
}

export async function managementRoute(config: Management, auth: Admission, path: string, body: string) {
  try {
    const match = /^\/api\/plugin-off\/(dev|test|production)\/(status|intent|withdraw)$/.exec(path);
    if (!match || body.length > 96) return denied;
    const stage = match[1] as Stage, action = match[2]!;
    const wanted: unknown = JSON.parse(body);
    if (action === 'status' ? wanted !== null : typeof wanted !== 'string' || !hash.test(wanted)) return denied;
    const session = await auth.current();
    if (!session) return denied;
    const site = await auth.site();
    if (!site) return denied;
    return await auth.held(session).transact(async value => {
      const query = (op: string, digest: string) => value(
        "SELECT installation.plugin_intent($1,$2,$3,$4,$5,nullif($6,''))",
        [session.id, session.actor, site, stage, op, digest]);
      const prior = await query('status', '');
      if (!prior || (prior !== 'empty' && !hash.test(prior))) return denied;
      if (action === 'withdraw') {
        if (prior !== wanted || await query(action, prior) !== 'withdrawn') return denied;
        return { ...closed, status: 'withdrawn' };
      }
      const pending = prior === 'empty' ? null : prior;
      let identity: string | null = null, status = 'blocked';
      try {
        const { input, repositories } = config.snapshot(site, stage);
        if (input.scope.site !== site || input.scope.stage !== stage || input.inventory.some(i => i.state !== 'off')) throw Error();
        const plan = requestAcquisition(config.host, input, repositories);
        if (plan.entries.some(e => input.inventory.some(p => p.id === e.id && older(e.version,p.version)))) throw Error();
        status = plan.status;
        if (plan.status === 'pending-owner') identity = plan.identity;
      } catch { status = 'unavailable'; }
      if (action === 'status') {
        if (identity) {
          const eligibility = await query('eligible', identity);
          if (eligibility === 'withdrawn') { identity = null; status = 'withdrawn'; }
          else if (eligibility !== 'eligible') return denied;
        }
        if (await query('status', '') !== prior) return denied;
        return { ...closed, status, identity, pending };
      }
      if (!identity || identity !== wanted || (pending && pending !== identity)) return denied;
      if (await query('intent', identity) !== 'recorded') return denied;
      return { ...closed, status: 'recorded', pending: identity };
    });
  } catch { return denied; }
}
