// Runs a website on your own computer, from its source, and shows each change to the code on the pages that are open. build.ts makes the live one.
import { readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, relative, resolve, sep } from 'node:path'
import { createLogger, createServer as createVite, isCSSRequest, searchForWorkspaceRoot, type EnvironmentModuleNode, type ViteDevServer } from 'vite'
import { faultOf, faultPage, openWork, previewPlugin, watchCode, withInfo, type Drawn } from './dev.ts'
import { listen } from './http.ts'
import type { Site } from './index.ts'
import { startLocalDatabase } from './local-database.ts'
import { openLocalSecrets } from './local-secrets.ts'
import { saySlips, slipsAt } from './slips.ts'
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

/** Everything that can be imported from Wiblet. Two copies of one of them wouldn't share what a page is drawn with. */
const PARTS = Object.keys((JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')) as { exports: Record<string, unknown> }).exports).filter((name) => /^\.\/[a-z-]+$/.test(name)).map((name) => `wiblet${name.slice(1)}`)

const savedAt = (file: string) => statSync(file, { throwIfNoEntry: false })?.mtimeMs

/** The stylesheets that the code imports by themselves, in order. One that it asks the address of, with ?url, is linked by the code. */
async function stylesOf(vite: ViteDevServer) {
  const [found, seen] = [new Set<string>(), new Set<unknown>()]
  const look = (one: EnvironmentModuleNode | undefined) => {
    if (!one || seen.has(one)) return
    seen.add(one)
    // What a stylesheet brings in is part of it already.
    if (isCSSRequest(one.url) && !one.url.includes('?')) found.add(one.url)
    else if (!one.url.includes('?')) for (const next of one.importedModules) look(next)
  }
  look(await vite.environments.ssr.moduleGraph.getModuleByUrl('/src/site.tsx'))
  return [...found]
}

/** Whether an address is one of the website's own, and not a file or something of Vite's. */
const isPage = (root: string, url = '/') => { const [, path] = /^(\/(?![@_])[^.?]*)(\?|$)/.exec(url) ?? []; return path !== undefined && !statSync(join(root, 'public', path), { throwIfNoEntry: false })?.isFile() }

export async function startSite({ root, port, key, data = join(root, '.wiblet'), watch = true }: SiteOptions) {
  let changes = 0
  let runAgain = () => {}
  // Settings for plugins, such as a key for sending email.
  const secrets = openLocalSecrets({ root, data, key, dotEnv: watch, changed: () => { changes++; runAgain() } })
  // Someone who'd rather have a server of their own can name it.
  const local = process.env.WIBLET_DATABASE_URL ? undefined : await startLocalDatabase(join(data, 'database'))
  const server = createServer()
  if (watch) process.env.WIBLET_CODE_ROOT = root
  // Of all that Wiblet keeps beside the code, only what's published changes a page. The databases and pictures are many files, and a Mac without fsevents looks at each one ten times a second.
  const published = join(data, 'published.json')
  // A change to .env is seen by local-secrets.ts. Vite would start itself again for one.
  const ignored = [(file: string) => { const path = resolve(file); return path === join(root, '.env') || path !== published && [data + sep, join(root, 'dist') + sep, join(root, 'dist-next-')].some((start) => path.startsWith(start)) }]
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
    ssr: { external: ['wiblet', ...PARTS] },
    server: { middlewareMode: true, hmr: watch && { server }, ws: watch ? undefined : false, watch: watch ? { ignored } : null, fs: { allow: [searchForWorkspaceRoot(root), import.meta.dirname], deny: ['.wiblet/**', '**/.wiblet/**', '.env', '.env.*', '**/.git/**'] } },
  })
  const work = openWork(root, (news) => vite.ws.send('wiblet:work', news), () => vite.ws.clients.size)
  if (watch) vite.ws.on('wiblet:drawn', (page: Drawn) => work.drew(page))
  let close = async () => {}
  const stop = async () => { work.stop(); for (const one of settling.values()) clearTimeout(one); await vite.close(); server.closeAllConnections(); await new Promise((done) => server.close(done)); await close(); await local?.stop(); secrets.stop() }
  // The code may have read them as it started, so all of it runs again.
  runAgain = () => { vite.environments.ssr.moduleGraph.invalidateAll(); vite.ws.send('wiblet:changed', {}) }
  let imported: string[] = []
  const change = watch ? watchCode(root) : undefined
  // Word of a save can come while the file is only half written, and Vite's watcher leaves out a second save within 50 ms, such as an editor tidying the code. So each file gets a moment, and if it was saved again in that time, everyone hears of it again.
  /** Says what people or agents can't use well in the code, once for each thing. */
  const warned = new Set<string>()
  const warn = () => { const fresh = slipsAt(root).filter(({ file, message }) => !warned.has(file + message)); for (const { file, message } of fresh) warned.add(file + message); if (fresh.length) console.warn(`\n${saySlips(fresh)}\n`) }
  const settling = new Map<string, ReturnType<typeof setTimeout>>()
  // Publishing shows on open pages too, but it isn't a change to the code.
  for (const event of ['change', 'add', 'unlink'] as const) vite.watcher.on(event, (file) => {
    if (file !== published) changes++
    const saved = savedAt(file)
    clearTimeout(settling.get(file))
    settling.set(file, setTimeout(() => {
      settling.delete(file)
      if (savedAt(file) !== saved) return void vite.watcher.emit('change', file)
      vite.ws.send('wiblet:changed', file === published ? {} : change?.(file))
      work.saved(file)
      if (watch && file.startsWith(join(root, 'src') + sep)) warn()
    }, 55))
  })

  try {
    const website = createWebsite({
      key,
      data,
      database: local?.url ?? process.env.WIBLET_DATABASE_URL,
      secrets,
      changes: () => changes,
      styles: () => imported,
      load: async () => {
        try {
          const site = (await vite.ssrLoadModule('/src/site.tsx')).default as Site
          imported = await stylesOf(vite)
          return site
        } catch (error) {
          vite.ssrFixStacktrace(error as Error)
          throw error
        }
      },
      ...(watch && {
        dev: {
          ...work,
          page: async (path, html, info) => {
            told = ''
            return withInfo(await vite.transformIndexHtml(path, html), { ...info, doing: work.doing() })
          },
          error: (path, error, clean) => {
            if (error instanceof Error) vite.ssrFixStacktrace(error)
            const raw = faultOf(root, error)
            const fault = { ...raw, message: clean(raw.message), ...(raw.stack && { stack: clean(raw.stack) }), ...(raw.frame && { frame: clean(raw.frame) }) }
            const words = `\n${fault.message}${fault.loc && !fault.message.includes(' ]\n') ? `\n  at ${relative(root, fault.loc.file)}:${fault.loc.line}:${fault.loc.column}\n${fault.frame ?? ''}` : ''}\n`
            if (words !== told) console.error(told = words)
            return vite.transformIndexHtml(path, faultPage(fault))
          },
        },
      }),
    })
    close = website.stop
    server.on('request', (request, response) => {
      // Vite would give a script that asks for /classes a classes.json from beside the code, in place of the page there.
      if (request.url?.startsWith('/_wiblet/') || isPage(root, request.url)) void website.answer(request, response)
      else vite.middlewares(request, response, () => void website.answer(request, response))
    })
    const url = await listen(server, port)
    if (watch) warn()
    return { url, unpublished: await website.unpublished().catch(() => []), stop }
  } catch (error) {
    await stop().catch(() => undefined)
    throw error
  }
}
