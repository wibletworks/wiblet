// Trusted application composition only. No listener, package execution or key issuance.
import { isDeepStrictEqual } from 'node:util';
import type { DatabaseSync } from 'node:sqlite';
import { sourceOnly, store, type Acceptance, type Pin, type Selection, type Ticket, type Writer } from './store.mts';
import type { Attribution, Provider, Scope } from './provider.mts';

export type Registration = Readonly<{
  scope: Scope; page: Attribution; provider: Provider; consumer: Pin;
  workspace: string; packageDigest: string; revision: string;
}>;
type Navigation = Scope & Attribution & {
  kind: 'page.served'; surface: 'public'; major: 1; event: string;
};
type Origin = Readonly<{ db: DatabaseSync; scope: Scope; writer: Writer }>;
type Installed = Readonly<{
  reviewed: Registration;
  // Re-read the exact binding under the SQLite write lock. Missing or changed means off.
  current(): Registration | null;
  // Resolve consent for this exact host occurrence, never from request arguments.
  consent(event: string, kind: 'pageview' | 'conversion'): string | null;
  collector: Ticket;
}>;
export type Principal = Readonly<{ ticket: Ticket; sponsor: string; restrictions: string; approved: Selection }>;
type Resource = {
  installation: string; site: string; stage: Scope['stage']; workspace: string; destination: string;
  agent: string; sponsor: string; restrictions: string; resource: string;
  source: { kind: 'plugin'; packageDigest: string; binding: string };
};
export type Resolve = (scope: Resource, now: number) => Selection | null;
const digest = (v: string) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);

export function resource(r: Registration, p: Pick<Principal, 'ticket' | 'sponsor' | 'restrictions'>): Resource {
  const { installation, site, stage, instance } = r.scope;
  const { page, release, templateVersion, contentRevision } = r.page;
  return { installation, site, stage, workspace: r.workspace, destination: instance,
    agent: p.ticket.actor, sponsor: p.sponsor, restrictions: p.restrictions,
    resource: [page, release, templateVersion, contentRevision].join('/'),
    source: { kind: 'plugin', packageDigest: r.packageDigest, binding: r.revision } };
}

export function mount(origin: Origin, installed?: Installed, now: () => number = Date.now) {
  const { db, writer } = origin;
  const scope = structuredClone(origin.scope);
  const off = {
    intake: (fact: Acceptance) => sourceOnly(db, scope, writer, fact),
    served: (_fact: Navigation) => 'off' as const,
    next: () => 'off' as const,
    connect: (_principal: Principal, _resolve: Resolve) => null,
  };
  if (!installed) return off;
  try {
    const review = structuredClone(installed.reviewed);
    const collector = structuredClone(installed.collector);
    const active = () => db.isTransaction && isDeepStrictEqual(review, installed.current())
      && isDeepStrictEqual(collector, installed.collector);
    if (!isDeepStrictEqual(scope, review.scope) || !digest(review.packageDigest) || !digest(review.revision)
      || !review.workspace || !collector?.actor || !collector.grant) return off;
    const stage = store(db, review.provider, scope, review.page, review.consumer, review.revision, now,
      { workspace: review.workspace, packageDigest: review.packageDigest, existingOnly: true });
    function intake(fact: Acceptance) {
      return stage.intake(writer, fact, event => active() ? installed!.consent(event, 'conversion') : null, collector);
    }
    function served(fact: Navigation) {
      const event = fact?.event;
      if (typeof event !== 'string' || !/^[a-f0-9]{32}$/.test(event)
        || !isDeepStrictEqual(fact, { ...scope, ...review.page, event, kind: 'page.served', surface: 'public', major: 1 })) {
        return 'off';
      }
      return stage.servedOnce(event, collector, () => active() ? installed!.consent(event, 'pageview') : null);
    }
    function connect(principal: Principal, resolve: Resolve) {
      const p = structuredClone(principal);
      if (!p.sponsor || p.sponsor === p.ticket.actor || !digest(p.restrictions)) return null;
      const caller = stage.registeredSession(p.ticket, p.approved, context => {
        if (!active()) return null;
        const current = resolve(resource(review, p), context.now);
        return active() ? current : null;
      });
      // Host dispatches only after authentication. No target, authority or operation override.
      async function api(request: Request) {
        const fail = () => Response.json({ status: 'invalid' }, { status: 400 });
        const url = new URL(request.url);
        if (request.method !== 'POST' || url.pathname !== '/api/analytics' || url.search || url.hash
          || request.headers.get('content-type') !== 'application/json') return fail();
        let body;
        try { body = await request.json(); } catch { return fail(); }
        const result = caller.api(body);
        const status = { ok: 200, denied: 403, invalid: 400, conflict: 409, unavailable: 503 }[result.status];
        return Response.json(result, { status, headers: { 'cache-control': 'no-store' } });
      }
      return Object.freeze({ api, handoff: caller.handoff, admin: caller.admin, cli: caller.cli, mcp: caller.mcp });
    }
    return { intake, served, connect,
      next: () => stage.next(collector, active, (event, epoch, kind) => installed.consent(event, kind) === epoch) };
  } catch {
    // An optional incompatible package must not disable the source-owned receipt path.
    return off;
  }
}
