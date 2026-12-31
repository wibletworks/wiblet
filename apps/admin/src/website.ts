// The admin's side of the Bridge. Every call goes from the admin to the website, never the other way.
import { BRIDGE_VERSION, field, type Block, type Gives, type Params, type ScreenPlace, type Content, type Fault, type Local, type Release, type Shown, type SiteDescription, type Work } from 'wiblet'
import { everyField, type ContentProblem } from 'wiblet/content'
import type { Missing, Redirect } from 'wiblet/addresses'
import type { HostState } from 'wiblet/host'
import type { SecretState } from 'wiblet/secrets'
import { Problem } from './problem.ts'

export interface Addresses { redirects: Redirect[]; missing: Missing[] }

/** Whether nobody on the way can read what's sent there: over HTTPS, on this computer, or to a name that only means something inside one server, such as Docker's http://website:4800. */
export function isPrivate(address: string) {
  const { protocol, hostname } = new URL(address)
  return protocol === 'https:' || /^(127(\.\d+){3}|\[::1\]|[a-z0-9_-]+|([a-z0-9-]+\.)+localhost)$/.test(hostname)
}

/** People may open it at another address than the admin does. */
export function connectWebsite(at: string, key: string, url = at, /** Only people the admin sends can open its pages. */ isDraft = false) {
  type Released = Release & { firstPublishedAt?: string }
  type Tried = HostState & { problems: { path: string; message: string }[] }
  async function ask(action: string, options: RequestInit = {}, seconds = 10) {
    try {
      return await fetch(`${at}/_wiblet/${action}`, { ...options, headers: { authorization: `Bearer ${key}`, ...options.headers }, signal: AbortSignal.timeout(seconds * 1000) })
    } catch {
      throw new Problem('website_off', `The website at ${at} isn’t answering. Start it, then try again.`)
    }
  }
  async function call<Answer>(action: string, body?: object): Promise<Answer> {
    const response = await ask(action, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: BRIDGE_VERSION, ...body }) })
    return read<Answer>(response)
  }
  async function read<Answer>(response: Response): Promise<Answer> {
    const answer = await response.json().catch(() => undefined) as (Answer & { message?: string; problems?: ContentProblem[] }) | undefined
    if (response.ok && answer) return answer
    // Something in front of the website, such as what does its HTTPS, has answers of its own.
    if (!answer?.message) {
      if (response.status === 413) throw new Problem('website_refused', `What’s in front of the website at ${at} doesn’t let something this large through. Raise its limit on the size of what’s sent.`)
      if ([504, 524].includes(response.status)) throw new Problem('website_off', `What’s in front of the website at ${at} stopped waiting for it. It may still have finished, so look again in a moment.`)
      if (response.status > 501) throw new Problem('website_off', `The website at ${at} isn’t answering. What’s in front of it is (${response.status}). Start the website, then try again.`)
    }
    throw new Problem(response.status === 422 ? 'invalid' : 'website_refused', answer?.message ?? `The website gave an answer that Wiblet can’t read (${response.status}).`, answer?.problems)
  }
  return {
    at,
    url,
    /** What the website's code offers, and the version of everything that's live on it. */
    describe: async () => {
      const answer = await call<{ bridge?: number; site: SiteDescription; codeVersion: number; live: Record<string, string>; /** Its code has changed since it was built. */ older?: true; /** Pictures that its code uses, and it doesn't have yet. */ needs?: string[]; /** What has gone wrong for visitors since it started. */ faults?: Fault[]; /** Only if it runs from its code on someone's own computer. */ local?: Local }>('site')
      if (answer.bridge !== BRIDGE_VERSION) throw new Problem('website_refused', `The website at ${url} was built with a different version of Wiblet, and this admin can’t publish to it. What’s live stays as it is. Update the website’s Wiblet and deploy it again.`)
      // A website can have a newer Wiblet than its admin, and this admin would spoil what it doesn't know.
      const kinds = [...answer.site.pages, ...answer.site.collections ?? []].flatMap(({ fields }) => everyField(fields)).map(([, { kind }]) => kind)
      const unknown = kinds.find((kind) => !Object.hasOwn(field, kind))
      if (unknown) throw new Problem('website_refused', `The website at ${url} has a kind of field that this admin doesn’t know, “${unknown}”. What’s live stays as it is. Update the admin’s Wiblet.`)
      return answer
    },
    release: (page: string) => call<Released>('release', { page }),
    /** Everything that's live, as the website has it. */
    async everything(ids: string[]) {
      const response = await ask('content', {}, 60)
      if (response.ok) return (await read<{ published: Record<string, Released> }>(response)).published
      // A website from before it could give everything at once.
      const published: Record<string, Released> = {}
      for (const id of ids) published[id] = await call<Released>('release', { page: id })
      return published
    },
    /** Which build it runs, if it's one that takes builds. */
    async running(): Promise<{ build: string | undefined } | undefined> {
      const response = await ask('build')
      return response.status === 404 ? undefined : { build: (await read<HostState>(response)).now }
    },
    /** The builds it has. Only one that's run by host.ts has any. */
    async builds() {
      const response = await ask('build')
      if (response.status === 404) throw new Problem('website_refused', `The website at ${url} runs a build that was copied there by hand, so Wiblet can’t send it another. Run it with Wiblet’s website image instead.`)
      return read<HostState>(response)
    },
    sendBuild: async (id: string, file: ReadableStream, size: number) => read<Tried>(await ask(`build/${id}`, { method: 'PUT', body: file, headers: { 'content-length': String(size) }, duplex: 'half' } as RequestInit, 600)),
    useBuild: async (id: string) => read<Tried>(await ask(`build/${id}`, { method: 'POST' }, 600)),
    /** Where its secrets stand, or nothing if they can't be set from here. */
    async secrets(names: string[]): Promise<{ secrets: Record<string, SecretState>; /** The website's folder, if it runs from its code on someone's own computer. */ folder?: string } | undefined> {
      const response = await ask(`secrets?names=${names.join(',')}`)
      // An older one doesn't know what this is, and says so with either of these.
      return [404, 503].includes(response.status) ? undefined : read<{ secrets: Record<string, SecretState>; folder?: string }>(response)
    },
    /** Sets one, or takes it away. Its code starts again with it, and draws every page, before visitors get it. It gives the pages that are still broken, if any were before. */
    async setSecret(name: string, value: string | null, by: string) {
      if (!isPrivate(at)) throw new Problem('invalid', `Wiblet reaches the website at ${at}, where others on the way could read this. Give the admin its https:// address in WIBLET_SITE_URL first.`)
      return (await read<{ problems: { path: string; message: string }[] }>(await ask(`secrets/${name}`, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value, by }) }, 600))).problems
    },
    /** Has it draw every page, and gives the ones that its code fails on. */
    check: async () => (await read<Tried>(await ask('check', {}, 60))).problems,
    /** What a visitor gets. It never throws, because a page that fails is an answer too. */
    visit: async (path: string, method = 'GET') => {
      try { const response = await fetch(at + encodeURI(path), { method, redirect: 'manual', signal: AbortSignal.timeout(20_000) }); return { status: response.status, html: await response.text() } } catch { return { status: 0, html: '' } }
    },
    /** A piece of a plugin's screen, which the website works out. */
    pluginScreen: async (plugin: string, screen: ScreenPlace, page: string | undefined, params: Params, owner: boolean) => (await read<{ blocks: Block[] }>(await ask('plugin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: BRIDGE_VERSION, draws: 2, plugin, screen, page, params, owner }) }, 60))).blocks,
    pluginData: async (plugin: string, data: string, input: unknown) => (await read<{ answer: Gives[keyof Gives] }>(await ask('plugin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: BRIDGE_VERSION, plugin, data, input }) }, 60))).answer,
    usePlugin: async (plugin: string, tool: string, input: unknown, by: string, owner: boolean) => (await read<{ answer: unknown }>(await ask('plugin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: BRIDGE_VERSION, plugin, tool, input, by, owner }) }, 60))).answer,
    /** Puts all of the content on a draft website at once. */
    fill: (published: Record<string, Released>, { redirects }: Addresses) => call<object>('content', { published, redirects }),
    /** Tells it what changed in the drafts, or with all, everything that's in them. One that's gone is null. A build from before it could show them says no. */
    fillDrafts: async (drafts: Record<string, { content: Content; slug?: string } | null>, all: boolean) => {
      const response = await ask('drafts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: BRIDGE_VERSION, drafts, all }) })
      if (response.status === 404) return false
      await read(response)
      return true
    },
    /** Where old addresses lead, and what visitors didn't find. The website keeps both. */
    addresses: () => call<Addresses>('addresses'),
    redirect: (change: { from: string; to: string | null; by: string } | { from: string; remove: true }) => call<Addresses>('redirect', change),
    preview: (page: string, content: Content) => call<{ html: string }>('preview', { page, content }),
    /** Has it draw these pages as they'd be with this content, and gives the ones that would break. */
    tryOut: async (what: { page: string; content: Content; slug?: string; only: string[] }) => read<{ broken: { id: string; path: string; message: string }[] }>(await ask('try', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bridge: BRIDGE_VERSION, ...what }) }, 60)),
    /** What nobody sees yet, because the code that shows it is about to go live. */
    publishEarly: (page: string, release: Release) => call<{ version: string }>('publish', { page, early: true, ...release }),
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
      try { response = await fetch(src.startsWith('data:') ? src : at + src, { ...(!src.startsWith('data:') && isDraft && { headers: { authorization: `Bearer ${key}` } }), signal: AbortSignal.timeout(60_000) }) } catch { return }
      return response.ok ? Buffer.from(await response.arrayBuffer()) : undefined
    },
    /** Shows a website that runs from its code what's being done in the admin. */
    work: (work: Work) => call<Shown>('work', work),
    takeDown: (page: string) => call<{ page: string }>('takedown', { page }),
  }
}
export type Website = ReturnType<typeof connectWebsite>
