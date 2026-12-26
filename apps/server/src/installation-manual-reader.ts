import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

/** Transport projection of the installation catalogue. No stored package or live record is read here. */
export const MANUAL_ROOT = '/docs';
export const AUDIENCES = ['editor', 'developer', 'agent', 'maintainer'] as const;
export type Audience = typeof AUDIENCES[number];
export type ManualSelection = { stage?: string; locale?: string; audience?: Audience; receipt?: string; pending?: true };
type Scope = ManualSelection & { stage: string; locale: string };
export interface ReaderContext {
  stage: string; locale: string; audiences: readonly Audience[];
  receiptRelease?: string; pending?: boolean;
}
type State = 'active' | 'pending' | 'retained' | 'core' | 'site';
export interface ManualSummary {
  id: string; title: string; locale: string; audience: readonly Audience[]; version: string; digest: string;
  contracts: readonly string[]; state: State; release?: string;
}
type Block = { kind: 'heading' | 'paragraph' | 'list' | 'code'; text: string; level?: number };
export interface ManualTopic extends ManualSummary {
  blocks: readonly Block[]; related: readonly ManualSummary[]; assets: readonly string[];
}
export interface ManualSearch {
  available: boolean; count: number; hits: readonly (ManualSummary & { snippet: string })[];
}
export interface ManualAsset { bytes: Uint8Array; digest: string; contentType: 'text/plain; charset=utf-8' }
export interface ReaderCatalogue<C extends ReaderContext> {
  read(context: C, topicId: string): ManualTopic | undefined;
  search(context: C, query: string): ManualSearch;
  related(context: C, topicId: string): readonly ManualSummary[] | undefined;
  asset(context: C, topicId: string, assetId: string): ManualAsset | undefined;
}
interface Session<C extends ReaderContext> {
  /** The host binds this one verified installed snapshot and current, trusted permissions. */
  catalogue: ReaderCatalogue<C>; context: C; scope: Scope;
}
type Opened<T> = { status: 'allowed'; value: T } | { status: 'signed-out' | 'denied' | 'unavailable' };
export interface ManualHost<C extends ReaderContext> {
  /**
   * The host authenticates THIS request and derives all permissions and the exact snapshot.
   * Query preferences may narrow them. A receipt handle must be resolved and authorised by
   * the host; a caller cannot give this adapter a release digest, site or grant. Run the
   * synchronous read against that one snapshot inside the host's session/access check.
   * Do not retain the callback or reuse an opened session for another request.
   */
  withManual<T>(request: IncomingMessage, selection: ManualSelection, read: (session: Session<C>) => T): Promise<Opened<T>>;
}
type Reply = { status: number; type: string; body: string | Uint8Array; attachment?: boolean; allow?: string };
const ROUTES = ['/docs', '/docs/', '/docs/topic', '/docs/api/search', '/docs/api/describe', '/docs/api/read', '/docs/api/related', '/docs/asset'] as const;
type Route = typeof ROUTES[number];
const preferences = ['stage', 'locale', 'audience', 'receipt', 'pending'];
const STAGE = /^[a-z][a-z0-9-]{0,31}$/;
const LOCALE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/;
const RECEIPT = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const SLUG = /^[a-z][a-z0-9-]{0,62}$/;
const validAsset = (s: string) => SLUG.test(s) && s !== 'prototype' && !Object.hasOwn(Object.prototype, s);
function validTopic(s: string): boolean {
  if (s.length > 240) return false;
  const parts = s.split('/');
  return parts.length === 4 && parts.slice(0, 3).every(p => SLUG.test(p)) && LOCALE.test(parts[3]!);
}
const isAudience = (s: unknown): s is Audience => AUDIENCES.includes(s as Audience);
const isRoute = (s: string): s is Route => (ROUTES as readonly string[]).includes(s);
const isApi = (route: string) => route.startsWith('/docs/api/');
const escape = (s: string) => s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
function checked(ok: unknown): asserts ok { if (!ok) throw new Error('invalid reader projection'); }
const string = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max && !value.includes('\0');

