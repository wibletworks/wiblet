// Someone's browser, without the screens: it keeps cookies and goes where it's sent.
import assert from 'node:assert/strict'
import type { install } from './install.ts'

type Install = Awaited<ReturnType<typeof install>>

export function browser(it: Install) {
  const jars = new Map<string, Map<string, string>>()
  const go = async (address: string, options: RequestInit = {}): Promise<Response> => {
    const url = new URL(address, it.admin.url)
    const jar = jars.get(url.host) ?? new Map<string, string>()
    jars.set(url.host, jar)
    const response = await fetch(url, { redirect: 'manual', ...options, headers: { ...options.headers, cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } })
    for (const one of response.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(one)!
      if (value && !/max-age=0|expires=Thu, 01 Jan 1970/i.test(one)) jar.set(name, value); else jar.delete(name)
    }
    return response
  }
  const post = async (name: string, input: object = {}, headers: Record<string, string> = {}) => {
    const response = await go(`/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(input) })
    return { status: response.status, body: await response.json() as any }
  }
  /** Follows every step to the provider and back, and says where in the admin it ends. */
  const sentBack = async (why: object = {}) => {
    const { status, body } = await post('elsewhere', why)
    assert.equal(status, 200, body.message)
    // The provider asks who it is each time.
    jars.delete(new URL(body.url).host)
    for (let next = new URL(body.url); ;) {
      const to = (await go(next.href)).headers.get('location')
      if (!to) return next.pathname + next.search
      next = new URL(to, next)
      if (next.origin === new URL(it.admin.url).origin && next.pathname !== '/signed-in') return next.pathname + next.search
    }
  }
  return {
    go, post, sentBack,
    cookies: () => jars.get(new URL(it.admin.url).host) ?? new Map<string, string>(),
    me: async () => (await go('/api/me')).json() as Promise<any>,
    /** The same, and then who they are. */
    elsewhere: async (why: object = {}) => { await sentBack(why); return (await go('/api/me')).json() as Promise<any> },
  }
}
