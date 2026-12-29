// The key of a local install, made on first use and kept out of git.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Keys {
  /** Lets the admin publish to the website. */
  site: string
  /** An older Wiblet made this for agents. The admin still takes it, until someone removes it there. */
  agent?: string | undefined
}

export function localKeys(folder: string): Keys {
  const file = join(folder, 'keys.json')
  mkdirSync(folder, { recursive: true })
  try {
    writeFileSync(file, JSON.stringify({ site: `wiblet_site_${randomBytes(24).toString('base64url')}` }, null, 2), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const saved = JSON.parse(readFileSync(file, 'utf8')) as Keys
  return { site: process.env.WIBLET_SITE_KEY ?? saved.site, agent: process.env.WIBLET_AGENT_KEY ?? saved.agent }
}