type Asked = { selection: ManualSelection; id?: string; asset?: string; digest?: string; q: string };
function parse(route: Route, url: URL): Asked | undefined {
  const action = route === '/docs' || route === '/docs/' || route === '/docs/api/search' ? ['q'] : route === '/docs/asset' ? ['id', 'asset'] : ['id'];
  const guarded = route === '/docs/api/read' || route === '/docs/api/related';
  const allowed = new Set([...preferences, ...action, ...(guarded ? ['digest'] : [])]), seen = new Set<string>();
  for (const [name] of url.searchParams) {
    if (!allowed.has(name) || seen.has(name)) return;
    seen.add(name);
  }
  const get = (name: string) => url.searchParams.get(name) ?? undefined;
  const stage = get('stage'), locale = get('locale')?.toLowerCase(), audience = get('audience'), receipt = get('receipt'), pending = get('pending');
  if (stage !== undefined && !STAGE.test(stage) || locale !== undefined && !LOCALE.test(locale) ||
      audience !== undefined && !isAudience(audience) || receipt !== undefined && !RECEIPT.test(receipt) ||
      pending !== undefined && pending !== '1' || receipt && pending) return;
  const digest = get('digest');
  if (digest !== undefined && !DIGEST.test(digest)) return;
  const id = get('id'), asset = get('asset'), q = get('q') ?? '';
  if (action.includes('id') && (id === undefined || !validTopic(id)) ||
      action.includes('asset') && (asset === undefined || !validAsset(asset)) ||
      q.length > 160 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(q)) return;
  return { selection: { ...(stage ? { stage } : {}), ...(locale ? { locale } : {}),
    ...(isAudience(audience) ? { audience } : {}), ...(receipt ? { receipt } : {}), ...(pending ? { pending: true } : {}) },
    ...(digest ? { digest } : {}), ...(id ? { id } : {}), ...(asset ? { asset } : {}), q: q.trim() };
}

/** Use the host's approved selection for links, not raw context or proof data. No silent change of stage or receipt. */
function approved<C extends ReaderContext>(session: Session<C>, asked: ManualSelection): Scope | undefined {
  const { context, scope } = session;
  if (!STAGE.test(scope.stage) || !LOCALE.test(scope.locale) || scope.stage !== context.stage || scope.locale !== context.locale ||
      !context.audiences.every(isAudience) || scope.audience !== undefined && (!isAudience(scope.audience) || !context.audiences.includes(scope.audience) ||
        context.audiences.some(a => a !== scope.audience)) ||
      scope.receipt !== undefined && (!RECEIPT.test(scope.receipt) || !context.receiptRelease || !DIGEST.test(context.receiptRelease)) ||
      Boolean(scope.receipt) !== Boolean(context.receiptRelease) || Boolean(scope.pending) !== Boolean(context.pending) ||
      scope.pending && (scope.receipt || !context.audiences.includes('maintainer')) ||
      asked.stage !== undefined && asked.stage !== scope.stage || asked.locale !== undefined && asked.locale !== scope.locale ||
      asked.audience !== undefined && asked.audience !== scope.audience ||
      asked.receipt !== undefined && asked.receipt !== scope.receipt || asked.pending && !scope.pending) return;
  // Return a fresh allowlisted projection, never spread the context/grants into the page.
  return { stage: scope.stage, locale: scope.locale, ...(scope.audience ? { audience: scope.audience } : {}),
    ...(scope.receipt ? { receipt: scope.receipt } : {}), ...(scope.pending ? { pending: true } : {}) };
}

