// The page checks of one Test release, for one signed-in person. One of these for each revision.
import type { SiteAudit } from './site-audit.ts';
import type { AuditWindow } from './seo-page-window.ts';
import type { SeoActions } from './seo-opportunities.ts';

type Send = (path: string, init: RequestInit) => Promise<Response>;
export type PagesAsked = { installation: string; site: string; workspace: 'main'; stage: 'test'; destination: 'test'; release: string; limit: number; cursor: string | null };
export type PagesSaid = AuditWindow | { status: 'denied' | 'invalid' | 'invalid-cursor' | 'incomplete' | 'unknown' | 'unavailable' };
const STATES = ['ok', 'denied', 'invalid', 'invalid-cursor', 'incomplete', 'unknown', 'unavailable', 'conflict'];
/** Twenty pages, each with its longest texts and 500 links, stay below this. */
const MOST = 16 * 1024 * 1024, WAIT = 20_000;

/**
 * `withdrawn` ends everything under way. `lost` is for a session that is over, `refused` for one that goes on without this. A failed request rejects
 * and is never sent again from here, because a save may have been done.
 */
export function seoTransport({ revision, withdrawn, lost, refused, send = (path, init) => fetch(path, init) }: {
  revision: string; withdrawn: AbortSignal; lost(): void; refused(): void; send?: Send;
}): SeoActions & { pages(input: PagesAsked): Promise<PagesSaid>; siteAudit: SiteAudit } {
  async function ask(path: string, input: unknown) {
    withdrawn.throwIfAborted();
    const signal = AbortSignal.any([withdrawn, AbortSignal.timeout(WAIT)]);
    const r = await send(path, { method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { 'content-type': 'application/json', 'x-seo-revision': revision }, body: JSON.stringify(input), signal });
    withdrawn.throwIfAborted();
    if (r.status === 401) lost();
    if (r.status === 403) refused();
    if (r.status !== 200 || r.redirected || !r.body || !/^application\/json(?:;|$)/i.test(r.headers.get('content-type') ?? '')) { void r.body?.cancel().catch(() => {}); throw new Error('Unavailable'); }
    const reader = r.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '', bytes = 0;
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      if ((bytes += part.value.byteLength) > MOST) { void reader.cancel().catch(() => {}); throw new Error('Unavailable'); }
      text += decoder.decode(part.value, { stream: true });
    }
    const said = JSON.parse(text + decoder.decode()) as { status?: unknown } | null;
    withdrawn.throwIfAborted();
    if (!said || typeof said !== 'object' || !STATES.includes(said.status as string)) throw new Error('Unavailable');
    return said as never;
  }
  return { pages: input => ask('/api/release/seo-pages', input), audit: input => ask('/api/seo/audit', input), inspect: input => ask('/api/seo/inspect', input), edit: input => ask('/api/seo/edit', input), siteAudit: input => ask('/api/seo/site-audit', input) };
}
