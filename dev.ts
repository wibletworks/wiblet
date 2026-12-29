// Starts the admin and the website, each in its own process. Either one can stop without the other.
import { spawn } from 'node:child_process'
import { build } from 'vite'
import { localKeys } from 'wiblet/keys'

if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error(`Wiblet needs Node 24 or newer. This is ${process.version}.`)
  process.exit(1)
}
localKeys('.wiblet')
await build({ root: 'apps/admin/ui', logLevel: 'warn' })

const parts = Object.entries({ website: 'sites/docs/server.ts', admin: 'apps/admin/src/main.ts' }).map(([name, file]) => {
  const child = spawn(process.execPath, [file], { stdio: 'inherit' })
  child.on('exit', (code) => { if (code) console.error(`The ${name} stopped with an error. The other one keeps running. Press Ctrl+C to stop it.`) })
  return child
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => parts.forEach((child) => child.kill(signal)))
