// Settings that an owner gives the website from the admin, such as a key for sending email. They're kept beside the website, encrypted, and nothing here ever gives one back except to the website's own code.
// The key for them is worked out from the one the website was started with, which is only in the server's environment. So a copy of this folder, or of the database, holds nothing that anyone can read.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

interface Kept { at: string; by: string; /** Three parts in base64: what it was mixed with, its seal, and the words. */ sealed: [string, string, string] }
interface File { format: 1; salt: string; secrets: Record<string, Kept> }
/** What the admin may know about one. */
export interface SecretState {
  /** Where it was set. The server's own environment always wins. Without this, it isn't set. */
  from?: 'admin' | 'server'
  at?: string
  by?: string
  /** It was sealed with another key, so it has to be set again. */
  lost?: true
}

/** Longer than any key, and short enough for an environment. */
export const LONGEST = 64_000
/** What may be set from the admin. Some names change how Node, Postgres or Wiblet itself runs, so those are only for whoever runs the server. */
export const isSecretName = (name: string) => /^[A-Z][A-Z0-9_]{1,99}$/.test(name) && !/^(WIBLET|NODE|NPM|LD|DYLD|SSL|OPENSSL|UV|LC|XDG|GIT|SSH)_|^PG[A-Z0-9]+$|^(PATH|HOME|HOST|HOSTNAME|PORT|PWD|SHELL|USER|LOGNAME|LANG|LANGUAGE|TZ|TERM|TMPDIR|TEMP|TMP|CI|DEBUG|(HTTPS?|ALL|NO)_PROXY)$/.test(name)

/** Words with every one of these values taken out, for messages and logs. A short one would take out words that have nothing to do with it. */
export function hide(words: string, secrets: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(secrets)) if (value && value.length >= 8) for (const one of new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)])) words = words.replaceAll(one, `[${name}]`)
  return words
}

export function openSecrets({ data, key, env }: { data: string; /** What the website was started with. */ key: string; /** The server's own settings. */ env: NodeJS.ProcessEnv }) {
  const place = join(data, 'secrets.json')
  const onServer = (name: string) => !!env[name]?.trim()
  let broken = false
  function read(): File {
    if (!existsSync(place)) return { format: 1, salt: randomBytes(16).toString('base64'), secrets: {} }
    try {
      const file = JSON.parse(readFileSync(place, 'utf8')) as File
      if (file.format === 1 && file.salt && file.secrets) return file
    } catch { /* It's said below. */ }
    // The website works without them, so this doesn't stop it.
    if (!broken) console.error(`The website’s secrets in ${place} can’t be read. They may be from a newer Wiblet. The file was left as it is.`)
    broken = true
    return { format: 1, salt: '', secrets: {} }
  }
  let made: { salt: string; key: Buffer } | undefined
  /** Slow on purpose, so it's worked out once. */
  const lock = (salt: string) => (made?.salt === salt ? made : (made = { salt, key: scryptSync(key, `wiblet secrets ${salt}`, 32) })).key
  function open({ salt }: File, name: string, { sealed: [iv, tag, words] }: Kept) {
    try {
      const cipher = createDecipheriv('aes-256-gcm', lock(salt), Buffer.from(iv, 'base64'), { authTagLength: 16 }).setAAD(Buffer.from(name)).setAuthTag(Buffer.from(tag, 'base64'))
      return Buffer.concat([cipher.update(Buffer.from(words, 'base64')), cipher.final()]).toString('utf8')
    } catch { return undefined }
  }
  function seal({ salt }: File, name: string, value: string): Kept['sealed'] {
    const iv = randomBytes(12)
    // The name is part of the seal, so one can't be passed off as another.
    const cipher = createCipheriv('aes-256-gcm', lock(salt), iv, { authTagLength: 16 }).setAAD(Buffer.from(name))
    const words = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
    return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), words.toString('base64')]
  }

  return {
    /** What the website's code gets, on top of the server's own. A change is in here before it's kept, to see how the website does with it. */
    values(change?: { name: string; value: string | undefined }): Record<string, string> {
      const file = read()
      const all = Object.entries(file.secrets).map(([name, one]) => [name, open(file, name, one)] as const)
      return Object.fromEntries([...all.filter(([name]) => name !== change?.name), ...(change ? [[change.name, change.value] as const] : [])].filter((one): one is [string, string] => one[1] !== undefined && !onServer(one[0]) && isSecretName(one[0])))
    },
    /** Where each of these stands, and any other that's kept. */
    about(names: string[]): Record<string, SecretState> {
      const file = read()
      return Object.fromEntries([...new Set([...names, ...Object.keys(file.secrets)])].filter(isSecretName).map((name) => {
        const one = Object.hasOwn(file.secrets, name) ? file.secrets[name] : undefined
        return [name, { ...(onServer(name) ? { from: 'server' as const } : one && { from: 'admin' as const }), ...(one && { at: one.at, by: one.by, ...(!onServer(name) && open(file, name, one) === undefined && { lost: true as const }) }) }]
      }))
    },
    onServer,
    keep(name: string, value: string | undefined, by: string) {
      const file = read()
      if (!file.salt) throw new Error('The website’s secrets can’t be read, so they weren’t changed.')
      const { [name]: _, ...others } = file.secrets
      const secrets = { ...others, ...(value !== undefined && { [name]: { at: new Date().toISOString(), by, sealed: seal(file, name, value) } }) }
      mkdirSync(data, { recursive: true })
      writeFileSync(`${place}.next`, JSON.stringify({ ...file, secrets }, null, 2), { mode: 0o600 })
      renameSync(`${place}.next`, place)
    },
  }
}
