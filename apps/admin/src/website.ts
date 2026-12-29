// The admin's side of the Bridge. Every call goes from the admin to the website, never the other way.
import { BRIDGE_VERSION, type Content, type Release, type SiteDescription } from 'wiblet'
import type { ContentProblem } from 'wiblet/content'
import { Problem } from './problem.ts'

export function connectWebsite(url: string, key: string) {
  async function call<Answer>(action: string, body?: object): Promise<Answer> {
    let response: Response
    try {
      response = await fetch(`${url}/_wiblet/${action}`, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify({ bridge: BRIDGE_VERSION, ...body }) : undefined,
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
    /** What the website's code offers, and the version of everything that's live on it. */
    describe: async () => {
      const answer = await call<{ bridge?: number; site: SiteDescription; codeVersion: number; live: Record<string, string> }>('site')
      if (answer.bridge !== BRIDGE_VERSION) throw new Problem('website_refused', `The website at ${url} was built with a different version of Wiblet, and this admin can’t publish to it. What’s live stays as it is. Update the website’s Wiblet and deploy it again.`)
      return answer
    },
    release: (page: string) => call<Release>('release', { page }),
    preview: (page: string, content: Content) => call<{ html: string }>('preview', { page, content }),
    publish: (page: string, release: Release) => call<{ version: string }>('publish', { page, ...release }),
    takeDown: (page: string) => call<{ page: string }>('takedown', { page }),
  }
}
export type Website = ReturnType<typeof connectWebsite>
