// Helpers for trying a plugin with a stand-in for the service behind it.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { createElement, type ReactNode } from 'react'
import { BRIDGE_VERSION, definePage, defineSite, type Plugin } from 'wiblet'
import { createWebsite } from '../packages/wiblet/src/website.ts'
import { openDatabaseFor } from './install.ts'

export async function serve(t: TestContext, answer: RequestListener) {
  const server = createServer(answer)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** A small website with some plugins, and a way to ask them things like the admin does. */
export async function openWebsite(t: TestContext, plugins: Plugin[], env: NodeJS.ProcessEnv, more: Partial<Parameters<typeof createWebsite>[0]> = {}, component: () => ReactNode = () => createElement('p', null, 'Hello')) {
  const data = more.data ?? mkdtempSync(join(tmpdir(), 'wiblet-'))
  const database = more.database ?? await openDatabaseFor(t)
  const site = defineSite({ name: 'The Harbour', layout: ({ children }) => createElement('html', null, createElement('head'), createElement('body', null, children)), pages: { home: definePage({ title: 'Home', path: '/', component }) }, plugins })
  const website = createWebsite({ load: async () => site, key: 'key', data, env, database, address: 'https://harbour.example', ...more })
  t.after(async () => { await website.idle(); await website.stop(); rmSync(data, { recursive: true, force: true }) })
  const url = await serve(t, (request, response) => void website.answer(request, response))
  const ask = async (body: object) => { const response = await fetch(`${url}/_wiblet/plugin`, { method: 'POST', headers: { authorization: 'Bearer key' }, body: JSON.stringify({ bridge: BRIDGE_VERSION, draws: 2, ...body }) }); return { status: response.status, body: await response.json() as any } }
  return { url, data, database, website, ask, tool: (plugin: string, tool: string, input: object = {}) => ask({ plugin, tool, input }), screen: (plugin: string, screen = 'menu', params: object = {}) => ask({ plugin, screen, params }), page: (plugin: string, page: string, params: object = {}, owner = false) => ask({ plugin, page, params, owner }) }
}
