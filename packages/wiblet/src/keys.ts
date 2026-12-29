// The two keys of a local install, made on first use and kept out of git.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Keys {
  /** Lets the admin publish to the website. */
  site: string
  /** Lets an agent use the admin's MCP server. */
  agent: string
}

const make = (kind: string) => `wiblet_${kind}_${randomBytes(24).toString('base64url')}`

export function localKeys(folder: string): Keys {
  const file = join(folder, 'keys.json')
  mkdirSync(folder, { recursive: true })
  try {
    writeFileSync(file, JSON.stringify({ site: make('site'), agent: make('agent') }, null, 2), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const saved = JSON.parse(readFileSync(file, 'utf8')) as Keys
  return { site: process.env.WIBLET_SITE_KEY ?? saved.site, agent: process.env.WIBLET_AGENT_KEY ?? saved.agent }
}

/** Starts part of Wiblet from the command line, and says so plainly when its port is taken. */
export async function startOrExplain(name: string, setting: string, start: () => Promise<{ url: string; unpublished?: string[] }>) {
  try {
    const { url, unpublished } = await start()
    console.log(`${name.padEnd(8)} ${url}`)
    if (unpublished?.length) console.log(`         Not published, so visitors can’t see: ${unpublished.join(', ')}`)
  } catch (error) {
    const { code, port } = error as { code?: string; port?: number }
    if (code !== 'EADDRINUSE') throw error
    console.error(`The ${name.toLowerCase()} can’t start, because something else is using port ${port}. Close that, or choose another port with ${setting}=4999.`)
    process.exit(1)
  }
}
