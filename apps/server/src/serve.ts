import { installedAdminCommands } from './mcp/installed-release-commands.ts';
import { unifiedDrafts } from './mcp/unified-drafts.ts';
import {providerSettingsRoute} from './provider-settings-route.ts';
import type {ProviderTurn} from './provider-settings.ts';
import { installedCall, type InstalledOperations } from './mcp/installed-routes.ts';
import { installedSelector } from './mcp/installed-paths.ts';
import { formsOffer, formsDisconnect, formsDelivery, installedFormsRead, type InstalledFormsAuthority } from './installed-forms-read.ts';
import { manualReader } from './local-manual.ts';
import { installedTestForms, type TestFormsInstallation } from './forms-stage.ts';
import { agentReply } from './agent-draft-host.ts';
import { draftAction } from './mcp/draft-routes.ts';
import { humanSeo, humanSeoRequest, isSeoPath, SEO_BODY } from './seo/human-pages.ts';
import { testTools } from './test-tools.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { Pool } from 'pg';
import { STAGES as BRIDGED } from '../../bridge/src/folder.ts';
import type { SaveRequest } from '../../../internal/persistence/gateway.ts';
import { SITE_CODE, siteCodePage } from '../../admin/connected/site-code/page.ts';
import { ownAccount, signingIn, tries } from './account.ts';
import { withNotice } from './site-notice.ts';
import { activityOf, lastChangesOf, personDrafts, signInsOf } from './activity.ts';
import { testConnection } from './mcp/owner-enrolment.ts';
import type { Registration } from './mcp/registered-client.ts';
import { installedAgentAccess } from './installed-agent-access.ts';
import { agentDrafts, proveAgent } from './agents.ts';
import { draftsPool, identityPool, PEOPLE_TURN, sessionHost, SignedOut, type ServingSettings } from './database.ts';
import { entriesOf } from './entries.ts';
import {strictIdentity} from './strict-identity.ts';
import { betterAuthIdentity, strictSessions, CLIENT_ADDRESS } from './identity.ts';
import { keepBridges, standing, type Bridges } from './bridge.ts';
import { keepIntake, type Intake } from './intake.ts';
import { claim, isClaimed } from './installation.ts';
import type { Origins } from './origin/origin.ts';
import { sourceRoutes } from './origin/routes.ts';
import { peopleOf, readLink, useLink } from './people.ts';
import { readRecovery, unhurried, useRecovery } from './authenticator-recovery.ts';
import { askDocuments, documentsOf, keepDocuments, LIBRARY, LIMITS, USUAL, type Documents } from './document-library.ts';
import { askPictures, PICTURES, picturesOf } from './pictures.ts';
import { releases, type Publishing } from './releases/gateway.ts';
import { askReleases, LARGEST_COPY, mayBeLarge, RELEASES } from './releases/http.ts';
import { askRunner } from './releases/reports.ts';
import { anyKeys, secretsOf } from './secrets.ts';
import { readSite } from './site.ts';
import { UPSTREAM, type Source } from './source.ts';
import { ownTour } from './tour.ts';
import { BRAND_HEAD, brandFile } from '../../admin/src/brand/files.ts';

export interface ServerSettings {
  /** Optional authenticated package inventory. Core guides need no plugin host. */
  testForms?: TestFormsInstallation & {
    connections?: { client: Registration; signal: AbortSignal };
    email?:ProviderTurn;
    stageOperations?:InstalledOperations['stageOperations'];
    reader?: InstalledFormsAuthority;
    agent?: NonNullable<InstalledOperations['forms']>['agent'];
  };
  installationId?: string;
  seo?: InstalledOperations['seo'];
  port: number;
  secret: string;
  database: ServingSettings;
  /** The one site this prototype serves. Never taken from a request. Left out, this is an installation, which starts with none. */
  site?: string;
  /** The draft at /api/draft. */
  draft?: string;
  /** The connected Workbench. It mounts itself into #root. */
  entry?: string;
  /** The address it listens on. Only a container, whose port is published on loopback alone, needs another. */
  listen?: string;
  /** The port people use, where a container's own is published under another number. */
  publicPort?: number;
  /** What this installation is called on the pages for someone who isn’t in yet, and by `wiblet claim`. */
  installation?: string;
  /** It runs in a container, so a program on this computer is connected in another way. */
  contained?: boolean;
  /** What the operator types before a command, as in `pnpm wiblet claim`. */
  tool?: string;
  /** Where people who use this can get its source. Left out, the page says that the version isn’t known. */
  source?: Source;
  /** Left out, nothing can be published from here. An installation asks, because its site can be imported while this runs. */
  publishing?: Publishing | Publishing[] | ((pool: Pool) => Promise<Publishing | Publishing[] | undefined>) | undefined;
  /** Where what `apps/intake` takes waits to be fetched. Nothing happens until that program has made the folder. */
  intake?: Intake;
  /** Where documents are kept. Left out, none can be added. */
  documents?: Documents;
  /** How many milliseconds a request may take to arrive, for a test. */
  patience?: number;
  /** The live side of each stage. One that doesn’t run is left alone. */
  bridges?: Bridges;
  /** Where the site comes from. Only an installation has it. */
  origins?: Origins;
}

