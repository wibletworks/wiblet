// Reads a website's code as it is in its git repository, for agents and scripts that work on its content from somewhere else. It only looks. Everything comes from git and nothing from the server's own files, so there's no way from here to anything that wasn't committed.
import { execFile } from 'node:child_process'
import { posix } from 'node:path'
import { Problem } from './problem.ts'

/** Files that often have a password or a key in them. They shouldn't be in a repository, but it happens. */
const PRIVATE = /(^|\/)([^/]*\.env|\.env(\.(?!example$|sample$|template$)[^/]*|\/.*)?|\.dev\.vars[^/]*|\.(npmrc|yarnrc(\.yml)?|pypirc|netrc|pgpass|htpasswd|git-credentials)|\.(aws|docker|ssh|gnupg|kube)\/.*|secrets?\/.*|auth\.json|id_(rsa|dsa|ecdsa|ed25519)[^/]*|[^/]*\.(pem|key|p8|p12|pfx|ppk|jks|keystore|kdbx?|tfvars|tfstate)|[^/]*(credentials?|client[-_]secrets?|service[-_]?account|adminsdk)[^/]*\.(json|ya?ml|toml|txt)|secrets?\.(json|ya?ml|toml|txt))$/i
const LARGEST = 5_000_000
/** What fits in one answer. */
const FILES = 1000
const LINES = 1500
const LETTERS = 100_000

/** A path as git has it: no dots, and nothing at either end. */
const inside = (path: string) => posix.normalize(`/${path}`).replace(/^\/+|\/+$/g, '')

export interface SourceFile { path: string; bytes: number }

export function openSource({ code, env }: { /** Where the repository is. */ code: string; env: () => NodeJS.ProcessEnv }) {
  // Not as words yet, because a letter can be cut in half between two pieces.
  const git = (...args: string[]) => new Promise<Buffer | undefined>((done) => { execFile('git', ['--no-replace-objects', ...args], { cwd: code, env: { ...env(), GIT_CONFIG_NOSYSTEM: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' }, encoding: 'buffer', maxBuffer: 50_000_000, timeout: 20_000 }, (error, out) => done(error ? undefined : out)) })

  /** Every file of the website in one commit, by its path in the website's folder. Links and other repositories inside it aren't files. */
  async function files(commit: string, given: string) {
    const folder = inside(given)
    // Never a name that git would look up.
    const listed = /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(commit) && await git('ls-tree', '-r', '-l', '-z', '--full-tree', commit, ...(folder ? ['--', `${folder}/`] : []))
    if (!listed) throw new Problem('not_found', 'Wiblet doesn’t have that version of the code. Look at deploys, or use build_now to get the newest.')
    const all = listed.toString('utf8').split('\0').flatMap((line) => {
      const [, mode, id, bytes, path] = /^(\d+) blob ([0-9a-f]+) +(\d+)\t([^]+)$/.exec(line) ?? []
      return path && mode!.startsWith('100') && (!folder || path.startsWith(`${folder}/`)) ? [{ id: id!, bytes: Number(bytes), path: folder ? path.slice(folder.length + 1) : path, hidden: PRIVATE.test(path) }] : []
    })
    return { files: all.filter(({ hidden }) => !hidden), leftOut: all.filter(({ hidden }) => hidden).map(({ path }) => path) }
  }

  return {
    has: async (commit: string) => !!await git('cat-file', '-e', `${commit}^{tree}`),
    async list(commit: string, folder: string, given = '') {
      const { files: all, leftOut } = await files(commit, folder)
      const wanted = inside(given)
      const isIn = (path: string) => !wanted || path.startsWith(`${wanted}/`)
      const [found, hidden] = [all.filter(({ path }) => isIn(path)), leftOut.filter(isIn)]
      if (!found.length && !hidden.length) throw new Problem('not_found', `There’s no folder ${given} in the website’s code. Leave it out to list everything.`)
      return { files: found.slice(0, FILES).map(({ path, bytes }): SourceFile => ({ path, bytes })), ...(found.length > FILES && { more: `These are the first ${FILES} of ${found.length}. Name a folder to see the rest.` }), ...(hidden.length && { leftOut: hidden.slice(0, 50) }) }
    },
    /** The pictures among them. */
    pictures: async (commit: string, folder: string, isOne: (path: string) => boolean) => (await files(commit, folder)).files.flatMap(({ path, bytes }) => (isOne(path) ? [{ file: path, bytes }] : [])),
    /** A whole file, for one of those. */
    async whole(commit: string, folder: string, path: string) {
      const file = (await files(commit, folder)).files.find((one) => one.path === path)
      return file && file.bytes <= 20_000_000 ? git('cat-file', 'blob', file.id) : undefined
    },
    async read(commit: string, folder: string, path: string, from = 1) {
      const { files: all, leftOut } = await files(commit, folder)
      const wanted = inside(path)
      if (leftOut.includes(wanted)) throw new Problem('not_allowed', `${wanted} may have a password or a key in it, so nobody can read it here.`)
      const file = all.find((one) => one.path === wanted)
      if (!file) throw new Problem('not_found', `There’s no file ${path} in the website’s code. list_source lists the ones there are.`)
      if (file.bytes > LARGEST) throw new Problem('invalid', `${wanted} is too large to read here.`)
      const content = await git('cat-file', 'blob', file.id)
      if (!content) throw new Problem('not_found', `${wanted} can’t be read now. Try again.`)
      if (content.subarray(0, 8000).includes(0)) throw new Problem('invalid', `${wanted} isn’t text, so there’s nothing to read in it.`)
      const lines = content.toString('utf8').split('\n')
      if (from > lines.length) throw new Problem('invalid', `${wanted} has ${lines.length} lines.`)
      let to = from - 1
      for (let letters = 0; to < lines.length && to - from + 1 < LINES && (letters += lines[to]!.length + 1) <= LETTERS; to++);
      // One line can be longer than all that.
      if (to < from) return { path: wanted, content: lines[from - 1]!.slice(0, LETTERS), lines: { from, to: from, of: lines.length }, cut: true as const }
      return { path: wanted, content: lines.slice(from - 1, to).join('\n'), lines: { from, to, of: lines.length } }
    },
  }
}
