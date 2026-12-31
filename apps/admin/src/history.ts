// The commits of the website's branch: only who changed what and when, without the files, so there can be many.
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

export interface Commit { /** It only changed files outside the website's folder. Those may still matter to it. */ outside?: true; commit: string; message: string; author: string; committedAt: string }

/** How many commits of the branch it knows. */
export const KNOWN = 300

/** GitHub's own words for a merge say nothing, and the title of the pull request comes after them. */
export function sayMerge(message: string, more: string) {
  const [, number] = /^Merge pull request #(\d+) from /.exec(message) ?? []
  const title = more.trim().split('\n')[0]
  return oneLine(number && title ? `${title} (#${number})` : message)
}
const oneLine = (words: string) => words.replaceAll(/\p{Cc}+/gu, ' ').slice(0, 300)

type Command = (name: string, args: string[], cwd?: string, lasts?: number) => Promise<string>

/**
 * Has a folder ready for git. Wiblet may have been stopped in the middle of anything there, even of making it. Nothing else uses it, so a lock is only left over from then,
 * and git makes whatever is missing while it keeps what's there.
 */
export async function readyFolder(command: Command, folder: string, bare = false) {
  const its = bare ? folder : join(folder, '.git')
  mkdirSync(folder, { recursive: true })
  const locks = (inside: string) => (existsSync(inside) ? readdirSync(inside, { withFileTypes: true, recursive: inside !== its }) : []).filter((one) => one.isFile() && one.name.endsWith('.lock'))
  for (const one of [...locks(its), ...locks(join(its, 'refs'))]) rmSync(join(one.parentPath, one.name), { force: true })
  await command('git', ['init', '-q', ...(bare ? ['--bare'] : [])], folder)
}

export function openHistory({ folder, command }: { folder: string; command: Command }) {
  const git = (...args: string[]) => command('git', args, folder, 60_000)
  /** What changes the website for sure: its folder, and the packages for the whole repository. Its code may use files from elsewhere too. */
  const paths = (inside: string) => (inside ? [`:/${inside}`, ':/package.json', ':/package-lock.json'] : [])
  const has = (commit: string) => git('cat-file', '-e', `${commit}^{commit}`).then(() => true, () => false)
  async function log(...which: string[]): Promise<Commit[]> {
    // Only the states that the branch itself was in. What happened on another branch arrives with its merge.
    // Nothing in a commit can have the character between these, whoever wrote it.
    const parts = (await git('log', '-z', '--first-parent', '--format=%H%x00%s%x00%an%x00%cI%x00%b', ...which, '--')).split('\0')
    return Array.from({ length: Math.floor(parts.length / 5) }, (_, index) => parts.slice(index * 5, index * 5 + 5) as [string, string, string, string, string])
      .map(([commit, message, author, committedAt, more]) => ({ commit, message: sayMerge(message, more), author: oneLine(author), committedAt }))
      .filter(({ commit }) => /^[0-9a-f]{40,64}$/.test(commit))
  }
  let asked: { what: string; answer: Promise<{ adds: Commit[]; drops: Commit[] } | undefined> } | undefined
  return {
    /** Gets the branch as it is now. */
    async update(address: string, branch: string) {
      await readyFolder(command, folder, true)
      const get = (...more: string[]) => git('fetch', '-q', '--no-tags', '--depth', String(KNOWN), ...more, '--', address, `+refs/heads/${branch}:refs/heads/now`)
      // Not every server can leave the files out.
      await get('--filter=blob:none').catch(() => get())
      asked = undefined
    },
    /** The branch's commits, newest first. All of them are here, and the ones that only changed other folders say so. */
    async list(inside: string) {
      const all = await log('now')
      if (!inside) return all
      const touch = new Set((await git('log', '--first-parent', '--format=%H', 'now', '--', ...paths(inside))).split('\n'))
      return all.map((one) => (touch.has(one.commit) ? one : { ...one, outside: true as const }))
    },
    /** The files that a commit changed. Nothing if it's too long ago to know. */
    async files(commit: string): Promise<{ path: string; did: 'added' | 'changed' | 'removed' }[] | undefined> {
      if (!await has(commit)) return
      const [before] = (await git('log', '-1', '--format=%P', commit, '--')).trim().split(' ')
      // At the end of what's here, every file would look like a new one.
      if (!before && /^parent /m.test((await git('cat-file', 'commit', commit)).split('\n\n')[0]!)) return
      // Only names, because what was in the files isn't here.
      const said = (await git('diff-tree', '-r', '-z', '--no-renames', '--no-commit-id', '--name-status', '--root', ...(before ? [before] : []), commit, '--')).split('\0')
      return Array.from({ length: Math.floor(said.length / 2) }, (_, index) => ({ path: said[index * 2 + 1]!, did: ({ A: 'added', D: 'removed' } as const)[said[index * 2]!] ?? 'changed' }))
    },
    /** How far one commit is from another, and which files are different. Nothing if either is too long ago to know. */
    async apart(from: string, to: string): Promise<{ ahead: number; behind: number; files: string[] } | undefined> {
      if (!await has(from) || !await has(to)) return
      const many = async (range: string) => Number(await git('rev-list', '--count', '--first-parent', range, '--'))
      const [ahead, behind, said] = await Promise.all([many(`${from}..${to}`), many(`${to}..${from}`), git('diff-tree', '-r', '-z', '--no-renames', '--name-only', from, to, '--')])
      return { ahead, behind, files: said.split('\0').filter(Boolean) }
    },
    /** What one commit has and another hasn't, and the other way round. Nothing if either is too long ago to know. */
    between(from: string, to: string): Promise<{ adds: Commit[]; drops: Commit[] } | undefined> {
      // Every open screen asks every few seconds, and what lies between two commits doesn't change.
      const what = [from, to].join(' ')
      if (asked?.what !== what) {
        const answer = (async () => {
          if (!await has(from) || !await has(to)) return
          const [adds, drops] = await Promise.all([log(`${from}..${to}`), log(`${to}..${from}`)])
          return { adds, drops }
        })()
        asked = { what, answer }
        void answer.catch(() => { asked = undefined })
      }
      return asked.answer
    },
    forget: () => rmSync(folder, { recursive: true, force: true }),
  }
}
