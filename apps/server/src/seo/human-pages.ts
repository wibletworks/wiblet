// The page checks of a private Test release, for a signed-in owner in the Workbench: what may be listed, and the five requests.
// The release, scope and person always come from the held session and the held release, never from what was sent.
import { createHmac, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import type { Value } from '../../../../internal/persistence/gateway.ts';
import { canonical } from '../../../../internal/publishing/delivery.ts';
import { PEOPLE_TURN, sessionHost, SignedOut } from '../database.ts';
import type { Identity, Session } from '../identity.ts';
import { approvedPagesHttp, approvedPagesOperation } from './approved-pages-contract.ts';
import { storedPagesTransaction } from './approved-pages-store.ts';
import { draftMetadata, testOwnerSeo, type SeoReview } from './installed-seo.ts';

const ACTIONS = { [approvedPagesHttp.path]: 'pages', '/api/seo/audit': 'audit', '/api/seo/inspect': 'inspect', '/api/seo/edit': 'edit', '/api/seo/site-audit': 'siteAudit' } as const;
export const isSeoPath = (path: string): path is keyof typeof ACTIONS => Object.hasOwn(ACTIONS, path);
/** A description of 8,192 characters fits, also when each of them is escaped. */
export const SEO_BODY = 65_536;
export interface SeoOffer { revision: string; installation: string; release: string; fields: { path: string; field: 'title' | 'description' }[] }
/** The Workbench reads no more fields than this. Which may be written is looked up again after a minute. */
const MOST = 400, FRESH = 60_000, KEPT = 200;

class No extends Error {}
/** Undefined for a refusal. A session that is over and a database that failed are something else, and are passed on. */
const unless = <T>(asked: Promise<T>) => asked.catch(error => { if (error instanceof SignedOut || error?.code) throw error; return undefined; });

/** `review` is the installed Test stage’s own, from its supervisor. `site` says which site is installed now. */
export function humanSeo({ pool, installation, site: siteNow, review }: { pool: Pool; installation: string; site(): Promise<string | undefined>; review: SeoReview }) {
  const key = randomBytes(32); // Another run of the server may have other rules, so nothing it offered before counts.
  const known = new Map<string, { revision: string; at: number; fields: SeoOffer['fields'] | null }>();
  const who = (session: Session, site: string) => Object.freeze({ installation, site, workspace: 'main' as const, stage: 'test' as const, agent: session.actor, sponsor: session.actor, grant: 'test-owner-session', client: 'workbench' });
  const host = (session: Session) => sessionHost(pool, session, PEOPLE_TURN);
  const holds = (session: Session, site: string) => async (v: Value) => await v('SELECT installation.site()', []) === site && await v('SELECT identity.hold_session($1, $2)', [session.id, session.actor]) === 't';

  /** What stands now, without reading a page or leaving a receipt. The revision changes with the session, the release, its approval and the authority, never with a draft. */
  async function standing(v: Value, session: Session, site: string) {
    const p = who(session, site), person = { kind: 'person' as const, actor: p.agent, sponsor: p.sponsor };
    if (await v('SELECT releases.owns($1,$2)', [site, session.actor]) !== 't' || !await holds(session, site)(v)) throw new No();
    const held = await review(v, p, { ...approvedPagesOperation } as unknown as Parameters<SeoReview>[2], undefined);
    if (!held || !await held.current()) throw new No();
    const scope = { ...p, destination: p.stage, resource: held.release, restrictions: held.pin, source: { kind: 'core' as const, revision: approvedPagesOperation.revision } };
    const epoch = await held.host.authorize(v, person, scope);
    if (!epoch) throw new No();
    const revision = createHmac('sha256', key).update(canonical([installation, site, session.id, session.actor, held.release, held.pin, epoch])).digest('hex');
    return { p, person, held, scope, revision };
  }
  /** The whole release can be read, and these fields can be written now. */
  const editable = (session: Session, site: string) => host(session).transact(async v => {
    const { p, person, held, scope, revision } = await standing(v, session, site);
    const tx = await storedPagesTransaction({ ...held.host, database: host(session) }, v, person, scope, held.pin);
    if (!await tx.current()) throw new No();
    const fields: SeoOffer['fields'] = [];
    for (const map of await held.fields?.() ?? []) {
      const { path, field } = map;
      if (await draftMetadata(v, p, map, true).field({ installation, site, workspace: 'main', stage: 'test', destination: 'test', release: held.release, path, field })) fields.push({ path, field });
    }
    return { revision, fields };
  });
  const now = (session: Session, site: string) => unless(host(session).transact(async v => { const { revision, held } = await standing(v, session, site); return { revision, release: held.release }; }));

  return {
    /** For the installation reply. Asked with every look at it, so the pages are read only for a new revision, and after a minute. */
    async offer(session: Session): Promise<SeoOffer | undefined> {
      const site = await siteNow(), here = site ? await now(session, site).catch(error => { known.delete(session.id); throw error; }) : undefined;
      if (!site || !here) { known.delete(session.id); return; }
      let last = known.get(session.id);
      if (last?.revision !== here.revision || Date.now() - last.at > FRESH) {
        known.delete(session.id);
        const all = await unless(editable(session, site));
        if (all && all.revision !== here.revision) return; // It changed in between. The next look says what is there.
        known.set(session.id, last = { revision: here.revision, at: Date.now(), fields: all && all.fields.length <= MOST ? all.fields : null });
        if (known.size > KEPT) known.delete(known.keys().next().value!);
      }
      return last.fields ? { revision: here.revision, installation, release: here.release, fields: structuredClone(last.fields) } : undefined;
    },
    /** One request. The operation holds the session and the release again in its own transaction, and says by itself what it refuses. */
    async answer(session: Session, path: keyof typeof ACTIONS, revision: string, input: unknown): Promise<object | undefined> {
      const site = await siteNow(), here = site ? await now(session, site) : undefined;
      if (!site || here?.revision !== revision) return;
      return testOwnerSeo(host(session), review, async (v, p) => p.agent === session.actor && p.site === site && await holds(session, site)(v), who(session, site))[ACTIONS[path]](input as never);
    },
  };
}

/** The router gives it the request as it came, its own origin and a body of at most `SEO_BODY` bytes. A failure of the database is thrown, for the router to say. */
export async function humanSeoRequest(identity: Pick<Identity, 'current'>, seo: Pick<ReturnType<typeof humanSeo>, 'answer'>, origin: string, request: Request, wire: string): Promise<{ status: number; answer: object }> {
  const { headers, method, url } = request, path = url.slice(origin.length), revision = headers.get('x-seo-revision');
  if (method !== 'POST' || !url.startsWith(`${origin}/`) || !isSeoPath(path) || headers.get('origin') !== origin || headers.get('content-type') !== 'application/json' || headers.has('authorization')
    || !revision || !/^[a-f0-9]{64}$/.test(revision) || Buffer.byteLength(wire) > SEO_BODY) return { status: 403, answer: { error: 'denied' } };
  let input: unknown;
  try { input = JSON.parse(wire); } catch { return { status: 400, answer: { error: 'not-json' } }; }
  const session = await identity.current(headers);
  if (!session) throw new SignedOut();
  const answer = await seo.answer(session, path, revision, input);
  return answer ? { status: 200, answer } : { status: 403, answer: { error: 'denied' } };
}
