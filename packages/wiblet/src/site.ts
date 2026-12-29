// Runs a website on your own computer, from its source, and shows each change to the code on the pages that are open. build.ts makes the live one.
import { statSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, join, relative } from 'node:path'
import { createLogger, createServer as createVite, searchForWorkspaceRoot } from 'vite'
import { faultOf, faultPage, previewPlugin, watchCode, withInfo } from './dev.ts'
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
  /** Show changes to the code on open pages, and everything else the preview has. */
  watch?: boolean
}

const savedAt = (file: string) => statSync(file, { throwIfNoEntry: false })?.mtimeMs

export async function startSite({ root, port, key, data = join(root, '.wiblet'), watch = true }: SiteOptions) {
  const server = createServer()
  if (watch) process.env.WIBLET_CODE_ROOT = root
  const logger = createLogger('warn')
  // The website says this itself, once.
  const say = logger.error
  logger.error = (message, options) => { if (!message.includes('Error when evaluating SSR module')) say(message, options) }
  let told = ''
  const vite = await createVite({
    root,
    configFile: false,
    appType: 'custom',
    customLogger: logger,
    plugins: watch ? [previewPlugin()] : [],
    // Each element says where in the code it was written.
    ...(watch && { oxc: { jsx: { runtime: 'automatic', development: true, importSource: 'wiblet' } } }),
    // One copy of wiblet, shared by this file and the website's code.
    ssr: { external: ['wiblet'] },
    server: { middlewareMode: true, hmr: watch && { server }, ws: watch ? undefined : false, watch: watch ? undefined : null, fs: { allow: [searchForWorkspaceRoot(root), import.meta.dirname], deny: ['.wiblet/**', '**/.wiblet/**', '.env', '.env.*', '**/.git/**'] } },
  })
  const stop = async () => { await vite.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)) }
  let changes = 0
  const change = watch ? watchCode(root) : undefined
  // Publishing shows on open pages too, but it isn't a change to the code. A build isn't either.
  for (const event of ['change', 'add', 'unlink'] as const) vite.watcher.on(event, (file) => {
    if (file.startsWith(join(root, 'dist')) || (file.startsWith(data) && basename(file) !== 'published.json')) return
    if (!file.startsWith(data)) changes++
    vite.ws.send('wiblet:changed', file.startsWith(data) ? {} : change?.(file))
    // Vite's watcher leaves out a second save that comes within 50 ms, such as an editor tidying the code as it saves.
    const saved = savedAt(file)
    if (saved) setTimeout(() => { if (savedAt(file) !== saved) vite.watcher.emit('change', file) }, 80).unref()
  })

  try {
    const website = createWebsite({
      key,
      data,
      changes: () => changes,
      load: async () => {
        try {
          return (await vite.ssrLoadModule('/src/site.tsx')).default as Site
        } catch (error) {
          vite.ssrFixStacktrace(error as Error)
          throw error
        }
      },
      ...(watch && {
        dev: {
          page: async (path, html, info) => withInfo(await vite.transformIndexHtml(path, html), info),
          error: (path, error) => {
            if (error instanceof Error) vite.ssrFixStacktrace(error)
            const fault = faultOf(root, error)
            const words = `\n${fault.message}${fault.loc && !fault.message.includes(' ]\n') ? `\n  at ${relative(root, fault.loc.file)}:${fault.loc.line}:${fault.loc.column}\n${fault.frame ?? ''}` : ''}\n`
            if (words !== told) console.error(told = words)
            return vite.transformIndexHtml(path, faultPage(fault))
          },
        },
      }),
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