const stateLabels: Record<State, string> = {
  active: 'Installed version', pending: 'Prepared version (not active)', retained: 'Retained version for this receipt or release',
  core: 'Core manual', site: 'Reviewed site guide',
};
function summary(topic: ManualSummary): ManualSummary {
  checked(validTopic(topic.id) && string(topic.title, 500) && LOCALE.test(topic.locale) && Array.isArray(topic.audience) &&
    topic.audience.length <= AUDIENCES.length && topic.audience.every(isAudience) && string(topic.version, 120) &&
    DIGEST.test(topic.digest) && Object.hasOwn(stateLabels, topic.state) && Array.isArray(topic.contracts) &&
    topic.contracts.length <= 256 && topic.contracts.every(c => string(c, 240)) && (topic.release === undefined || DIGEST.test(topic.release)));
  return { id: topic.id, title: topic.title, locale: topic.locale, audience: [...topic.audience], version: topic.version,
    digest: topic.digest, contracts: [...topic.contracts], state: topic.state, ...(topic.release ? { release: topic.release } : {}) };
}
function safeTopic(topic: ManualTopic, related: readonly ManualSummary[]): ManualTopic {
  checked(Array.isArray(topic.blocks) && topic.blocks.length <= 1000 && Array.isArray(topic.assets) && topic.assets.length <= 100 &&
    topic.assets.every(validAsset) && related.length <= 100);
  let length = 0;
  const blocks = topic.blocks.map(b => {
    checked(['heading', 'paragraph', 'list', 'code'].includes(b.kind) && string(b.text, 200_000) &&
      (length += b.text.length) <= 200_000 && (b.level === undefined || Number.isInteger(b.level) && b.level >= 1 && b.level <= 6));
    return { kind: b.kind, text: b.text, ...(b.level === undefined ? {} : { level: b.level }) };
  });
  return { ...summary(topic), blocks, assets: [...topic.assets], related: related.map(summary) };
}
function safeSearch(result: ManualSearch): ManualSearch {
  if (!result.available) return { available: false, count: 0, hits: [] }; // Never forward stale results.
  checked(result.available === true && Number.isSafeInteger(result.count) && result.count >= 0 && Array.isArray(result.hits) &&
    result.hits.length <= 50 && result.count >= result.hits.length);
  return { available: true, count: result.count, hits: result.hits.map(hit => {
    checked(string(hit.snippet, 240)); return { ...summary(hit), snippet: hit.snippet };
  }) };
}
const json = (value: unknown, status = 200): Reply => ({ status, type: 'application/json; charset=utf-8', body: JSON.stringify(value) });
const html = (title: string, body: string, status = 200): Reply => ({ status, type: 'text/html; charset=utf-8',
  body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' +
    escape(title) + ' | Wiblet</title></head><body>' + body + '</body></html>' });
function queryOf(scope: Scope, extra: Record<string, string> = {}): URLSearchParams {
  return new URLSearchParams({ stage: scope.stage, locale: scope.locale, ...(scope.audience ? { audience: scope.audience } : {}),
    ...(scope.receipt ? { receipt: scope.receipt } : {}), ...(scope.pending ? { pending: '1' } : {}), ...extra });
}
const link = (path: string, scope: Scope, extra: Record<string, string> = {}) => escape(path + '?' + queryOf(scope, extra).toString());
const topicLink = (scope: Scope, topic: ManualSummary) => '<a href="' + link('/docs/topic', scope, { id: topic.id }) + '">' + escape(topic.title) + '</a>';
const label = (topic: ManualSummary) => escape(stateLabels[topic.state] + ' · ' + topic.version + ' · ' + topic.locale);
const nav = (scope: Scope) => '<nav aria-label="Manual navigation"><a href="' + link('/docs', scope) + '">Installation manual</a> · <a href="/workbench/">Workbench</a></nav>';
const where = (scope: Scope) => '<p>Stage: ' + escape(scope.stage) + ' · Language: ' + escape(scope.locale) +
  (scope.audience ? ' · Reading as: ' + escape(scope.audience) : '') +
  (scope.receipt ? ' · Receipt context' : '') + (scope.pending ? ' · Prepared version (not active)' : '') + '</p>';
