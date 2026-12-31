// The commits of the website's branch: only who changed what and when, without the files, so there can be many.
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'

export interface Commit { commit: string; message: string; author: string; committedAt: string }

/** How many commits of the branch it knows. */
export const KNOWN = 300

type Command = (name: string, args: string[], cwd?: string, lasts?: number) => Promise<string>

export function openHistory({ folder, command }: { folder: string; command: Command }) {
  const git = (...args: string[]) => command('git', args, folder, 60_000)
  /** What can change the website: its folder, and the packages for the whole repository. */
  const paths = (inside: string) => (inside ? [`:/${inside}`, ':/package.json', ':/package-lock.json'] : [])
  const has = (commit: string) => git('cat-file', '-e', `${commit}^{commit}`).then(() => true, () => false)
  async function log(inside: string, ...which: string[]): Promise<Commit[]> {
    const said = await git('log', '--format=%H%x00%s%x00%an%x00%cI%x1e', ...which, '--', ...paths(inside))
    return said.split('\x1e').map((one) => one.trim()).filter(Boolean).map((one) => { const [commit = '', message = '', author = '', committedAt = ''] = one.split('\0'); return { commit, message, author, committedAt } })
  }
  return {
    has,
    /** Gets the branch as it is now. */
    async update(address: string, branch: string) {
      if (!existsSync(join(folder, 'HEAD'))) { rmSync(folder, { recursive: true, force: true }); await command('git', ['init', '-q', '--bare', folder]) }
      for (const name of ['shallow.lock', 'index.lock']) rmSync(join(folder, name), { force: true })
      const get = (...more: string[]) => git('fetch', '-q', '--no-tags', '--depth', String(KNOWN), ...more, '--', address, `+refs/heads/${branch}:refs/heads/now`)
      // Not every server can leave the files out.
      await get('--filter=blob:none').catch(() => get())
    },
    /** The newest commits that can change the website, newest first. */
    list: (inside: string) => log(inside, 'now'),
    /** What one commit has and another hasn't, and the other way round. Nothing if either is too long ago to know. */
    async between(inside: string, from: string, to: string): Promise<{ adds: Commit[]; drops: Commit[] } | undefined> {
      if (!await has(from) || !await has(to)) return
      const [adds, drops] = await Promise.all([log(inside, `${from}..${to}`), log(inside, `${to}..${from}`)])
      return { adds, drops }
    },
    forget: () => rmSync(folder, { recursive: true, force: true }),
  }
}
