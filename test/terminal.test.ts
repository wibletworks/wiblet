// Starting and stopping from a terminal: nothing is left behind, and a taken port says who has it.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { install } from './install.ts'

const root = join(import.meta.dirname, '..')
const run = (file: string, env: Record<string, string> = {}, args: string[] = [], cwd = root) => {
  const child = spawn(process.execPath, [file, ...args], { cwd, env: { PATH: process.env.PATH, ...env }, stdio: 'pipe' })
  const it = { child, said: '', stopped: new Promise<number | null>((done) => child.once('close', done)) }
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { it.said += text })
  return it
}

test('a port that another Wiblet has is named, with how to stop it', async (t) => {
  const it = await install(t)
  const port = (url: string) => new URL(url).port
  const website = run(join(root, 'packages/wiblet/src/cli.ts'), { WIBLET_SITE_PORT: port(it.site.url) }, ['dev'], join(root, 'test/example'))
  assert.equal(await website.stopped, 1)
  assert.match(website.said, new RegExp(`another Wiblet website is already using port ${port(it.site.url)}`))
  assert.match(website.said, /To stop it: {2}(kill \d+|press Ctrl\+C)/)
  const admin = run('apps/admin/src/main.ts', { WIBLET_ADMIN_PORT: port(it.admin.url) })
  assert.equal(await admin.stopped, 1)
  assert.match(admin.said, /another Wiblet admin is already using port/)
})

test('nothing carries on after what started it is stopped or killed', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const at = (name: string) => JSON.stringify(join(root, 'packages/wiblet/src', name))
  writeFileSync(join(folder, 'part.ts'), `import { startOrExplain } from ${at('terminal.ts')}\nsetInterval(() => {}, 1000)\nawait startOrExplain('Website', 'X', async () => ({ url: 'pid ' + process.pid }))\n`)
  writeFileSync(join(folder, 'both.ts'), `import { runTogether } from ${at('terminal.ts')}\nrunTogether([{ args: [${JSON.stringify(join(folder, 'part.ts'))}] }])\n`)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGKILL'] as const) {
    const both = run(join(folder, 'both.ts'))
    while (!/pid \d+/.test(both.said)) await new Promise((done) => setTimeout(done, 20))
    both.child.kill(signal)
    // This waits for the part as well, because it holds the same output open until it's gone.
    await both.stopped
  }
})