function searchForm(scope: Scope, query: string): string {
  return '<form action="/docs" method="get"><label for="query">Search this manual</label> ' +
    '<input id="query" name="q" type="search" maxlength="160" value="' + escape(query) + '"> ' +
    [...queryOf(scope)].map(([name, value]) => '<input type="hidden" name="' + escape(name) + '" value="' + escape(value) + '">').join('') +
    '<button type="submit">Search</button></form>';
}
function searchPage(scope: Scope, query: string, result: ManualSearch): Reply {
  const list = (title: string, hits: ManualSearch['hits']) => hits.length
    ? '<section><h2>' + title + '</h2><ul>' + hits.map(hit =>
      '<li>' + topicLink(scope, hit) + ' <small>' + label(hit) + '</small><p>' + escape(hit.snippet) + '</p></li>'
    ).join('') + '</ul></section>' : '';
  const content = result.available
    ? '<p role="status">' + result.count + ' matching topics.</p>' +
      (result.count ? list('Installed guides', result.hits.filter(h => h.state === 'active')) +
        list('Site and release guides', result.hits.filter(h => h.state !== 'active' && h.state !== 'core')) +
        list('Core manual', result.hits.filter(h => h.state === 'core')) :
        '<p>Try a topic ID, operation name or fewer words.</p><a href="' + link('/docs', scope) + '">Clear search</a>')
    : '<h2>Search unavailable</h2><p>Try a direct link to a guide you may read, or ask the operator to restore the verified catalogue.</p>';
  return html('Installation manual', nav(scope) + '<main><h1>Installation manual</h1>' + where(scope) +
    searchForm(scope, query) + content + '</main>', result.available ? 200 : 503);
}
function renderBlock(block: Block): string {
  const words = escape(block.text);
  if (block.kind === 'heading') { const tag = 'h' + Math.max(2, block.level ?? 2); return '<' + tag + '>' + words + '</' + tag + '>'; }
  if (block.kind === 'list') return '<ul>' + block.text.split('\n').map(item => '<li>' + escape(item) + '</li>').join('') + '</ul>';
  if (block.kind === 'code') return '<pre><code>' + words + '</code></pre>';
  return '<p>' + words + '</p>';
}
function topicPage(scope: Scope, topic: ManualTopic): Reply {
  return html(topic.title, nav(scope) + '<main><h1>' + escape(topic.title) + '</h1>' + where(scope) +
    searchForm(scope, '') + '<p>' + label(topic) + '</p><p>Topic: <code>' + escape(topic.id) + '</code></p>' +
    topic.blocks.map(renderBlock).join('') +
    (topic.contracts.length ? '<h2>Contract references</h2><ul>' + topic.contracts.map(c => '<li><code>' + escape(c) + '</code></li>').join('') + '</ul>' : '') +
    (topic.assets.length ? '<h2>Attachments</h2><ul>' + topic.assets.map(asset => '<li><a href="' +
      link('/docs/asset', scope, { id: topic.id, asset }) + '">Download ' + escape(asset) + '</a></li>').join('') + '</ul>' : '') +
    (topic.related.length ? '<h2>Related guides</h2><ul>' + topic.related.map(r => '<li>' + topicLink(scope, r) + ' <small>' + label(r) + '</small></li>').join('') + '</ul>' : '') +
    '</main>');
}
function fault(route: string, status: number, error: string): Reply {
  if (isApi(route)) return json({ error }, status);
  const words = status === 401 ? 'Sign in to read this manual.' : status === 404 ? 'This guide is not available to you.' :
    status === 503 ? 'The manual is unavailable. Ask the operator to restore a verified catalogue. No installation changes were made.' :
    status === 403 ? 'This request is not allowed.' : status === 405 ? 'This address is read-only.' : 'This manual address is not valid.';
  return html('Installation manual', '<main><h1>Installation manual</h1><p>' + escape(words) + '</p><a href="/workbench/">Workbench</a></main>', status);
}
function answer<C extends ReaderContext>(route: Route, asked: Asked, session: Session<C>): Reply {
  const scope = approved(session, asked.selection);
  if (!scope) return fault(route, 404, 'not-found');
  const { catalogue, context } = session;
  if (route === '/docs' || route === '/docs/' || route === '/docs/api/search') {
    const result = safeSearch(catalogue.search(context, asked.q));
    return route === '/docs/api/search' ? json(result, result.available ? 200 : 503) : searchPage(scope, asked.q, result);
  }
  const found = catalogue.read(context, asked.id!);
  if (!found || found.id !== asked.id) return fault(route, 404, 'not-found');
  if (route === '/docs/api/describe') return json(summary(found));
  if (asked.digest && found.digest !== asked.digest) return json({ error: 'stale' }, 409);
  if (route === '/docs/asset') {
    if (!found.assets.includes(asked.asset!)) return fault(route, 404, 'not-found');
    const asset = catalogue.asset(context, found.id, asked.asset!); // Current access + exact verified asset, not a direct disk path.
    if (!asset || asset.contentType !== 'text/plain; charset=utf-8' || asset.bytes.byteLength > 65_536 || !DIGEST.test(asset.digest)) return fault(route, 404, 'not-found');
    const bytes = Buffer.from(asset.bytes);
    if (createHash('sha256').update(bytes).digest('hex') !== asset.digest) return fault(route, 404, 'not-found');
    return { status: 200, type: 'application/octet-stream', body: bytes, attachment: true };
  }
  // Related links use the same current context. Do not reuse a list kept in a browser or a topic from a previous request.
  const related = catalogue.related(context, found.id) ?? [];
  if (route === '/docs/api/related') { checked(related.length <= 100); return json({ related: related.map(summary) }); }
  const topic = safeTopic(found, related);
  return route === '/docs/api/read' ? json(topic) : topicPage(scope, topic);
}