const LIMIT = 200_000;
/** PostgreSQL ended it, or it waited too long for its turn. */
const SLOW = new Set(['25P04', '57014', '55P03']);
const escaped = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** The source is in the page itself, so that every screen can show it at once, also when the server no longer answers. */
const pageWith = ({ is, address, version = '' }: Source) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Wiblet</title>`
  + `<meta name="wiblet-source" content="${escaped(address)}" data-is="${is}" data-version="${escaped(version)}">`
  + `<link rel="stylesheet" href="/workbench/app.css">${BRAND_HEAD}</head><body><div id="root"></div><script type="module" src="/workbench/app.js"></script></body></html>`;
// The preview is an inline frame with its own inline script and stricter policy. It inherits this one, so
// inline script has to be allowed here. Nothing can be loaded from or sent to another origin. The frame that a site’s
// code runs behind has an address and a policy of its own, and this page can start no worker and run nothing made of text.
const POLICY = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; "
  + "connect-src 'self'; frame-src 'self'; base-uri 'none'; worker-src 'none'; form-action 'self'; frame-ancestors 'none'";

class Refused extends Error { status: number; constructor(status: number, reason: string) { super(reason); this.status = status; } }

export async function serve(settings: ServerSettings) {
  if (settings.testForms && settings.site) throw Error('An installed Test host requires installation mode');
  const forms = settings.testForms && installedTestForms(settings.testForms);
  const workbench = await bundle(settings.entry ?? fileURLToPath(new URL(`../../admin/connected/${settings.site ? 'main' : 'installed'}.tsx`, import.meta.url)));
  const siteCode = settings.site ? null : await siteCodePage(build);
  const accounts = identityPool(settings.database), pool = draftsPool(settings.database), tour = ownTour(accounts);
  let strict=false;
  try {
    strict=await strictSessions(accounts,Boolean(settings.testForms || settings.seo));
  } catch(error) {await Promise.all([accounts.end(),pool.end()]); throw error;}
  const own = ownAccount(accounts, strict ? settings.secret : undefined), second = strict ? { secret: settings.secret, wrong: tries() } : undefined, calm = unhurried();
  const { tool = 'pnpm wiblet' } = settings, page = pageWith(settings.source ?? { is: 'unknown', address: UPSTREAM });
  let site = settings.site; // An imported one never changes, so ask only until there is one.
  const siteNow = async () => site ??= (await pool.query('SELECT installation.site() AS id')).rows[0].id ?? undefined;
  const seo = !settings.site && strict && settings.installationId && settings.seo
    ? humanSeo({ pool, installation: settings.installationId, site: siteNow, review: settings.seo }) : undefined;
  /** Without any key to look after there is no screen for them, and no address. */
  const hasKeys = async () => settings.bridges?.needs ? anyKeys(pool, BRIDGED, settings.bridges.needs) : false;
  const publishing = async () => typeof settings.publishing === 'function' ? settings.publishing(pool) : settings.publishing;
  let manual: ReturnType<typeof manualReader> | undefined;
  let origin = '', identity: ReturnType<typeof betterAuthIdentity>;

  const server = createServer((req, res) => {
    const send = (status: number, type: string, body: string | Uint8Array, headers: Record<string, string | string[]> = {}) => {
      res.writeHead(status, {
        'content-type': type, 'cache-control': 'no-store', 'content-security-policy': POLICY, 'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin', ...headers,
      }).end(body);
    };
    const reply = (value: unknown, status = 200, headers = {}) => send(status, 'application/json', JSON.stringify(value), headers);
    // How long a request may take to arrive, or a few that never end would hold everyone up. The answer to one can take longer.
    let late: NodeJS.Timeout | undefined;
    const allow = (time = settings.patience ?? USUAL) => { clearTimeout(late); late = setTimeout(() => { if (req.complete) return; if (!res.headersSent) res.writeHead(408, { connection: 'close' }).end(); req.destroy(); }, time).unref(); };
    allow(); for (const over of ['end', 'close']) req.once(over, () => { clearTimeout(late); });
    answer(req, res, send, reply, allow).catch(error => {
      if (res.headersSent) return void res.destroy();
      if (error instanceof SignedOut) return reply({ error: 'signed-out' }, 401);
      if (error instanceof Refused) return reply({ error: error.message }, error.status);
      // The outcome may be unknown. Never 401 here: that would clear someone's unsent work.
      // Name the failure only. A database message can quote the draft.
      console.error(`${req.method} ${pathOf(req)} failed: ${String(error?.code ?? error?.name).slice(0, 40)}`);
      reply({ error: SLOW.has(error?.code) ? 'slow' : 'unavailable' }, 503);
    });
  });

  const inTurn = turns(), source = settings.origins && sourceRoutes(settings.origins, accounts);
  type Send = (status: number, type: string, body: string | Uint8Array, headers?: Record<string, string>) => void;
  type Reply = (value: unknown, status?: number, headers?: object) => void;
  async function answer(req: IncomingMessage, res: ServerResponse, send: Send, reply: Reply, allow: (time?: number) => void): Promise<void> {
    // A page on another site, or a name that resolves here, must not be able to use this session.
    if (`http://${req.headers.host}` !== origin) throw new Refused(403, 'wrong-host');
    const from = req.headers['sec-fetch-site'];
    const path = pathOf(req), route = `${req.method} ${path}`;
    if (manual && await manual(req,res)) return;
    const asks = req.method === 'POST' && draftAction(path);
    const selected = req.method==='POST' && installedSelector(path);
    const installed = selected==='list' || (!settings.site && settings.installationId) ? selected : undefined;
    if (asks || installed) {
      // For programs. A browser names the page that sent a request, and no page may send this one.
      if (req.headers.origin !== undefined || from !== undefined) throw new Refused(403, 'wrong-origin');
      const site = await siteNow();
      const proof = site && await proveAgent(pool, req.headers.authorization, site);
      if (!proof) throw new Refused(401, 'invalid-proof');
      jsonOnly(req);
      let sent: unknown;
      try { sent = parse(await body(req)); } catch (error) { if (!(error instanceof Refused)) throw error; } // Nothing usable, which is refused and recorded.
      const answer = await agentReply(proof.live, () => inTurn<unknown>(proof.agent, () => req.socket.destroyed,
        async () => {
          if (!proof.live) {
            if(asks)return agentDrafts(pool,proof.agent,site,proof.database)[asks](sent);
            throw new Refused(401,'invalid-proof');
          }
          const config=!settings.site && settings.installationId ? {installation:settings.installationId,origin,identity,drafts:pool,
            stageOperations:settings.testForms?.stageOperations,
            ...(settings.seo?{seo:settings.seo}:{}),
            forms:forms && settings.testForms ? {store:settings.testForms.store,registry:forms.registry,
              agent:settings.testForms.agent}:undefined}:undefined;
          const api=unifiedDrafts(pool,proof.database,site,proof.agent,config);
          if(asks)return api.raw(asks,sent);
          if(installed==='list')return {status:'ok',tools:await api.list()};
          if(!installed || !config)throw new Refused(401,'invalid-proof');
          return installedCall(config,proof.database,site,proof.agent,installed,sent);
        }));
      return reply(answer.body, answer.status);
    }
    const running = req.method === 'POST' && /^\/api\/runner\/([a-z]+)$/.exec(path)?.[1];
    if (running) {
      // For the operator’s own program, as for an agent. What it may do has nothing to do with drafts, people or publishing.
      if (req.headers.origin !== undefined || from !== undefined) throw new Refused(403, 'wrong-origin');
      const site = await siteNow(), all = site ? await publishing() : undefined;
      if (!site || !all) throw new Refused(401, 'invalid-proof');
      const { status, answer } = await askRunner(pool, site, [all].flat(), req.headers.authorization, running, async () => { jsonOnly(req); return parse(await body(req)); });
      return reply(answer, status);
    }
    if (path.startsWith('/api/') && from && from !== 'same-origin' && from !== 'none') throw new Refused(403, 'wrong-origin');
    if (req.method !== 'GET' && req.headers.origin !== origin) throw new Refused(403, 'wrong-origin');

    const mark = req.method === 'GET' ? brandFile(path) : undefined; // Also for someone who isn’t in: the sign-in screen has it.
    if (mark) return send(200, mark.type, mark.bytes, { 'cache-control': 'private, max-age=3600' });

    if (seo && isSeoPath(path)) {
      const result = await installedSeoRequest(req, identity, seo, origin);
      return reply(result.answer, result.status);
    }

    if (!settings.site && strict && settings.testForms?.email && req.method==='POST' && path.startsWith('/api/plugins/email/')) {
      const controller=new AbortController();
      const stop=()=>controller.abort();
      res.once('close',stop);
      try {
        if (path!==req.url || req.headers.authorization!==undefined || req.headers['content-encoding']!==undefined)
          throw new Refused(403,'denied');
        const headers=new Headers();
        for(const name of ['cookie','origin','content-type'])
          if(req.headers[name]!==undefined)headers.set(name,String(req.headers[name]));
        const payload=await bytes(req,192);
        if(!payload || controller.signal.aborted)throw new Refused(403,'denied');
        const result=await providerSettingsRoute(pool,identity,origin,settings.testForms.email)(
          new Request(origin+path,{method:'POST',headers,body:new Uint8Array(payload),signal:controller.signal}));
        if(!result)throw new Refused(404,'unknown');
        return send(result.status,'application/json',await result.text());
      } finally {res.off('close',stop);}
    }
    if (!settings.site && route==='POST /api/plugins/forms/read' && settings.testForms?.reader) {
      const controller=new AbortController();
      const stop=formsDisconnect(res,controller);
      res.once('close',stop);
      try {
        jsonOnly(req);
        const headers=new Headers();
        for (const name of ['cookie','origin','authorization','content-type','x-forms-revision'])
          if (req.headers[name]!==undefined) headers.set(name,String(req.headers[name]));
        const request=new Request(origin+req.url,{method:'POST',headers,signal:controller.signal});
        await installedFormsRead(pool,identity,settings.testForms.reader,origin,request,
          await body(req,2048),formsDelivery(res));
        return;
      } catch {
        if (res.headersSent) {res.destroy();return;}
        throw new Refused(403,'denied');
      } finally {res.off('close',stop);}
    }
    if (!settings.site) switch (route) {
      case 'GET /api/setup': return reply({ ...await isClaimed(accounts) ? { claimed: true } : { claimed: false, command: `${tool} claim` }, installation: settings.installation });
      case 'POST /api/claim': {
        jsonOnly(req);
        const said = await claim(accounts, settings.secret, parse(await body(req)));
        if (said !== 'claimed') throw new Refused(said === 'closed' ? 409 : said === 'code' ? 403 : 422, said);
        return reply({ status: said }, 201);
      }
      // A link that works once. Its code is only ever in a body, so it is in no address and no log.
      case 'POST /api/join/read': case 'POST /api/join': {
        jsonOnly(req);
        const given = parse(await body(req)), said = route === 'POST /api/join' ? await useLink(accounts, settings.secret, given, second) : await readLink(accounts, given, second) ?? 'code';
        if (typeof said === 'string' && said !== 'joined') throw new Refused({ code: 403, password: 422, authenticator: 422, wait: 429 }[said as 'code'], said);
        return typeof said === 'string' ? reply({ status: said }, 201) : reply(said);
      }
      // For someone who lost their authenticator and has a code from the operator’s terminal. No request can begin this.
      case 'POST /api/recover/read': case 'POST /api/recover': {
        jsonOnly(req);
        if (!second) throw new Refused(404, 'off');
        if (!calm(req.socket.remoteAddress ?? '')) throw new Refused(429, 'wait');
        const given = parse(await body(req)), said = route === 'POST /api/recover' ? await useRecovery(accounts, settings.secret, given) : await readRecovery(accounts, settings.secret, given);
        if (said === 'refused' || said === 'authenticator') throw new Refused(said === 'refused' ? 403 : 422, said);
        return typeof said === 'string' ? reply({ status: said }, 201) : reply(said);
      }
      case 'GET /api/people': case 'GET /api/people/events': case 'GET /api/settings': case 'POST /api/people': {
        const session = await identity.current(request(req).headers);
        if (!session) throw new SignedOut();
        const site = await siteNow();
        if (!site) throw new Refused(404, 'no-site');
        const people = peopleOf(pool, session, site);
        if (req.method === 'POST') { jsonOnly(req); return reply(await people.change(await sentOrNothing(req))); }
        const said = path.endsWith('/events') ? await people.events(beforeIn(req)) : path === '/api/settings' ? await people.settings() : await people.read();
        return reply(said ? { status: 'ok', ...said } : { status: 'denied' });
      }
      case 'GET /api/secrets': case 'POST /api/secrets': {
        const session = await identity.current(request(req).headers), { installation = '', needs } = settings.bridges ?? {};
        if (!session) throw new SignedOut();
        const site = await siteNow();
        if (!site || !needs || !bridges) throw new Refused(404, 'not-found');
        const secrets = secretsOf(pool, session, site, { installation, needs, tell: bridges.tell, reach: stage => standing(pool, settings.bridges!, stage) });
        if (req.method === 'POST') {
          jsonOnly(req);
          // Authorize first. A write must not ask any unrelated stage for its requirements.
          const result = await secrets.change(await sentOrNothing(req));
          // Preserve the absent endpoint on an empty installation after a rejected request.
          if ((result.status === 'denied' || result.status === 'stale') && !await hasKeys()) throw new Refused(404, 'not-found');
          return reply(result);
        }
        if (!await hasKeys()) throw new Refused(404, 'not-found');
        return reply(await secrets.read() ?? { status: 'denied' });
      }
      case 'GET /api/source': case 'POST /api/source': {
        const session = await identity.current(request(req).headers);
        if (!session) throw new SignedOut();
        if (!source) throw new Refused(404, 'not-found');
        if (req.method === 'POST') jsonOnly(req);
        const said = await source(session, req.method === 'POST' ? parse(await body(req)) : undefined);
        if (said === 'unreadable') throw new Refused(400, said);
        return said ? reply(said) : reply({ error: 'denied' }, 403);
      }
      case 'GET /api/tour': case 'POST /api/tour': {
        const session = await identity.current(request(req).headers);
        if (!session) throw new SignedOut();
        if (req.method === 'GET') return reply({ tour: await tour.read(session) });
        jsonOnly(req);
        const now = await tour.keep(session, parse(await body(req))); if (now === 'invalid') throw new Refused(422, now);
        return reply({ tour: now });
      }
      case 'GET /api/installation': {
        const session = await identity.current(request(req).headers);
        if (!session) throw new SignedOut();
        // The SEO review takes its own people lock. Finish it before holding the Forms menu.
        const offered = seo && !res.destroyed ? await testTools(session, { seo: seo.offer(session) }) : undefined;
        const reader = strict ? settings.testForms?.reader : undefined;
        const inventory = await sessionHost(pool, session, reader?.offer ? PEOPLE_TURN : undefined).transact(async value => {
          const holds = JSON.parse((await value('SELECT installation.inventory($1)', [session.actor]))!);
          delete holds.testTools;
          const forms = reader?.offer && holds.site?.id && !res.destroyed
            ? await formsOffer(value, session, holds.site.id, reader).catch(() => undefined) : undefined;
          if (forms || offered) holds.testTools = { v: 1, actor: session.actor, ...(forms ? { forms } : {}), ...(offered?.seo ? { seo: offered.seo } : {}) };
          return holds;
        });
        // hasKeys borrows a connection from the same pool. Release the inventory connection first.
        const secrets = inventory.owner && await hasKeys();
        return reply({ ...inventory, tool, ...(settings.contained ? { contained: true } : {}), ...(secrets ? { secrets: true } : {}) });
      }
    }
    switch (route) {
      case 'GET /': return send(302, 'text/plain', '', { location: '/workbench/' });
      case 'GET /workbench/': return workbench ? send(200, 'text/html; charset=utf-8', page, { 'content-security-policy': `${POLICY}; manifest-src 'self'` }) : send(503, 'text/plain; charset=utf-8', 'This checkout has no connected Workbench yet. The API is running.');
      case 'GET /workbench/app.js': case 'GET /workbench/app.css': {
        const file = workbench?.[path.endsWith('.js') ? 'js' : 'css'];
        if (!file) throw new Refused(404, 'not-found');
        return send(200, `text/${path.endsWith('.js') ? 'javascript' : 'css'}; charset=utf-8`, file);
      }
      // What a site’s code runs behind. There is nothing of anyone in it, and its own policy takes this origin from it, also for someone who opens the address.
      case `GET ${SITE_CODE}`: return siteCode ? send(200, 'text/html; charset=utf-8', siteCode.html, { 'content-security-policy': siteCode.policy, 'x-frame-options': 'SAMEORIGIN' }) : send(404, 'text/plain; charset=utf-8', 'There is no site’s code here.');
      case 'POST /api/auth/sign-in/email': {
        const { email, password, authenticator } = Object(parse(await body(req)));
        const still = await signingIn(accounts, email), r = await identity.handle(request(req, JSON.stringify({ email, password })),authenticator);
        const { token } = r.ok ? Object(await r.clone().json()) as { token?: unknown } : {};
        if (r.ok && !(typeof token === 'string' && await still(token))) throw new Refused(401, 'password');
        return pass(req, reply, undefined, r);
      }
      case 'GET /api/auth/get-session': return pass(req, reply);
      case 'POST /api/auth/sign-out': {
        await body(req);
        // Better Auth reports success even if it could not delete the session, so look before saying so.
        const answered = await identity.handle(request(req, '{}'));
        if (await identity.current(request(req).headers)) throw new Error('still signed in');
        return pass(req, reply, undefined, answered);
      }
      case 'GET /api/account': case 'POST /api/account/name': case 'POST /api/account/password': case 'POST /api/account/sign-out-others': {
        const session = await identity.current(request(req).headers);
        if (!session) throw new SignedOut();
        if (req.method === 'GET') return reply({ sessions: await own.sessions(session), ...(strict ? { authenticator: true } : {}) });
        jsonOnly(req);
        const given = parse(await body(req)), said = path.endsWith('/name') ? await own.rename(session, given) : path.endsWith('/password') ? await own.changePassword(session, given) : await own.signOutOthers(session);
        if (typeof said === 'string') throw new Refused({ name: 422, password: 422, current: 403, authenticator: 409, wait: 429 }[said], said);
        return reply({ status: 'saved', ...said });
      }
      case 'GET /api/sign-ins': {
        const session = await identity.current(request(req).headers);
        if (!session) throw new SignedOut();
        return reply(await signInsOf(sessionHost(pool, session), session.actor, settings.site, beforeIn(req)) ?? { status: 'denied' });
      }
      case 'GET /api/exhibitions': return reply({ entries: await (await signedIn(req)).entries() });
      case 'POST /api/exhibitions': return create();
      case 'GET /api/schema': return reply(await (await signedIn(req)).schema());
      case 'GET /api/site': return reply(await (await signedIn(req)).whole(new URL(req.url!, origin).searchParams.get('mark')));
      case 'POST /api/schema': {
        const here = await signedIn(req);
        jsonOnly(req);
        return reply(await here.change(await sentOrNothing(req)));
      }
    }
    async function create(collection?: string): Promise<void> {
      const here = await signedIn(req);
      jsonOnly(req);
      let text: string;
      try { text = await body(req); } catch (error) { throw error instanceof Refused ? new Refused(422, 'title') : error; }
      const { title, operationId, values } = Object(parse(text));
      const made = await here.create(title, operationId, collection, values);
      if (typeof made === 'string') throw new Refused({ denied: 403, mismatch: 409, title: 422, operation: 422, address: 422, values: 422 }[made], made);
      return reply(made, 201);
    }
    const inside = /^\/api\/collections\/([\w-]{1,100})\/entries$/.exec(path)?.[1];
    if (inside && req.method === 'GET') return reply({ entries: await (await signedIn(req)).entries(inside) });
    if (inside && req.method === 'POST') return create(inside);
    const touched = req.method === 'GET' && /^\/api\/collections\/([\w-]{1,100})\/changes$/.exec(path);
    if (touched) return reply({ changes: await (await signedIn(req)).lastChanges(touched[1]!) });
    const connections = settings.testForms?.connections;
    const scope = settings.testForms?.scope;
    const enabled = strict && connections && !connections.signal.aborted && forms && scope &&
      scope.stage === 'test' && scope.installation === settings.installationId && !settings.site &&
      settings.listen === '127.0.0.1' && settings.port === 0 && settings.publicPort === undefined;
    if (path === '/api/agents/test-connection' && enabled) {
      if (req.url !== path || req.headers.authorization !== undefined || req.headers['x-wiblet-review'] !== 'test-owner' ||
          (req.method !== 'POST' && req.method !== 'GET')) throw new Refused(403,'denied');
      if (req.method === 'POST') jsonOnly(req);
      const local = request(req,req.method === 'POST' ? await body(req,8192) : undefined);
      local.headers.set('x-wiblet-review','test-owner');
      const result = await testConnection(pool,identity,{ installation: scope.installation, site: scope.site,
        workspace:'main', stage:'test' },connections.client,origin,{ registry: forms.registry,signal: connections.signal })(local);
      if (!result) throw new Refused(403,'denied');
      return reply(await result.json(),result.status,{'cache-control':'no-store'});
    }
    if (route === 'GET /api/agents') {
      const list = await (await signedIn(req)).agents.list();
      return reply(enabled && list.owner ? { ...list, testConnection: true } : list);
    }
    if (route === 'POST /api/agents') {
      const { agents } = await signedIn(req);
      jsonOnly(req);
      const made = await agents.issue(parse(await body(req)));
      if (typeof made === 'string') throw new Refused({ denied: 403, invalid: 422, repeated: 409 }[made], made);
      return reply(made, 201);
    }
    if (route === 'GET /api/agents/activity') {
      const asked = new URL(req.url!, origin).searchParams, by = asked.get('by') ?? '';
      if (!/^[\w-]{0,100}$/.test(by)) throw new Refused(400, 'by');
      return reply(await (await signedIn(req)).agents.activity(by, beforeMark(asked)) ?? { status: 'denied' });
    }
    const rotation = !settings.site && req.method === 'POST' && /^\/api\/agents\/([\w-]{1,100})\/rotate$/.exec(path);
    if (rotation) {
      const { agents } = await signedIn(req);
      jsonOnly(req);
      const result = await agents.rotate(rotation[1]!, parse(await body(req)));
      if (typeof result === 'string') throw new Refused({ denied: 403, invalid: 422, repeated: 409 }[result], result);
      return reply(result);
    }
    const renewing = req.method === 'POST' && /^\/api\/agents\/([\w-]{1,100})\/renew$/.exec(path);
    if (renewing) {
      const { agents } = await signedIn(req);
      jsonOnly(req);
      const said = await agents.renew(renewing[1]!, parse(await body(req)));
      if (typeof said === 'string') throw new Refused({ denied: 403, invalid: 422, ended: 409 }[said], said);
      return reply({ status: 'renewed', ...said });
    }
    const ending = req.method === 'POST' && /^\/api\/agents\/([\w-]{1,100})\/end$/.exec(path);
    if (ending) {
      const { agents } = await signedIn(req);
      jsonOnly(req); await body(req);
      if (!await agents.end(ending[1]!)) throw new Refused(403, 'denied');
      return reply({ status: 'ended' });
    }
    const code = !settings.site && req.method === 'GET' && /^\/workbench\/site\/([0-9a-f]{64})\.js$/.exec(path);
    if (code) {
      // As plain text. The Workbench hands it to the frame below, and no browser runs it from here, whoever asks for it and however.
      const session = await identity.current(request(req).headers);
      if (!session) throw new SignedOut();
      const found = await sessionHost(pool, session).transact(value => value('SELECT installation.template($1)', [code[1]!]));
      if (!found) throw new Refused(404, 'not-found');
      return send(200, 'text/plain; charset=utf-8', withNotice(found as string));
    }
    if (req.method === 'POST' && path.startsWith(RELEASES)) {
      const { people: ask, commands } = await signedIn(req);
      jsonOnly(req);
      if (path === RELEASES + 'commands') {
        if (!commands) throw new Refused(404, 'not-found');
        return reply(await commands(parse(await body(req, 2048))));
      }
      const people = await ask(), large = Number(req.headers['content-length']) > LIMIT && !!people && await mayBeLarge(people, path);
      const input = parse(await body(req, large ? LARGEST_COPY : LIMIT, large ? 'over-5mb' : 'over-200kb'));
      if (!people && path === `${RELEASES}destinations`) return reply([]);
      const said = people ? await askReleases(people, path, input) : null;
      if (said === null) throw new Refused(404, 'not-found');
      if (said === 'invalid') throw new Refused(400, 'invalid');
      if (typeof said === 'string') throw new Refused(413, said);
      if (commands && path === RELEASES + 'destinations' && Array.isArray(said.answer))
        return reply(said.answer.map(place => place.id === 'test' ? { ...place, commands: true } : place));
      return reply(said.answer);
    }
    const opened = req.method === 'GET' && /^\/open\/(copy\/)?([\w-]{1,100})$/.exec(path);
    if (opened) {
      const [, copy, name] = opened;
      // An ordinary link, so a stage or a whole copy opens in a tab of its own. The address it leads to works once, so no page elsewhere may send someone here.
      if (from && from !== 'same-origin' && from !== 'none') throw new Refused(403, 'wrong-origin');
      if (!await identity.current(request(req).headers)) return send(303, 'text/plain', '', { location: '/workbench/' });
      const people = await (await signedIn(req)).people(), url = copy ? (await people?.preview({ candidateId: name! }))?.url : await people?.visit(name!);
      return url ? send(303, 'text/plain', '', { location: url })
        : send(404, 'text/plain; charset=utf-8', copy ? `There is no copy here that you can open. You need a part in its stage, and to be able to see everything in it.${settings.contained ? ' Wiblet in Docker shows no whole copies yet.' : ''}`
          : 'There is nothing here that you can open. You need a part in this stage, and to be able to see everything it shows. Ask a site administrator.');
    }
    const choosing = req.method === 'GET' && /^\/api\/(?:entries|exhibitions)\/([\w-]{1,100})\/choices\/([\w-]{1,100})$/.exec(path);
    if (choosing) {
      const said = await (await signedIn(req)).drafts.choices(choosing[1]!, choosing[2]!);
      if (said.status === 'unlisted') throw new Refused(404, 'not-found');
      return reply(said);
    }
    const pictured = req.method === 'GET' && /^\/api\/pictures\/([\w-]{1,100})$/.exec(path);
    if (pictured) {
      const picture = await (await signedIn(req)).drafts.picture(pictured[1]!);
      if (!picture) throw new Refused(404, 'not-found');
      return reply(picture);
    }
    if (path === PICTURES || path.startsWith(`${PICTURES}/`)) {
      const { pictures } = await signedIn(req);
      const said = await askPictures(pictures, { method: req.method, path, query: new URL(req.url!, origin).searchParams, bytes: limit => bytes(req, limit), json: async () => { jsonOnly(req); return parse(await body(req)); } });
      if (!said) throw new Refused(404, 'not-found');
      return reply(said.answer, said.status);
    }
    if (path === LIBRARY || path.startsWith(`${LIBRARY}/`)) {
      const { documents } = await signedIn(req);
      const said = await askDocuments(documents, { req, res, path, allow, query: new URL(req.url!, origin).searchParams, json: async () => { jsonOnly(req); return parse(await body(req)); } });
      if (!said) throw new Refused(404, 'not-found');
      return said === 'sent' ? undefined : reply(said.answer, said.status);
    }
    const used = req.method === 'GET' && /^\/api\/entries\/([\w-]{1,100})\/uses$/.exec(path);
    if (used) { const uses = await (await signedIn(req)).uses(used[1]!); return reply(uses ? { status: 'ok', uses } : { status: 'denied' }); }
    const did = req.method === 'GET' && /^\/api\/(?:entries|exhibitions)\/([\w-]{1,100})\/activity$/.exec(path);
    if (did) {
      return reply(await (await signedIn(req)).activity(did[1]!, beforeMark(new URL(req.url!, origin).searchParams)) ?? { status: 'denied' });
    }
    const id = path === '/api/draft' ? settings.draft : /^\/api\/(?:entries|exhibitions)\/([\w-]{1,100})\/draft$/.exec(path)?.[1];
    if (!id || (req.method !== 'GET' && req.method !== 'POST')) throw new Refused(404, 'not-found');
    const { drafts } = await signedIn(req);
    if (req.method === 'GET') return reply(await drafts.read(id));
    jsonOnly(req);
    // The client repeats a save that got no answer. What can never be saved needs a final one.
    let input: SaveRequest;
    try { input = parse(await body(req)) as SaveRequest; } catch (error) { if (error instanceof Refused) return reply({ status: 'invalid' }); throw error; }
    // The address says which draft. One that names another is refused, even if this person may edit both.
    if (typeof input?.draftId === 'string' && input.draftId !== id) return reply({ status: 'denied' });
    return reply(await drafts.save(input));
  }

  const request = (req: IncomingMessage, text?: string) => {
    const headers = new Headers({ [CLIENT_ADDRESS]: req.socket.remoteAddress ?? '' });
    for (const name of ['cookie', 'origin', 'user-agent', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest'] as const) if (req.headers[name]) headers.set(name, String(req.headers[name]));
    if (text !== undefined) headers.set('content-type', 'application/json');
    return new Request(origin + pathOf(req), { method: req.method!, headers, ...(text === undefined ? {} : { body: text }) });
  };
  async function pass(req: IncomingMessage, reply: Reply, text?: string, answered?: Response): Promise<void> {
    const r = answered ?? await identity.handle(request(req, text));
    if (r.status >= 500) throw new Error('identity unavailable');
    const value = await r.json().catch(() => null) as { token?: unknown; session?: { token?: unknown } } | null;
    // The cookie is the only credential. Scripts never see the token in it.
    if (value && typeof value === 'object') { delete value.token; if (value.session) delete value.session.token; }
    const cookies = r.headers.getSetCookie(), wait = r.headers.get('x-retry-after');
    reply(value, r.status, { ...(cookies.length ? { 'set-cookie': cookies } : {}), ...(wait ? { 'retry-after': wait } : {}) });
  }
  async function signedIn(req: IncomingMessage) {
    const session = await identity.current(request(req).headers);
    if (!session) throw new SignedOut();
    const host = sessionHost(pool, session), site = await siteNow();
    if (!site) throw new Refused(404, 'no-site');
    const mount = settings.testForms?.stageOperations?.commands;
    const commands = !settings.site && mount && mount.site === site && mount.installation === settings.installationId &&
      !mount.signal.aborted ? (input: unknown) => installedAdminCommands(host, session, mount, input) : undefined;
    return { commands, drafts: personDrafts(host, session.actor, site), activity: activityOf(host, session.actor, site), lastChanges: lastChangesOf(host, session.actor, site), agents: installedAgentAccess(host, session, site, settings.site ? undefined : sessionHost(pool, session, PEOPLE_TURN)), pictures: picturesOf(host, session.actor, site), documents: documentsOf(host, session.actor, site, settings.documents ?? { store: null, limits: LIMITS }), ...entriesOf(host, session.actor, site, !settings.site), whole: (have: string | null) => readSite(host, session.actor, site, have),
      // Asked for only by the addresses about releases, so an error there can’t stop anyone’s editing. A page design that never ends would: it draws in this process.
      people: async () => { const p = await publishing(); return p && releases(host, session, site, p); } };
  }

  server.headersTimeout = USUAL; server.requestTimeout = 0; // `allow` ends one that takes too long.
  try {
    await new Promise<void>((ok, no) => { server.once('error', no); server.listen(settings.port, settings.listen ?? '127.0.0.1', ok); });
  } catch(error) {await Promise.all([accounts.end(),pool.end()]); throw error;}
  origin = `http://127.0.0.1:${settings.publicPort ?? (server.address() as { port: number }).port}`;
  identity = (strict?strictIdentity:betterAuthIdentity)(accounts, origin, settings.secret);
  if (!settings.site) manual = manualReader(origin,identity,pool,forms?.manual);
  // Puts right a stage’s folder that doesn’t say what the record does, before anyone asks. It tells of trouble itself, and whoever publishes meets it again.
  if (typeof settings.publishing === 'function') void settings.publishing(pool).catch(() => {});
  const intake = settings.intake && keepIntake(pool, siteNow, settings.intake), bridges = settings.bridges && keepBridges(pool, settings.bridges), kept = settings.documents?.store && keepDocuments(pool, settings.documents);
  return {
    origin, workbench: Boolean(workbench),
    async stop() {
      const fetched = Promise.all([intake?.stop(), bridges?.stop(), kept?.stop()]);
      server.closeIdleConnections();
      await new Promise(done => { server.close(done); setTimeout(() => server.closeAllConnections(), 6000).unref(); });
      await fetched;
      await Promise.all([accounts.end(), pool.end()]);
    },
  };
}

const pathOf = (req: IncomingMessage) => req.url!.split('?', 1)[0]!;
/** For a list that comes in parts: the number of the last one someone has. */
function beforeIn(req: IncomingMessage): string | null {
  const before = new URLSearchParams(req.url!.split('?', 2)[1]).get('before');
  if (before !== null && !/^\d{1,15}$/.test(before)) throw new Refused(400, 'before');
  return before;
}
/**
 * What programs ask waits here, two at a time in all and one for each agent, so that people keep the rest of the database's few
 * connections. A program can ask many things at once, and a search of a large site takes a second or more. Agents take turns, so a
 * busy one holds up nobody but itself. Past 20 waiting it is told to come back. What nobody waits for any more isn't done.
 */
function turns() {
  const lines = new Map<string, (() => void)[]>(), busy = new Set<string>(); // each agent with something waiting, whoever is next first
  let free = 2;
  const next = () => {
    for (const [who, line] of lines) {
      if (!free) return;
      if (busy.has(who)) continue;
      const go = line.shift()!;
      lines.delete(who); if (line.length) lines.set(who, line); // to the back
      busy.add(who); free--; go();
    }
  };
  return async <T>(who: string, isGone: () => boolean, run: () => Promise<T>): Promise<T> => {
    const line = lines.get(who) ?? [];
    if (line.length >= 20) throw new Refused(503, 'busy');
    await new Promise<void>(go => { line.push(go); lines.set(who, line); next(); });
    try { if (isGone()) throw new Refused(503, 'gone'); return await run(); } finally { busy.delete(who); free++; next(); }
  };
}
/** The same for what was done, which goes by a mark. */
function beforeMark(asked: URLSearchParams): string | null {
  const before = asked.get('before');
  if (before !== null && !/^\d{20}-[0-9a-f]{8}$/.test(before)) throw new Refused(400, 'before');
  return before;
}
/** Like a save: the client repeats what got no answer, so what can never be done needs a final one. */
async function sentOrNothing(req: IncomingMessage): Promise<unknown> {
  try { return parse(await body(req)); } catch (error) { if (!(error instanceof Refused)) throw error; }
}
function jsonOnly(req: IncomingMessage) { if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new Refused(415, 'json-only'); }
function parse(text: string): unknown { try { return JSON.parse(text); } catch { throw new Refused(400, 'not-json'); } }
async function body(req: IncomingMessage, limit = LIMIT, reason = 'too-large'): Promise<string> {
  const all = await bytes(req, limit);
  if (!all) throw new Refused(413, reason);
  return all.toString('utf8');
}
/** Null if there is more than that. */
async function bytes(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  const chunks: Buffer[] = []; let size = 0;
  // Read to the end but keep nothing past the limit. Stopping early breaks the connection, and the client would
  // take a final refusal for an unknown outcome. The request timeout bounds how long this can go on.
  for await (const chunk of req) if ((size += chunk.length) <= limit) chunks.push(chunk);
  return size > limit ? null : Buffer.concat(chunks);
}

// Preserve the exact request target and reject ambiguous headers before Fetch normalises them.
export async function installedSeoRequest(req: IncomingMessage, identity: Parameters<typeof humanSeoRequest>[0],
    seo: Parameters<typeof humanSeoRequest>[1], origin: string) {
  const denied = { status: 403, answer: { error: 'denied' } };
  if (req.method !== 'POST' || !req.url || !isSeoPath(req.url)) return denied;
  const incoming = req.headersDistinct, headers = new Headers();
  if (incoming.authorization || incoming['content-encoding']) return denied;
  for (const name of ['cookie', 'origin', 'content-type', 'x-seo-revision']) {
    const values = incoming[name];
    if (values && values.length !== 1) return denied;
    if (values) headers.set(name, values[0]!);
  }
  const payload = await bytes(req, SEO_BODY);
  if (!payload) return { status: 413, answer: { error: 'too-large' } };
  let wire: string;
  try { wire = new TextDecoder('utf-8', { fatal: true }).decode(payload); }
  catch { return { status: 400, answer: { error: 'not-json' } }; }
  return humanSeoRequest(identity, seo, origin, new Request(origin + req.url, { method: 'POST', headers }), wire);
}

async function bundle(entry: string): Promise<{ js: Uint8Array; css: Uint8Array | undefined } | null> {
  if (!existsSync(entry)) return null;
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const file = (end: string) => outputFiles.find(f => f.path.endsWith(end))?.contents;
  return { js: file('.js')!, css: file('.css') };
}
