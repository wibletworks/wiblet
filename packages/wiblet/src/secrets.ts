// Settings that an owner gives the website from the admin, such as a key for sending email. They're kept beside the website, encrypted, and nothing here ever gives one back except to the website's own code.
// The key for them is worked out from the one the website was started with, which is only in the server's environment. So a copy of this folder, or of the database, holds nothing that anyone can read.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

interface Kept { at: string; by: string; /** Three parts in base64: what it was mixed with, its seal, and the words. */ sealed: [string, string, string] }
interface File { format: 1; salt: string; secrets: Record<string, Kept> }
/** What the admin may know about one. */
export interface SecretState {
  /** Where it was set. The server's own environment always wins. Without this, it isn't set. */
  from?: 'admin' | 'server'
  /** On someone's own computer, which of the two places that decide before the admin does. */
  in?: 'terminal' | '.env'
  at?: string
  by?: string
  /** It was sealed with another key, so it has to be set again. */
  lost?: true
}

/** In bytes. Longer than any key, and short enough for an environment. */
export const LONGEST = 64_000
/** What may be set from the admin. Some names change how Node, Postgres or Wiblet itself runs, so those are only for whoever runs the server. */
export const isSecretName = (name: string) => /^[A-Z][A-Z0-9_]{1,99}$/.test(name) && !/^(WIBLET|NODE|LD|DYLD|SSL|OPENSSL|UV|LC|GLIBC|MALLOC)_|^PG[A-Z0-9]+$|^(PATH|HOME|HOST|HOSTNAME|PORT|PWD|SHELL|USER|LOGNAME|LANG|LANGUAGE|TZ|TERM|TMPDIR|TEMP|TMP|CI|DEBUG|GCONV_PATH|RES_OPTIONS|LOCALDOMAIN|HOSTALIASES|(HTTPS?|ALL|NO)_PROXY)$/.test(name)

/** Takes what the admin sent for one, where nothing takes it away. If it can't be kept, it says why. */
export function takeSecret(name: string, given: unknown): { value: string | undefined } | { wrong: string } {
  if (!isSecretName(name)) return { wrong: `${name} can’t be set from the admin. A name has capital letters, numbers and underscores, and the ones that Wiblet, Node and Postgres use for themselves are only for the server’s own settings.` }
  if (given === null) return { value: undefined }
  const value = typeof given === 'string' ? given.trim() : ''
  if (!value || Buffer.byteLength(value) > LONGEST || value.includes('\0') || !value.isWellFormed()) return { wrong: `That can’t be kept as a secret. It has to be words, up to ${LONGEST / 1000} KB.` }
  return { value }
}

/** The ways that one shows up in a message, a page or a log. A long one can be split at its lines. */
const waysToWrite = (value: string) => [value, ...(/\n/.test(value) ? value.split('\n').map((line) => line.trim()).filter((line) => line.length >= 20) : [])].flatMap((one) => [
  one, JSON.stringify(one).slice(1, -1), one.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;'), ...(one.isWellFormed() ? [encodeURIComponent(one)] : []),
])
/** Words with every one of these values taken out, for messages and logs. A short one would take out words that have nothing to do with it. */
export function hide(words: string, secrets: Record<string, string | undefined>) {
  const all = Object.entries(secrets).flatMap(([name, value]) => (value && value.length >= 8 ? waysToWrite(value).map((one) => [name, one] as const) : []))
  // One may be a part of another.
  for (const [name, one] of all.sort((a, b) => b[1].length - a[1].length)) words = words.replaceAll(one, `[${name}]`)
  return words
}
/** Whether a page has one of these in it, and which. */
export const showsOne = (html: string, secrets: Record<string, string | undefined>) => Object.keys(secrets).find((name) => hide(html, { [name]: secrets[name] }) !== html)

/** The website's own code can write in the same folder, so nothing in the file is taken for granted. */
const isKept = (one: unknown): one is Kept => { const { at, by, sealed } = (one ?? {}) as Partial<Kept>; return typeof at === 'string' && typeof by === 'string' && Array.isArray(sealed) && sealed.length === 3 && sealed.every((part) => typeof part === 'string') }
const LARGEST_FILE = 20_000_000

/** Says which ones it can't open any more. */
export function sayLost({ about }: Pick<ReturnType<typeof openSecrets>, 'about'>) {
  const lost = Object.entries(about([])).filter(([, one]) => one.lost).map(([name]) => name)
  if (lost.length) console.error(`These secrets were kept with another WIBLET_SITE_KEY, so the website runs without them: ${lost.join(', ')}. Set them again in the admin.`)
}

export function openSecrets({ data, key, env }: { data: string; /** What the website was started with. */ key: string; /** The server's own settings. */ env: NodeJS.ProcessEnv }) {
  const place = join(data, 'secrets.json')
  const onServer = (name: string) => !!env[name]?.trim()
  let broken = false
  function read(): File {
    if (!existsSync(place)) return { format: 1, salt: randomBytes(16).toString('base64'), secrets: {} }
    try {
      const file = statSync(place).size < LARGEST_FILE ? JSON.parse(readFileSync(place, 'utf8')) as File : undefined
      if (file?.format === 1 && typeof file.salt === 'string' && file.salt && file.secrets) return { ...file, secrets: Object.fromEntries(Object.entries(file.secrets).filter(([, one]) => isKept(one))) }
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
    /** Writes a change down beside the file that counts, and gives what makes it count. So whatever can go wrong with the disk does so before the website changes. */
    prepare(name: string, value: string | undefined, by: string) {
      const file = read()
      if (!file.salt) throw new Error(`${place} can’t be read.`)
      const { [name]: _, ...others } = file.secrets
      const secrets = { ...others, ...(value !== undefined && { [name]: { at: new Date().toISOString(), by, sealed: seal(file, name, value) } }) }
      mkdirSync(data, { recursive: true })
      writeFileSync(`${place}.next`, JSON.stringify({ ...file, secrets }, null, 2), { mode: 0o600 })
      return () => renameSync(`${place}.next`, place)
    },
  }
}
