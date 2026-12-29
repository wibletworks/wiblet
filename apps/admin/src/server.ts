// The admin's web server: the screens, the operations behind them, and the MCP server. It only listens on this computer.
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import type { Keys } from 'wiblet/keys'
import { readJson, sameKey } from 'wiblet/site'
import { answerMcp } from './mcp.ts'
import { operations, run, type Context } from './operations.ts'
import { Problem, type ProblemCode } from './problem.ts'
import { openStore } from './store.ts'
import { connectWebsite } from './website.ts'

const STATUS: Record<ProblemCode, number> = { invalid: 422, not_found: 404, changed_since: 409, website_off: 502, website_refused: 502 }
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }

export interface AdminOptions {
  port: number
  /** Where the website is running. */
  websiteUrl: string
  keys: Keys
  /** The SQLite file. */
  database: string
  /** The folder of Wiblet's guides. */
  guides: string
  /** The built screens. */
  screens: string
}

export async function startAdmin({ port, websiteUrl, keys, database, guides, screens }: AdminOptions) {
  const store = openStore(database)
  const context = { store, website: connectWebsite(websiteUrl, keys.site), guides }
  const as = (by: string): Context => ({ ...context, by })

  const send = (response: ServerResponse, status: number, body: unknown) => {
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    // There's no sign-in yet, so only pages from this admin, opened on this computer, may use it.
    const host = request.headers.host ?? ''
    if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host)) return send(response, 403, { message: 'Open the admin at localhost.' })
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://admin').pathname)

    if (path === '/mcp') {
      if (!sameKey(request.headers.authorization, keys.agent)) return send(response, 401, { message: 'Send the agent key as a bearer token. The admin’s Agents screen shows it.' })
      if (request.method !== 'POST') return response.writeHead(405, { allow: 'POST' }).end()
      return answerMcp(as('Agent'), request, response, await readJson(request))
    }

    if (path.startsWith('/api/')) {
      const { origin } = request.headers
      if (origin && origin !== `http://${host}`) return send(response, 403, { message: 'This came from another website.' })
      if (path === '/api/connection' && request.method === 'GET') {
        return send(response, 200, { url: `http://${host}/mcp`, key: keys.agent, tools: Object.values(operations).map(({ title, ...rest }) => ({ title, goesLive: 'goesLive' in rest })) })
      }
      if (request.method !== 'POST' || request.headers['content-type'] !== 'application/json') return send(response, 405, { message: 'Send JSON with POST.' })
      return send(response, 200, await run(as('You'), path.slice(5), await readJson(request)))
    }

    const asset = join(screens, normalize(path))
    const file = extname(path) && existsSync(asset) ? asset : join(screens, 'index.html')
    if (extname(path) && file !== asset) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'content-security-policy': "frame-ancestors 'none'", 'x-content-type-options': 'nosniff' })
    response.end(readFileSync(file))
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (response.headersSent) return response.end()
      if (error instanceof Problem) return send(response, STATUS[error.code], { code: error.code, message: error.message, problems: error.problems })
      if (error instanceof SyntaxError || error instanceof URIError) return send(response, 400, { message: 'That request can’t be read.' })
      console.error(error)
      send(response, 500, { message: 'Wiblet hit a fault of its own. Its terminal shows more.' })
    })
  })
  await new Promise<void>((done, failed) => server.once('error', failed).listen(port, '127.0.0.1', done))
  return {
    url: `http://localhost:${(server.address() as { port: number }).port}`,
    stop: async () => { server.closeAllConnections(); await new Promise((done) => server.close(done)); store.close() },
  }
}
