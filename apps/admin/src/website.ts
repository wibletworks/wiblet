// The admin's side of the Bridge. Every call goes from the admin to the website, never the other way.
import { BRIDGE_VERSION, type Content, type Release, type SiteDescription, type Work } from 'wiblet'
import type { ContentProblem } from 'wiblet/content'
import { Problem } from './problem.ts'

export function connectWebsite(url: string, key: string) {
  async function ask(action: string, options: RequestInit = {}, seconds = 10) {
    try {
      return await fetch(`${url}/_wiblet/${action}`, { ...options, headers: { authorization: `Bearer ${key}`, ...options.headers }, signal: AbortSignal.timeout(seconds * 1000) })
    } catch {
      throw new Problem('website_off', `The website at ${url} isn’t answering. Start it, then try again.`)
    }
  }
  async function call<Answer>(action: string, body?: object): Promise<Answer> {
    const response = await ask(action, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: BRIDGE_VERSION, ...body }) })
    return read<Answer>(response)
  }
  async function read<Answer>(response: Response): Promise<Answer> {
    const answer = await response.json().catch(() => undefined) as (Answer & { message?: string; problems?: ContentProblem[] }) | undefined
    if (response.ok && answer) return answer
    throw new Problem(response.status === 422 ? 'invalid' : 'website_refused', answer?.message ?? `The website gave an answer that Wiblet can’t read (${response.status}).`, answer?.problems)
  }
  return {
    url,
    /** What the website's code offers, and the version of everything that's live on it. */
    describe: async () => {
      const answer = await call<{ bridge?: number; site: SiteDescription; codeVersion: number; live: Record<string, string>; /** When it started, if it runs from its code on someone's own computer. */ local?: number }>('site')
      if (answer.bridge !== BRIDGE_VERSION) throw new Problem('website_refused', `The website at ${url} was built with a different version of Wiblet, and this admin can’t publish to it. What’s live stays as it is. Update the website’s Wiblet and deploy it again.`)
      return answer
    },
    release: (page: string) => call<Release>('release', { page }),
    preview: (page: string, content: Content) => call<{ html: string }>('preview', { page, content }),
    publish: (page: string, release: Release) => call<{ version: string }>('publish', { page, ...release }),
    /** Sends a picture, unless the website already has it. */
    sendMedia: async (id: string, file: () => Buffer) => {
      const path = `media/${id}`
      if ((await ask(path, { method: 'HEAD' })).ok) return
      await read(await ask(path, { method: 'PUT', body: new Uint8Array(file()) }, 60))
    },
    media: async (id: string) => {
      const response = await ask(`media/${id}`, {}, 60)
      return response.ok ? Buffer.from(await response.arrayBuffer()) : undefined
    },
    /** A picture file in the website's code. */
    startPicture: async (src: string) => {
      let response: Response
      try { response = await fetch(src.startsWith('data:') ? src : url + src, { signal: AbortSignal.timeout(60_000) }) } catch { return }
      return response.ok ? Buffer.from(await response.arrayBuffer()) : undefined
    },
    /** Shows a website that runs from its code what's being done in the admin. */
    work: (work: Work) => call<{ shown: boolean; message?: string }>('work', work),
    takeDown: (page: string) => call<{ page: string }>('takedown', { page }),
  }
}
export type Website = ReturnType<typeof connectWebsite>
