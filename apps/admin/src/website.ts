// The admin's side of the Bridge. Every call goes from the admin to the website, never the other way.
import type { Content, Release, SiteDescription } from 'wiblet'
import type { ContentProblem } from 'wiblet/content'
import { Problem } from './problem.ts'

export function connectWebsite(url: string, key: string) {
  async function call<Answer>(action: string, body?: unknown): Promise<Answer> {
    let response: Response
    try {
      response = await fetch(`${url}/_wiblet/${action}`, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      })
    } catch {
      throw new Problem('website_off', `The website at ${url} isn’t answering. Start it, then try again.`)
    }
    const answer = await response.json().catch(() => undefined) as (Answer & { message?: string; problems?: ContentProblem[] }) | undefined
    if (response.ok && answer) return answer
    throw new Problem(response.status === 422 ? 'invalid' : 'website_refused', answer?.message ?? `The website gave an answer that Wiblet can’t read (${response.status}).`, answer?.problems)
  }
  return {
    url,
    describe: () => call<{ site: SiteDescription; live: Record<string, Release> }>('site'),
    preview: (page: string, content: Content) => call<{ html: string }>('preview', { page, content }),
    publish: (page: string, release: Release) => call<{ version: string }>('publish', { page, ...release }),
  }
}
export type Website = ReturnType<typeof connectWebsite>
