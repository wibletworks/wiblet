// The keys and other settings of a website that runs from its code on someone's own computer. An owner sets them in the admin, as on a server. What's in the terminal or in the website's .env wins, and a change to either of those two files works without starting the website again.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { isSecretName, openSecrets, type SecretState } from './secrets.ts'

export function openLocalSecrets({ root, data, key, dotEnv = true, changed = () => {} }: { root: string; data: string; key: string; /** Whether the website's .env counts. */ dotEnv?: boolean; /** The website's code has to run again. */ changed?: () => void }) {
  const place = join(root, '.env')
  const env = process.env
  const terminal = { ...env }
  const read = (): NodeJS.Dict<string> => { try { return dotEnv && existsSync(place) ? parseEnv(readFileSync(place, 'utf8')) : {} } catch (error) { console.error(`The website’s .env can’t be read. ${(error as Error).message}`); return {} } }
  const savedAt = () => (dotEnv ? statSync(place, { throwIfNoEntry: false })?.mtimeMs : undefined)
  /** What decides before the admin does. */
  const outside: NodeJS.ProcessEnv = {}
  let seen = savedAt()
  const lookOutside = () => { for (const name of Object.keys(outside)) delete outside[name]; Object.assign(outside, read(), terminal) }
  lookOutside()
  // What Wiblet and Node use themselves is only looked at once, as the website starts.
  for (const [name, value] of Object.entries(outside)) if (!Object.hasOwn(terminal, name)) env[name] = value
  const fixed = new Set(Object.keys(outside).filter((name) => !Object.hasOwn(terminal, name) && !isSecretName(name)))
  const secrets = openSecrets({ data, key, env: outside })

  /** The names that are in the environment because of this. */
  let mine = new Set(Object.keys(outside).filter((name) => !Object.hasOwn(terminal, name)))
  const put = (next: NodeJS.Dict<string>) => {
    let differs = false
    for (const name of new Set([...mine, ...Object.keys(next)])) {
      if (fixed.has(name) || env[name] === next[name]) continue
      differs = true
      if (next[name] === undefined) delete env[name]; else env[name] = next[name]
    }
    mine = new Set([...Object.keys(next), ...fixed])
    return differs
  }
  const wanted = () => ({ ...Object.fromEntries(Object.entries(outside).filter(([name]) => !Object.hasOwn(terminal, name) && isSecretName(name))), ...secrets.values() })
  put(wanted())
  const lost = Object.entries(secrets.about([])).filter(([, one]) => one.lost).map(([name]) => name)
  if (lost.length) console.error(`These secrets were kept with another key, so the website runs without them: ${lost.join(', ')}. Set them again in the admin.`)

  return {
    /** Someone may have changed .env. */
    look() {
      const now = savedAt()
      if (now === seen) return
      seen = now
      lookOutside()
      if (put(wanted())) changed()
    },
    about(names: string[]): Record<string, SecretState> {
      return Object.fromEntries(Object.entries(secrets.about(names)).map(([name, one]) => [name, one.from === 'server' ? { ...one, in: Object.hasOwn(terminal, name) ? 'terminal' : '.env' } : one]))
    },
    onServer: secrets.onServer,
    set(name: string, value: string | undefined, by: string) {
      secrets.prepare(name, value, by)()
      if (put(wanted())) changed()
    },
    stop() { put({}) ; for (const name of fixed) delete env[name] },
  }
}
export type LocalSecrets = ReturnType<typeof openLocalSecrets>