/** Reserved same-origin routes only. The existing admin server can call this seam after its host check.
 * This function neither creates a session nor starts a listener. No unauthenticated static shell.
 */
export async function installationManual<C extends ReaderContext>(req: IncomingMessage, res: ServerResponse, origin: string, host: ManualHost<C>): Promise<boolean> {
  const rawPath = (req.url ?? '').split('?', 1)[0]!;
  if (rawPath !== MANUAL_ROOT && !rawPath.startsWith(MANUAL_ROOT + '/')) return false;
  let reply: Reply;
  const body = req.url ?? '';
  try {
    // The integration must pass the configured origin, not one derived from an untrusted request.
    if (new URL(origin).host !== req.headers.host || req.headers.origin !== undefined && req.headers.origin !== origin ||
        req.headers['sec-fetch-site'] !== undefined && req.headers['sec-fetch-site'] !== 'same-origin' && req.headers['sec-fetch-site'] !== 'none')
      reply = fault(rawPath, 403, 'wrong-origin');
    else if (req.method !== 'GET' && req.method !== 'HEAD') reply = { ...fault(rawPath, 405, 'read-only'), allow: 'GET, HEAD' };
    else if (!isRoute(rawPath)) reply = fault(rawPath, 404, 'not-found');
    else if (body.length > 4096) reply = fault(rawPath, 400, 'invalid');
    else {
      const url = new URL(body, origin), asked = url.origin === origin && url.pathname === rawPath ? parse(rawPath, url) : undefined;
      if (!asked) reply = fault(rawPath, 400, 'invalid');
      else {
        const opened = await host.withManual(req, asked.selection, session => answer(rawPath, asked, session));
        reply = opened.status === 'allowed' ? opened.value : opened.status === 'signed-out' ? fault(rawPath, 401, 'signed-out') :
          opened.status === 'denied' ? fault(rawPath, 404, 'not-found') : fault(rawPath, 503, 'unavailable');
      }
    }
  } catch { reply = fault(rawPath, 503, 'unavailable'); } // No catalogue exception, digest, grant or source text in an error.
  if (Buffer.byteLength(reply.body) > 1_000_000) reply = fault(rawPath, 503, 'unavailable');
  res.writeHead(reply.status, {
    'content-type': reply.type, 'cache-control': 'private, no-store', 'pragma': 'no-cache', 'vary': 'Cookie, Authorization',
    'content-security-policy': "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" + (reply.attachment ? '; sandbox' : ''),
    'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin',
    'content-length': Buffer.byteLength(reply.body),
    ...(reply.attachment ? { 'content-disposition': 'attachment; filename="manual-asset.txt"' } : {}),
    ...(reply.allow ? { allow: reply.allow } : {}),
  }).end(req.method === 'HEAD' ? undefined : reply.body);
  return true;
}
