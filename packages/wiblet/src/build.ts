// Makes a live website: one folder with its code, its files and the parts of Wiblet it runs on. It needs Node and nothing else.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { build } from 'vite'
import { BRIDGE_VERSION } from './index.ts'

const ENTRY = 'virtual:wiblet-live'

export async function buildSite({ root, out = join(root, 'dist') }: { root: string; out?: string }) {
  mkdirSync(dirname(out), { recursive: true })
  // Built beside the last one and swapped in at the end, so a build that fails leaves the last one alone.
  const next = mkdtempSync(`${out}-next-`)
  // Vite goes by this, whatever the terminal had it set to.
  const { NODE_ENV } = process.env
  process.env.NODE_ENV = 'production'
  try {
    const made = await build({
      root,
      configFile: false,
      logLevel: 'warn',
      publicDir: false,
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [{
        name: 'wiblet-live',
        resolveId: (id) => (id === ENTRY ? `\0${ENTRY}` : undefined),
        load: (id) => (id === `\0${ENTRY}`
          ? `import 'wiblet/unset'\nimport site from '/src/site.tsx'\nimport { startLive } from 'wiblet/live'\nawait startLive(site, import.meta.dirname).catch((error) => { console.error(error.code === 'EADDRINUSE' ? \`The website can’t start, because something else is using port \${error.port}. Choose another with PORT.\` : error.message); process.exit(1) })\n`
          : undefined),
      }],
      ssr: { noExternal: true },
      build: { ssr: true, ssrEmitAssets: true, outDir: next, emptyOutDir: false, target: 'node24', minify: false, rolldownOptions: { input: ENTRY, output: { entryFileNames: 'server.js', codeSplitting: false } } },
    })
    mkdirSync(join(next, 'public'))
    if (existsSync(join(root, 'public'))) cpSync(join(root, 'public'), join(next, 'public'), { recursive: true })
    if (existsSync(join(next, 'assets'))) renameSync(join(next, 'assets'), join(next, 'public/assets'))
    // With its files there, because one of them may be in the way of something in the code.
    try { execFileSync(process.execPath, [join(next, 'server.js')], { env: { PATH: process.env.PATH, WIBLET_TRY: '1' }, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', timeout: 60_000 }) } catch (error) {
      const said = String((error as { stderr?: string }).stderr ?? '')
      throw new Error(`The website’s code doesn’t start. ${/^\w*Error: (.+)$/m.exec(said)?.[1] ?? said.trim()}`)
    }
    // The stylesheets that the code imports without saying where they go. The live website puts them on every page.
    const styles = [made].flat().flatMap((one) => ('output' in one ? one.output : [])).flatMap((one) => (one.type === 'chunk' ? [...one.viteMetadata?.importedCss ?? []] : [])).map((file) => `/${file}`)
    const { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')) as { version: string }
    writeFileSync(join(next, 'package.json'), JSON.stringify({ private: true, type: 'module', engines: { node: '>=24' }, wiblet: { version, bridge: BRIDGE_VERSION, builtAt: new Date().toISOString(), ...(styles.length && { styles }) } }, null, 2))
    const last = `${next}-last`
    if (existsSync(out)) renameSync(out, last)
    renameSync(next, out)
    rmSync(last, { recursive: true, force: true })
  } catch (error) {
    rmSync(next, { recursive: true, force: true })
    throw error
  } finally {
    if (NODE_ENV === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = NODE_ENV
  }
  return out
}
