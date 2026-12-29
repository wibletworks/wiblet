// Runs a website on your own computer, from its source, and reloads open pages as the code changes. build.ts makes the live one.
import { createServer } from 'node:http'
import { basename, join } from 'node:path'
import { createServer as createVite } from 'vite'
import { listen } from './http.ts'
import type { Site } from './index.ts'
import { createWebsite } from './website.ts'

export interface SiteOptions {
  /** The website's folder. Its site is the default export of src/site.tsx. */
  root: string
  port: number
  /** The key that the admin publishes with. */
  key: string
  /** Where the published content is kept. */
  data?: string
  /** Reload open pages when the code changes. */
  watch?: boolean
}

export async function startSite({ root, port, key, data = join(root, '.wiblet'), watch = true }: SiteOptions) {
  const server = createServer()
  const vite = await createVite({
    root,
    configFile: false,
    appType: 'custom',
    logLevel: 'warn',
    // One copy of wiblet, shared by this file and the website's code.
    ssr: { external: ['wiblet'] },
    server: { middlewareMode: true, hmr: watch && { server }, ws: watch ? undefined : false, watch: watch ? undefined : null, fs: { deny: ['.wiblet/**', '**/.wiblet/**', '.env', '.env.*', '**/.git/**'] } },
  })
  const stop = async () => { await vite.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)) }
  let changes = 0
  // Publishing reloads open pages too, but it isn't a change to the code. A build isn't either.
  for (const event of ['change', 'add', 'unlink'] as const) vite.watcher.on(event, (file) => {
    if (file.startsWith(join(root, 'dist')) || (file.startsWith(data) && basename(file) !== 'published.json')) return
    if (!file.startsWith(data)) changes++
    vite.ws.send({ type: 'full-reload' })
  })

  try {
    const website = createWebsite({
      key,
      data,
      explain: watch,
      changes: () => changes,
      load: async () => {
        try {
          return (await vite.ssrLoadModule('/src/site.tsx')).default as Site
        } catch (error) {
          vite.ssrFixStacktrace(error as Error)
          throw error
        }
      },
      ...(watch && { finish: (path, html) => vite.transformIndexHtml(path, html) }),
    })
    server.on('request', (request, response) => {
      if (request.url?.startsWith('/_wiblet/')) void website.answer(request, response)
      else vite.middlewares(request, response, () => void website.answer(request, response))
    })
    const url = await listen(server, port)
    return { url, unpublished: await website.unpublished().catch(() => []), stop }
  } catch (error) {
    await stop().catch(() => undefined)
    throw error
  }
}
