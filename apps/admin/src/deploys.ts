// Takes a website's code from its git repository to its visitors. The first commit comes in by itself, and after that someone brings one in when they want to. It's built here, and then the admin and the draft website both have it. Putting that same build live is a step of its own.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, createReadStream } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import type { Content, Fault, SiteDescription } from 'wiblet'
import { startHost, testLink, type BuildAbout, type HostState } from 'wiblet/host'
import { startLocalDatabase } from 'wiblet/local-database'
import { openSecrets } from 'wiblet/secrets'
import type { openMedia } from 'wiblet/media'
import { mediaIn } from 'wiblet/content'
import { sendMedia, sendNeeded } from './media.ts'
import { openDrawing, standIns } from './drawing.ts'
import { openHistory, readyFolder, sayMerge, type Commit } from './history.ts'
import { openByItself, type ByItself, type Stays } from './by-itself.ts'
import { Problem } from './problem.ts'
import { isPicture } from './code-pictures.ts'
import { openSource } from './source.ts'
import type { Store } from './store.ts'
import { connectWebsite, type Website } from './website.ts'

export interface Repository { address: string; branch: string; /** Where the website is in it, if that isn't the top. */ folder: string }
/** A repository that an owner asked for, and that Wiblet isn't let into yet. */
export interface Asked extends Repository { /** When they asked. */ waiting: string; /** It has stopped trying. */ late?: true }
/** A page that the code fails on, with what's live. */
export interface PageProblem { /** The page or entry. */ id?: string; path: string; message: string }
export interface Build {
  id: string
  commit: string
  message: string
  author: string
  committedAt: string
  startedAt: string
  state: 'building' | 'failed' | 'ready'
  /** What it's busy with, while it's building. */
  doing?: 'code' | 'packages' | 'build' | 'draft'
  /** The end of what the build said, if it failed. */
  log?: string
  /** How many seconds it took. */
  took?: number
  /** What went wrong on the draft website. */
  problems?: PageProblem[]
  /** The website that it makes, as a few letters. Two builds with the same ones are the same for everybody. */
  same?: string
}
export interface Place { url: string; /** Which build it runs. */ now?: string; /** Why it can't be used. */ trouble?: string; /** What has gone wrong for visitors since it started. */ faults?: Fault[] }
/** A commit of the branch, and where it is. */
export interface CommitRow extends Commit {
  /** Its newest build, if there's been one that's still known. */
  build?: string
  state?: Build['state']
  doing?: Build['doing']
  log?: string
  problems?: PageProblem[]
  /** The one that the admin and the draft website have now. */
  inWiblet?: true
  live?: true
  /** It's in Wiblet, and only changed what no website is made of, such as a readme. So there's no code to put live. */
  sameAsLive?: true
  /** It was pushed after the one that's in Wiblet. */
  isNew?: true
  /** How many commits of the branch are newer. */
  behind?: number
  /** It isn't one of the branch's commits that Wiblet lists, because it's older, or isn't on the branch any more. */
  elsewhere?: true
}
/** A commit that someone brought into Wiblet, or asked to. Pushing changes nothing here by itself. */
export interface BroughtIn { commit: string; by: string; at: string; /** Whose commit it is, if Wiblet did it by itself. */ from?: string }
/** Each time that someone brought code into Wiblet, or put it live, newest first. */
export interface CodeMove extends BroughtIn { did: 'brought_in' | 'published'; message: string }
export const codeMoves = (store: Pick<Store, 'kept'>) => store.kept<CodeMove[]>('code_moves') ?? []
export interface Deploys { /** The branch's commits, newest first. */ commits: CommitRow[]; /** There are more than these. */ moreCommits?: true; /** How many commits are newer than the one in Wiblet. */ newCommits: number; /** Who brought in the one that's in Wiblet. */ broughtIn?: BroughtIn; /** What comes in and goes live with nobody asking. */ itself?: ByItself; /** Why the newest commit didn't do that. */ stays?: Stays; /** The commit that's on its way in. */ bringingIn?: string; /** Why the last one that someone asked for isn't in Wiblet. */ notBroughtIn?: string; /** Which commit that was. */ notBroughtInCommit?: string; repository?: Repository; /** The repository that was asked for, while Wiblet waits to be let in. It carries on by itself once its key is there. */ asked?: Asked; /** For a private repository: what lets Wiblet read it. */ key?: string; /** Why the repository can't be read. */ trouble?: string; test?: Place & { /** Lets a browser in, for five minutes. */ link: string }; live: Place; builds: Build[] }

/** Code that's in Wiblet and not live. */
export interface CodeWaiting extends Commit {
  build: string
  /** Nothing has been live yet. */
  first?: true
  /** The commits that visitors would get, newest first. It's empty if Wiblet can't tell. */
  commits: Commit[]
  /** The commits that visitors would lose, because the code in Wiblet is older than what's live. */
  goesBack?: Commit[]
  /** The pages that fail on the draft website. */
  problems?: PageProblem[]
  /** Why it didn't go live by itself. */
  stays?: string
}

const MINUTE = 60_000
/** How often the repository is asked for its newest commit. */
const LOOK = MINUTE
/** And how often one that's waiting for its key is, for how long. After that, an address that someone mistyped could have become somebody else's repository. */
const LOOK_SOON = 5000
const WAITS = 60 * MINUTE
const SLOWEST = 15 * MINUTE
/** Getting one commit, which is only slow for a very large repository. A connection that goes silent is noticed long before. */
const FETCHING = 5 * MINUTE
const KEPT = 5
const LOG = 6000

/** Where a repository may be. An address with a password in it would end up on screens and in logs. */
export function repositoryAddress(given: string, here: boolean) {
  const address = given.trim()
  if (here && address.startsWith('/') && existsSync(address)) return address
  if (/^[\w.-]+@[\w.-]+:[\w./~-]+$/.test(address)) return address
  const url = URL.parse(address)
  if (url && ['https:', 'ssh:'].includes(url.protocol) && !url.password && (url.protocol === 'ssh:' || !url.username) && url.pathname.length > 1 && !url.search && !url.hash) return address.replace(/\/+$/, '')
  throw new Problem('invalid', url?.password || (url?.protocol === 'https:' && url.username) ? 'Leave the password or token out of the address. Give the repository Wiblet’s key instead.' : 'That isn’t a repository’s address. Copy the one that you clone it with, such as https://github.com/you/website.')
}
/** The same repository over SSH, where Wiblet's key works. */
export const overSsh = (address: string) => { const url = URL.parse(address); return url?.protocol === 'https:' ? `git@${url.host}:${url.pathname.slice(1).replace(/\.git$/, '')}.git` : undefined }

const NO_ANSWER = 'The server that has it didn’t answer. If that goes on, check that the server Wiblet runs on can connect to it, at port 22 for SSH and 443 for HTTPS.'
/** The connection never came, or went away, so this says nothing about the address or the key. */
const unreached = (words: string) => words.endsWith(NO_ANSWER)
const NOT_THERE = /connect to (host|address) .*: (Connection (timed out|refused)|No route to host|Network is unreachable)|Connection timed out|Operation timed out|banner exchange|Timeout, server .* not responding|Connection (closed|reset) by|closed by remote host|Broken pipe|Operation too slow|Failed to connect to|Could not resolve host/i
const onGitHub = (args: string[]) => args.some((one) => /^(ssh:\/\/)?git@github\.com[:/]/i.test(one))
/** The line that matters of what git said, unless all it said is that Wiblet may not read this. */
function gitSaid(words: string) {
  if (unreached(words)) return ` ${NO_ANSWER}`
  const lines = words.split('\n').map((one) => one.trim()).filter(Boolean)
  if (lines.some((one) => /Permission denied|could not read Username|not found|does not exist|does not appear to be a git|Authentication failed/i.test(one))) return ''
  return ` Git said: ${lines.find((one) => /^(fatal|error|ssh):/i.test(one)) ?? lines.at(-1)}`
}

const whichCode = ({ address, folder }: Repository) => createHash('sha256').update(`${address}\n${folder}`).digest('hex').slice(0, 16)

export interface DeployOptions {
  store: Store
  media: ReturnType<typeof openMedia>
  /** The live website. */
  website: Website
  /** Where the repository, the builds and the draft website's content are kept. */
  data: string
  /** Where people open the draft website, and where it runs. */
  test?: { address: string; port: number; host?: string | undefined } | undefined
  /** The admin is only for this computer, so a repository can be a folder on it. */
  here: boolean
  changed: () => void
  /** What nobody has published yet, by page. */
  drafts: () => Record<string, { content: Content; slug?: string }> | undefined
  /** Has the admin look at the code that was just brought in, before the drafts for it go to the draft website. */
  follow: () => Promise<unknown>
  /** Puts a build live with nobody pressing anything, if that's safe. It says why it stays if it isn't, and "later" if it can't be told now. */
  goLive: (build: string, from: string) => Promise<{ live: true } | { stays: string } | 'later'>
}

export function openDeploys({ store, media, website, data, test, here, changed, drafts, follow, goLive }: DeployOptions) {
  const limit = (name: string, otherwise: number) => Number(process.env[name]) || otherwise
  const repository = () => store.kept<Repository>('repository')
  const asked = () => { const one = store.kept<Asked>('repository_asked'); return one && { ...one, ...(Date.now() - Date.parse(one.waiting) > WAITS && { late: true as const }) } }
  /** The newest comes first. */
  const builds = () => store.kept<Build[]>('builds') ?? []
  const setBuild = (id: string, more: Partial<Build>) => store.keep('builds', builds().map((one) => (one.id === id ? { ...one, ...more } : one)))
  // It was stopped in the middle of these, so they start again. One that the draft website runs already was done but for trying its pages, which happens once that website is up.
  if (builds().some((one) => one.state === 'building')) {
    const there = store.kept<string>('on_draft')
    store.keep('builds', builds().flatMap(({ doing, ...one }): Build[] => (one.state !== 'building' ? [{ ...one, ...(doing && { doing }) }] : one.id === there ? [{ ...one, state: 'ready' }] : [])))
  }
  const place = join(data, 'deploy')
  const code = join(place, 'code')
  const packed = (id: string) => join(place, `${id}.tgz`)
  const keyFile = join(place, 'key')
  mkdirSync(place, { recursive: true, mode: 0o700 })
  /** The draft website's own. It has nothing to do with the live one's, so whoever has that key has no way into this server. */
  const testKeyFile = join(place, 'test-key')
  if (!existsSync(testKeyFile)) writeFileSync(testKeyFile, randomBytes(32).toString('base64url'), { mode: 0o600 })
  const testKey = readFileSync(testKeyFile, 'utf8').trim()

  /** The draft website keeps these, and drafts are drawn with them too. */
  const testSecrets = openSecrets({ data: join(data, 'test'), key: testKey, env: standIns(process.env) })

  const itself = openByItself(store)
  /** Commits that it tried to bring in since the admin started. */
  const tried = new Set<string>()

  let host: Awaited<ReturnType<typeof startHost>> | undefined
  let local: Awaited<ReturnType<typeof startLocalDatabase>> | undefined
  let testing: Website | undefined
  let trouble: { repository?: string; test?: string } = {}
  /** Why the last commit that someone asked for isn't in Wiblet. */
  let bringTrouble: { commit: string; said: string } | undefined
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let working: Promise<void> | undefined
  const stopping = new AbortController()

  /** The website's code runs in here, so it gets none of Wiblet's own settings. */
  const clean = () => ({ PATH: process.env.PATH, LANG: process.env.LANG, HOME: join(place, 'home'), CI: '1', COPYFILE_DISABLE: '1', ...Object.fromEntries(Object.entries(process.env).filter(([name]) => /^((https?|no)_proxy|node_extra_ca_certs|ssl_cert_file|npm_config_registry)$/i.test(name))) })
  /** GitHub answers at port 443 too, for networks where SSH's own port doesn't get through. This is the one that worked last. */
  let gitHubAt443 = false
  async function command(name: string, args: string[], cwd = place, lasts = SLOWEST, heard: (words: string) => void = () => {}) {
    if (name !== 'git' || !onGitHub(args)) return run(name, args, cwd, lasts, heard)
    try { return await run(name, args, cwd, lasts, heard, gitHubAt443) } catch (error) {
      if (stopped || !(error instanceof Trouble && unreached(error.message))) throw error
      gitHubAt443 = !gitHubAt443
      return run(name, args, cwd, lasts, heard, gitHubAt443)
    }
  }
  async function run(name: string, args: string[], cwd: string, lasts: number, heard: (words: string) => void, at443 = false) {
    const child = spawn(name, args, {
      cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
      env: { ...clean(), GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_HTTP_LOW_SPEED_LIMIT: '1', GIT_HTTP_LOW_SPEED_TIME: '60', GIT_SSH_COMMAND: `ssh -i '${keyFile}' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile='${join(place, 'known_hosts')}' -o ConnectTimeout=10 -o ServerAliveInterval=5 -o ServerAliveCountMax=3${at443 ? ' -o HostName=ssh.github.com -o Port=443 -o HostKeyAlias=github.com' : ''}`, npm_config_cache: join(place, 'npm'), npm_config_update_notifier: 'false' },
    })
    // Whatever it started goes with it.
    const end = () => { try { process.kill(-child.pid!, 'SIGKILL') } catch { /* It's gone. */ } }
    let tooLate = false
    const late = setTimeout(() => { tooLate = true; end() }, lasts)
    stopping.signal.addEventListener('abort', end, { once: true })
    let out = ''
    let all = ''
    child.stdout.on('data', (words) => { out += words; all = (all + words).slice(-LOG); heard(String(words)) })
    child.stderr.on('data', (words) => { all = (all + words).slice(-LOG); heard(String(words)) })
    const status = await new Promise<number | null>((done, failed) => { child.once('close', done); child.once('error', () => failed(new Problem('invalid', `Wiblet needs ${name} to deploy from git, and this server doesn’t have it.`))) }).finally(() => { clearTimeout(late); stopping.signal.removeEventListener('abort', end) })
    if (status !== 0) {
      const network = name === 'git' && ['ls-remote', 'fetch'].includes(args[0]!)
      if (network && (NOT_THERE.test(all) || tooLate)) throw new Trouble(`${all.trim()}\n${NO_ANSWER}`.trim())
      throw new Trouble(all.trim() || (tooLate ? `${name} didn’t finish in ${Math.round(lasts / MINUTE)} min.` : `${name} stopped without saying why.`))
    }
    return out
  }
  class Trouble extends Error {}
  const history = openHistory({ folder: join(place, 'history'), command })
  /** The newest commit whose history is here. */
  let knows: string | undefined
  let commits: Commit[] = []

  async function makeKey() {
    mkdirSync(join(place, 'home'), { recursive: true })
    if (!existsSync(keyFile)) await command('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'wiblet', '-f', keyFile]).catch(() => undefined)
    return existsSync(`${keyFile}.pub`) ? readFileSync(`${keyFile}.pub`, 'utf8').trim() : undefined
  }

  /** The newest commit of a branch, or of the one that the repository starts on. */
  async function newest(address: string, branch?: string) {
    const said = await command('git', ['ls-remote', '--symref', '--', address, branch ? `refs/heads/${branch}` : 'HEAD'], place, MINUTE)
    const found = branch ?? /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(said)?.[1]
    const commit = /^([0-9a-f]{40,64})\t/m.exec(said)?.[1]
    return found && commit ? { branch: found, commit } : undefined
  }

  async function connect(given: { address: string; branch?: string | undefined; folder?: string | undefined }, by?: string) {
    if (!test) throw new Problem('invalid', 'The draft website needs an address of its own first. Set WIBLET_TEST_ADDRESS to one, such as https://draft.example.com, and start Wiblet again.')
    const address = repositoryAddress(given.address, here)
    const branch = given.branch?.trim() || undefined
    if (branch && !/^[\w][\w./-]*$/.test(branch)) throw new Problem('invalid', 'That isn’t a branch’s name.')
    const folder = (given.folder ?? '').trim().replace(/^[./]+|\/+$/g, '')
    if (folder && !/^[\w.-]+(\/[\w.-]+)*$/.test(folder) || folder.split('/').some((part) => part === '.' || part === '..')) throw new Problem('invalid', 'Give the folder from the top of the repository, such as sites/main.')
    delete trouble.repository
    const key = await makeKey()
    try { await take({ address, branch: branch ?? '', folder }, by) } catch (error) {
      if (!(error instanceof Trouble)) throw error
      const why = gitSaid(error.message)
      // It may only need its key there. A website that's connected already stays as it is until the new one can be read.
      if (unreached(error.message)) throw new Problem('invalid', `Wiblet can’t reach that repository.${why}`)
      if (why || !key || repository()) throw new Problem('invalid', `Wiblet can’t read that repository. Check the address. If it’s private, add Wiblet’s key to it, then try again.${why}`)
      store.keep('repository_asked', { address, branch: branch ?? '', folder, waiting: new Date().toISOString() } satisfies Asked)
      again()
    }
  }
  /** Connects a repository if Wiblet can read it, and starts on its newest commit. */
  async function take({ address, branch, folder }: Repository, by = 'Wiblet') {
    let said = ''
    for (const one of [address, overSsh(address)]) {
      if (!one) continue
      try {
        const found = await newest(one, branch || undefined)
        if (!found) throw new Problem('invalid', branch ? `The repository has no branch called “${branch}”.` : 'The repository has no commits yet.')
        const before = repository()
        store.keep('repository', { address: one, branch: found.branch, folder } satisfies Repository)
        store.keep('repository_asked', undefined)
        // What another repository built has nothing to do with this one.
        if (before && (before.address !== one || before.folder !== folder)) await forget()
        else if (before && before.branch !== found.branch) { store.keep('wanted', { commit: 'newest', by, at: new Date().toISOString() } satisfies BroughtIn); commits = []; knows = undefined }
        trouble = {}
        changed()
        void look()
        return
      } catch (error) {
        if (!(error instanceof Trouble)) throw error
        said ||= error.message
      }
    }
    throw new Trouble(said)
  }
  /** Tries the one that waits for its key. */
  async function tryAsked() {
    const one = asked()
    if (!one || one.late || repository()) return
    await take(one).catch((error: unknown) => {
      if (error instanceof Trouble) return
      if (!(error instanceof Problem)) throw error
      // It can be read now, so what's wrong is something for the owner to change.
      store.keep('repository_asked', undefined)
      trouble.repository = error.message
      changed()
    })
  }
  async function forget() {
    store.keep('builds', undefined)
    store.keep('on_draft', undefined)
    rmSync(code, { recursive: true, force: true })
    history.forget()
    knows = undefined
    commits = []
    for (const name of ['wanted', 'brought_in', 'code_moves']) store.keep(name, undefined)
    itself.forget()
    tried.clear()
    getting.clear()
    await clear()
  }
  /** Drops the builds that can't be put live any more. What the live website has stays, because drafts are drawn with it here. */
  async function clear() {
    const live = await website.builds().catch(() => undefined)
    if (!live) return
    const kept = new Set([...builds().filter((one) => one.state === 'ready'), ...live.builds].map(({ id }) => `${id}.tgz`))
    for (const name of existsSync(place) ? readdirSync(place) : []) if (/\.(tgz|json)$/.test(name) && !kept.has(name.replace(/json$/, 'tgz'))) rmSync(join(place, name))
  }

  async function build(from: Repository, commit: string) {
    const id = `${new Date().toISOString().replaceAll(/\D/g, '').slice(0, 14)}-${commit.slice(0, 7)}`
    const one: Build = { id, commit, message: '', author: '', committedAt: new Date().toISOString(), startedAt: new Date().toISOString(), state: 'building', doing: 'code' }
    store.keep('builds', [one, ...builds()])
    changed()
    let log = ''
    const heard = (words: string) => { log = (log + words).slice(-LOG) }
    const step = (name: string, args: string[], cwd: string, lasts = SLOWEST) => { heard(`\n$ ${name} ${args.join(' ')}\n`); return command(name, args, cwd, lasts, heard) }
    const finish = (state: Build['state'], problems?: PageProblem[]) => { setBuild(id, { state, doing: undefined, took: Math.round((Date.now() - Date.parse(one.startedAt)) / 1000), ...(state === 'failed' && { log: log.replaceAll(/\u001b\[[\d;]*m/g, '').trim() }), ...(problems?.length && { problems }) }); changed() }
    try {
      await readyFolder(command, code)
      // Some servers don't give a commit by its name. One that doesn't answer won't give the branch either.
      await step('git', ['fetch', '-q', '--depth', '1', '--', from.address, commit], code, FETCHING).catch((error: Error) => { if (unreached(error.message)) throw error; return step('git', ['fetch', '-q', '--depth', '50', '--', from.address, `refs/heads/${from.branch}`], code, FETCHING) })
      await command('git', ['checkout', '-q', '-f', commit], code)
      await command('git', ['clean', '-ffdxq'], code)
      const [said = '', author = '', at = '', more = ''] = (await command('git', ['log', '-1', '--format=%s%x00%an%x00%cI%x00%b'], code)).trim().split('\0')
      const message = sayMerge(said, more)
      setBuild(id, { message, author, committedAt: at })
      changed()
      const folder = resolve(code, from.folder)
      if (folder !== code && !folder.startsWith(code + sep)) throw new Trouble('The website’s folder is outside its repository.')
      if (!existsSync(join(folder, 'src/site.tsx'))) throw new Trouble(`There’s no website in ${from.folder || 'the repository'}, because it has no src/site.tsx.`)
      // Packages may be for the whole repository, or only for the website's folder.
      const top = [folder, code].find((one) => existsSync(join(one, 'package-lock.json')))
      if (!top) throw new Trouble('There’s no package-lock.json. Run npm install in the website’s folder, and commit that file.')
      const doing = (what: Build['doing']) => { setBuild(id, { doing: what }); changed() }
      doing('packages')
      await step('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], top)
      doing('build')
      await step('npm', ['run', 'build'], folder)
      const out = join(folder, 'dist')
      if (!existsSync(join(out, 'server.js'))) throw new Trouble('The build finished, but it made no dist/server.js. Its build command has to run wiblet build.')
      const about = JSON.parse(readFileSync(join(out, 'package.json'), 'utf8')) as { wiblet?: object }
      setBuild(id, { same: everythingIn(out, about) })
      writeFileSync(join(out, 'package.json'), JSON.stringify({ ...about, wiblet: { ...about.wiblet, commit, message, author, from: whichCode(from) } satisfies BuildAbout }, null, 2))
      await command('tar', ['-czf', packed(id), '-C', out, '.'])
      doing('draft')
      const problems = await toDraft(id)
      await fillBuild()
      finish('ready', (await testing?.check()) ?? problems)
    } catch (error) {
      if (stopped) return
      if (!(error instanceof Trouble || error instanceof Problem)) throw error
      if (!log.includes(error.message)) heard(`\n${error.message}\n`)
      finish('failed')
    }
    // Only the newest few can still be put live from here. The live website keeps its own last ones.
    const old = new Set(['ready', 'failed'].flatMap((state) => builds().filter((one) => one.state === state).slice(KEPT)).filter(({ id }) => id !== store.kept('on_draft')))
    store.keep('builds', builds().filter((one) => !old.has(one)))
    await clear()
  }

  /** A few letters for all that a build has, apart from when it was built. */
  function everythingIn(out: string, { wiblet: _, ...rest }: { wiblet?: object }) {
    const all = createHash('sha256').update(JSON.stringify(rest))
    for (const name of (readdirSync(out, { recursive: true }) as string[]).sort()) if (name !== 'package.json' && statSync(join(out, name)).isFile()) all.update(`\n${name}\n`).update(readFileSync(join(out, name)))
    return all.digest('hex').slice(0, 24)
  }

  /** A website that waits only a moment for its database gives up while that's still being made, so it's asked again once it's there. */
  async function sendToDraft(id: string) {
    const wasUp = local?.isUp()
    try { return await send(testing, id) } catch (error) {
      const start = local?.starting()
      if (!start || wasUp || stopped) throw error
      await start.catch(() => undefined)
      return send(testing, id)
    }
  }

  /** Has the draft website run a build. The one before it stays if the admin can't work with this one. */
  async function toDraft(id: string) {
    const before = onDraft()
    const { problems } = await sendToDraft(id)
    try { writeFileSync(sitePlace(id), JSON.stringify((await testing!.describe()).site)) } catch (error) {
      if (!(error instanceof Problem) || error.code !== 'website_refused') throw error
      if (before && before !== id) await send(testing, before).catch(() => undefined)
      throw new Problem('invalid', 'This commit has another version of Wiblet than this admin works with, so it can’t be brought in. What’s in Wiblet now stays.')
    }
    store.keep('on_draft', id)
    await follow().catch((error: unknown) => { if (!(error instanceof Problem)) throw error })
    return problems
  }
  /** What a build's code has, to tell what would change before anyone switches to it. */
  const sitePlace = (id: string) => join(place, `${id}.json`)
  /** Gives a website a build, unless it has it, and has it take over. */
  async function send(to: Website | undefined, id: string) {
    if (!to) throw new Problem('website_off', trouble.test ?? 'The draft website isn’t running.')
    const { builds } = await to.builds()
    if (builds.some((one) => one.id === id)) return to.useBuild(id)
    if (!existsSync(packed(id))) throw new Problem('not_found', 'That build isn’t here any more. Build it again.')
    return to.sendBuild(id, Readable.toWeb(createReadStream(packed(id))) as ReadableStream, statSync(packed(id)).size)
  }

  /** One at a time, so what's published is always there before the draft of it goes. */
  let filling: Promise<unknown> = Promise.resolve()
  let filled = ''
  /** What the draft website has of the drafts. Without it, it gets them all. */
  let drafted: Map<string, string> | undefined
  /** A build from before Wiblet could show drafts there, so it isn't asked again. */
  let without: string | undefined
  let fillSoon: ReturnType<typeof setTimeout> | undefined
  const fillLater = (time: number) => { if (!stopped) fillSoon ??= setTimeout(() => { fillSoon = undefined; void fillTest().catch(() => undefined) }, time).unref() }
  /** The draft website shows what's published and every draft, with the newest code. */
  function fillTest(again = false) {
    const next = filling.then(async () => {
      if (!testing || stopped) return
      const { now } = await testing.builds()
      if (!now) return
      await fillPublished(testing, again)
      if (now !== without && filled === JSON.stringify(store.liveVersions())) await fillDrafts(testing, now).catch(() => { drafted = undefined; fillLater(3000) })
    })
    filling = next.catch(() => undefined)
    return next
  }
  async function fillPublished(to: Website, again: boolean) {
    const versions = JSON.stringify(store.liveVersions())
    if (versions === filled && !again) return
    // Before anything is live there's nothing to ask for, and the drafts still show.
    const ids = Object.keys(store.liveVersions())
    const published = ids.length ? await website.everything(ids).catch(() => undefined) : {}
    if (!published) return
    for (const id of new Set(mediaIn(published))) await sendMedia(to, media, id)
    await to.fill(published, await website.addresses().catch(() => ({ redirects: [], missing: [] })))
    await sendNeeded(to, media, (await to.describe()).needs)
    filled = versions
    // Someone may have mended a page that this code failed on, or published one that it fails on.
    const id = onDraft()
    const problems = await to.check().catch(() => undefined)
    if (id && problems && builds().some((one) => one.id === id && one.state === 'ready')) { setBuild(id, { problems: problems.length ? problems : undefined }); changed() }
  }
  async function fillDrafts(to: Website, build: string) {
    const all = drafts()
    if (!all) return
    const now = new Map(Object.entries(all).map(([id, one]) => [id, JSON.stringify(one)]))
    const changes = Object.fromEntries([...new Set([...now.keys(), ...drafted?.keys() ?? []])].filter((id) => now.get(id) !== drafted?.get(id)).map((id) => [id, all[id] ?? null]))
    if (drafted && !Object.keys(changes).length) return
    for (const id of new Set(mediaIn(Object.values(changes)))) await sendMedia(to, media, id)
    if (await to.fillDrafts(changes, !drafted)) drafted = now
    else without = build
  }
  /** A new build may still be waiting for a page that never finishes in the one before it, or have to start again after one. */
  async function fillBuild() {
    for (const until = Date.now() + MINUTE; ;) try { return await fillTest(true) } catch (error) {
      if (!(error instanceof Problem) || error.code !== 'website_off' || Date.now() > until || stopped) throw error
      await wait(2000, undefined, { ref: false })
    }
  }
  /** What people came in with. It changes when someone's removed, because they may have come in too. */
  const passes = () => testKey + (store.kept<string>('passes') ?? '')

  async function openTest() {
    if (host || !test || !repository()) return
    try {
      const { WIBLET_TEST_ADDRESS: _, ...env } = clean() as NodeJS.ProcessEnv
      // It keeps what its plugins need here, and never sees the live website's.
      const own = process.env.WIBLET_TEST_DATABASE_URL || (local ??= await startLocalDatabase(join(data, 'test-database'))).url
      host = await startHost({ key: testKey, data: join(data, 'test'), port: test.port, host: test.host, test: test.address, passes, env: { ...env, ...standIns(process.env), WIBLET_DATABASE_URL: own, ...(own === local?.url && { WIBLET_DATABASE_THROWAWAY: '1' }) } })
      testing = connectWebsite(host.url.replace('localhost', '127.0.0.1'), testKey, test.address, true)
      delete trouble.test
      drafted = undefined
      // After the admin was put back from a backup, which leaves out what this website runs.
      const last = onDraft()
      if (last && existsSync(packed(last)) && !(await testing.builds()).now) await sendToDraft(last).then(() => fillTest(true), () => undefined)
    } catch (error) {
      trouble.test = (error as { code?: string }).code === 'EADDRINUSE' ? `The draft website can’t start, because something else is using port ${test.port}.` : `The draft website can’t start. ${(error as Error).message}`
    }
  }

  /** Has the draft website run a commit, with the build that it has or a new one. The admin goes along with it. */
  async function putThere(from: Repository, commit: string) {
    const had = builds().find((one) => one.commit === commit)
    if (had?.id === onDraft() && had) return
    if (had?.state !== 'ready' || !existsSync(packed(had.id))) return build(from, commit)
    const problems = await toDraft(had.id)
    await fillBuild()
    const now = (await testing?.check()) ?? problems
    setBuild(had.id, { problems: now.length ? now : undefined })
    changed()
  }
  const moved = (did: CodeMove['did'], one: BroughtIn) => store.keep('code_moves', [{ did, ...one, message: builds().find(({ commit }) => commit === one.commit)?.message ?? '' }, ...codeMoves(store)].slice(0, 200))
  const cameIn = (one: BroughtIn) => { store.keep('brought_in', one); moved('brought_in', one) }
  /** Brings in the commit that someone asked for. The admin may have been stopped in between. */
  async function bringWanted(from: Repository, newest?: string) {
    const wanted = store.kept<BroughtIn>('wanted')
    const commit = wanted?.commit === 'newest' ? newest : wanted?.commit
    if (!wanted || !commit) return
    const there = () => builds().find((one) => one.id === onDraft())?.commit === commit
    if (!there()) await putThere(from, commit).catch((error: unknown) => { if (!(error instanceof Problem)) throw error; bringTrouble = { commit, said: error.message } })
    if (stopped) return
    // If that didn't work, the one that was there stays.
    if (there()) cameIn({ ...wanted, commit })
    store.keep('wanted', undefined)
    changed()
  }
  /** The build that the draft website runs, whether or not it's running now. */
  const onDraft = () => (repository() ? store.kept<string>('on_draft') ?? builds().find((one) => one.state === 'ready')?.id : undefined)
  /** They're listed newest first, so it's the ones above the one that's here. */
  function newCommits() {
    const now = builds().find((one) => one.id === onDraft())
    if (!now) return 0
    const at = commits.findIndex(({ commit }) => commit === now.commit)
    // One that isn't listed changes nothing here itself, or isn't on the branch any more.
    return at >= 0 ? at : commits.filter(({ committedAt }) => Date.parse(committedAt) > Date.parse(now.committedAt)).length
  }
  /** Looks for new commits, builds the first one, and keeps the draft website's content up to date. One at a time. */
  function look(rebuild?: { by: string }): Promise<void> {
    const next = (working ?? Promise.resolve()).then(async () => {
      if (stopped) return
      await tryAsked()
      await openTest()
      const from = repository()
      if (!from) return
      await bringWanted(from)
      if (stopped) return
      try {
        const found = await newest(from.address, from.branch)
        if (stopped) return
        if (!found) trouble.repository = `The repository has no branch called “${from.branch}” any more.`
        else {
          delete trouble.repository
          // Without it, only what the commits say is missing.
          if (knows !== found.commit) await history.update(from.address, from.branch).then(async () => { commits = await history.list(from.folder); knows = found.commit; changed() }, (error) => { if (!(error instanceof Trouble)) throw error })
          if (stopped) return
          const now = onDraft()
          // A backup of the admin leaves out the builds, so there may be none to run any more.
          const lost = !!now && !existsSync(packed(now)) && !!testing && !(await testing.builds()).now
          const newest = commits[0]?.commit ?? found.commit
          if (rebuild) { await build(from, found.commit); if (onDraft() !== now) cameIn({ ...rebuild, at: new Date().toISOString(), commit: found.commit }) }
          else if (lost) await build(from, builds().find((one) => one.id === now)?.commit ?? newest)
          // Only the first one comes in by itself. After that, Wiblet stays as it is until someone asks for another.
          else if (!now && !store.kept('wanted') && builds()[0]?.commit !== newest) await putThere(from, newest)
          else await bringWanted(from, newest)
          if (!stopped) await byItself(from)
        }
      } catch (error) {
        if (!(error instanceof Trouble)) throw error
        trouble.repository = `Wiblet can’t ${unreached(error.message) ? 'reach' : 'read'} the repository now, so it can’t see new commits. It tries again every minute.${gitSaid(error.message)}`
      }
      await fillTest().catch(() => undefined)
    }).catch((error) => { if (!stopped) console.error(error) })
    working = next
    void next.finally(() => { if (working === next) working = undefined })
    return next
  }
  /** The newest commit comes in, and what came in goes live, if an owner has turned that on. */
  async function byItself(from: Repository) {
    const { bringIn, publish, paused } = itself.now()
    const [one] = commits
    const here = () => builds().find(({ id }) => id === onDraft())
    if (!bringIn || paused || !one || !here() || store.kept('wanted')) return
    if (here()!.commit !== one.commit && !tried.has(one.commit)) {
      tried.add(one.commit)
      itself.over()
      itself.goes(undefined)
      // One that didn't build isn't built again and again. Someone can still try it.
      if (!builds().some(({ commit, state }) => commit === one.commit && state === 'failed')) {
        store.keep('wanted', { commit: one.commit, by: 'Wiblet', from: one.author, at: new Date().toISOString() } satisfies BroughtIn)
        await bringWanted(from)
        if (stopped) return
      }
      if (here()?.commit === one.commit) { if (publish) itself.goes(here()!.id) } else itself.stay(one.commit, bringTrouble?.commit === one.commit ? bringTrouble.said : 'It didn’t build.')
      changed()
    }
    const build = itself.going()
    if (!build) return
    if (build !== onDraft() || (await website.builds().catch(() => undefined))?.now === build) return itself.goes(undefined)
    // Building takes a while, and there may be a newer one by now. Then only that one goes.
    if ((await newest(from.address, from.branch))?.commit !== knows) return void look()
    // Someone may have turned it off, or gone back to an older one, while it was being built.
    if (itself.going() !== build || !itself.now().publish || itself.now().paused || store.kept('wanted')) return
    const went = await goLive(build, one.author)
    if (went === 'later') return
    if (itself.going() === build) itself.goes(undefined)
    if ('stays' in went) itself.stay(here()?.commit ?? one.commit, went.stays)
    changed()
  }
  const source = openSource({ code, env: clean })
  let pictured: { commit: string; all: { file: string; bytes: number }[] } | undefined
  /** Commits that aren't here, such as one that's live from long ago, are got once. The repository takes one thing at a time, so that waits its turn. */
  const getting = new Map<string, Promise<boolean>>()
  function get(address: string, commit: string) {
    const next = getting.get(commit) ?? (working ?? Promise.resolve()).then(() => command('git', ['fetch', '-q', '--depth', '1', '--', address, commit], code, MINUTE)).then(() => true, () => false)
    if (!getting.has(commit)) { getting.set(commit, next); const turn = next.then(() => {}); working = turn; void turn.finally(() => { if (working === turn) working = undefined }) }
    return Promise.race([next, wait(15_000, undefined, { ref: false })])
  }
  /** Which commit a website runs, with its code at hand. */
  async function codeOf(on: 'draft' | 'live') {
    const from = repository()
    if (!from) throw new Problem('invalid', 'The website’s repository isn’t connected, so Wiblet doesn’t have its code. An owner can connect it in the admin’s settings.')
    const known = builds()
    const [draft, live] = await Promise.all([about(testing), about(website)].map(async (asked) => {
      const { now, builds: its, trouble: why } = await asked
      const one = known.find(({ id }) => id === now) ?? its.find(({ id, from: whose }) => id === now && whose === whichCode(from))
      return { now, why, ...(one?.commit && { commit: one.commit, message: one.message ?? '' }) }
    }))
    const { now, why, commit, message } = (on === 'live' ? live : draft)!
    if (!commit) throw new Problem('not_found', now ? `The ${on} website runs a build that isn’t from the repository that’s connected now, so Wiblet can’t tell which code it has.` : (on === 'draft' && trouble.test) || why || (on === 'live' ? 'No code from the repository is live yet. Leave website out to read the draft one’s.' : 'The draft website doesn’t run any code yet. Look at deploys to see how the first build is going.'))
    if (!await source.has(commit) && await get(from.address, commit) === undefined) throw new Problem('not_found', 'Wiblet is still getting that version of the code. Try again in a minute.')
    return { commit, folder: from.folder, about: { website: on, commit, message, ...(draft!.commit && live!.commit && { sameOnBoth: draft!.commit === live!.commit }) } }
  }
  const drawing = openDrawing({
    website, live: () => store.liveVersions(), packed, data: join(data, 'drafts'), key: randomBytes(32).toString('base64url'), env: { ...clean(), ...standIns(process.env) } as NodeJS.ProcessEnv, secrets: () => testSecrets.values(),
    limits: { page: limit('WIBLET_PREVIEW_TIMEOUT', 8000), everything: limit('WIBLET_TRY_TIMEOUT', MINUTE), memory: limit('WIBLET_PREVIEW_MEMORY', 512), quiet: limit('WIBLET_PREVIEW_IDLE', MINUTE) },
  })
  const again = () => { clearTimeout(timer); const one = asked(); timer = setTimeout(() => void look().finally(() => { if (!stopped) again() }), one && !one.late ? LOOK_SOON : LOOK); timer.unref() }
  void look()
  again()

  /** Whether two builds make the same website, because what changed between them is something like a readme. */
  const isSame = (one: string | undefined, other: string | undefined) => { const [its, theirs] = [one, other].map((id) => builds().find((build) => build.id === id)?.same); return !!its && its === theirs }
  const about = async (one: Website | undefined): Promise<HostState & { trouble?: string }> => { try { return await one!.builds() } catch (error) { return { builds: [], trouble: error instanceof Problem ? error.message : 'It isn’t running.' } } }
  return {
    connect,
    /** The code in Wiblet that isn't live yet, and what's in it. */
    async waiting(): Promise<CodeWaiting | undefined> {
      const id = onDraft()
      const from = repository()
      const build = builds().find((one) => one.id === id)
      if (!from || !build) return
      const live = await website.builds().catch(() => undefined)
      const now = live?.builds.find((one) => one.id === live.now)
      if (!live || live.now === id || now?.commit === build.commit) return
      if (isSame(build.id, live.now)) return
      const stays = itself.stays()
      const between = now?.commit && now.from === whichCode(from) ? await history.between(now.commit, build.commit).catch(() => undefined) : undefined
      const { commit, message, author, committedAt } = build
      return { build: build.id, commit, message, author, committedAt, ...(!live.now && { first: true as const }), commits: between?.adds ?? [], ...(between?.drops.length && { goesBack: between.drops }), ...(build.problems && { problems: build.problems }), ...(stays?.commit === commit && { stays: stays.why }) }
    },
    /** What comes in and goes live with nobody asking, and what an owner chose. */
    itself: { ...itself, choose(next: Pick<ByItself, 'bringIn' | 'publish'>, by: string) { if (!repository()) throw new Problem('invalid', 'Connect the website’s repository first.'); itself.choose(next, by); tried.clear(); changed(); void look() } },
    /** A build that's on its way to draft. */
    building: () => { const [one] = builds(); return one?.state === 'building' ? { commit: one.commit, message: one.message } : undefined },
    /** The build that visitors have. */
    onLive: async () => (await website.builds()).now,
    /** The build that drafts are drawn with. */
    onDraft,
    /** What the code in Wiblet has. It's "away" while that can't be asked, and nothing if there's no code in Wiblet. */
    async site() {
      if (!onDraft()) return
      try { const { site, codeVersion } = await testing!.describe(); return { site, codeVersion, from: testing! } } catch { return 'away' as const }
    },
    /** The website's files, as they are in the commit that one of its websites runs. */
    async listSource(on: 'draft' | 'live', inside?: string) { const { commit, folder, about } = await codeOf(on); return { ...about, ...await source.list(commit, folder, inside) } },
    async readSource(on: 'draft' | 'live', path: string, from?: number) { const { commit, folder, about } = await codeOf(on); return { ...about, ...await source.read(commit, folder, path, from) } },
    /** The pictures in the code that's in Wiblet. They're the same for as long as the commit is. */
    async pictures() { const { commit, folder } = await codeOf('draft'); if (pictured?.commit !== commit) pictured = { commit, all: await source.pictures(commit, folder, isPicture) }; return [...pictured.all] },
    async picture(file: string) { const { commit, folder } = await codeOf('draft'); return source.whole(commit, folder, file) },
    /** Draws drafts, and tries out what's about to go live, so the live website doesn't have to. */
    drawing,
    /** The draft website, while it's running. */
    test: () => testing,
    /** Sets a secret there, or takes it away, and notes which pages fail with it. */
    async setTestSecret(name: string, value: string | null, by: string) {
      if (!testing) throw new Problem('website_off', trouble.test ?? 'The draft website isn’t running. Connect the website’s repository in the admin’s settings first.')
      const problems = await testing.setSecret(name, value, by)
      const { now } = await testing.builds()
      if (now) store.keep('builds', builds().map(({ problems: _, ...one }) => ({ ...one, ...(one.id === now ? problems.length && { problems } : _ && { problems: _ }) })))
      changed()
      return problems
    },
    async disconnect() { store.keep('repository', undefined); store.keep('repository_asked', undefined); await host?.stop(); await local?.stop(); host = testing = local = undefined; await working; await forget(); trouble = {} },
    /** The commit that this names, if it's one that the branch has or that was built from it. A repository's host may give out others too, such as from someone else's copy of it. */
    findCommit(name: string): Commit | undefined {
      if (name === 'newest') return commits[0] ?? builds()[0]
      const all = [...commits, ...builds()].filter(({ commit }) => /^[0-9a-f]{7,64}$/.test(name) && commit.startsWith(name))
      return new Set(all.map(({ commit }) => commit)).size === 1 ? all[0] : undefined
    },
    /** The files of the repository that a commit changed, and where the website is in it. */
    filesOf: async (commit: string) => ({ files: await history.files(commit), folder: repository()?.folder ?? '' }),
    /** How far a commit is from the one in Wiblet. */
    async fromHere(commit: string) { const here = builds().find((one) => one.id === onDraft())?.commit; return here && here !== commit ? history.apart(here, commit) : undefined },
    /** What the code of a commit has, if it has been built and is still here. */
    siteOf(commit: string): SiteDescription | undefined {
      const one = builds().find((each) => each.commit === commit && existsSync(sitePlace(each.id)))
      return one && JSON.parse(readFileSync(sitePlace(one.id), 'utf8'))
    },
    siteOfBuild(id: string): SiteDescription | undefined { return existsSync(sitePlace(id)) ? JSON.parse(readFileSync(sitePlace(id), 'utf8')) : undefined },
    /** Where the draft website is, once it has something to show. */
    draftAddress: () => (repository() && test && onDraft() ? test.address : undefined),
    /** The same, with what lets a browser in for the next few minutes. */
    draftLink: () => (repository() && test && onDraft() ? testLink(test.address, passes()) : undefined),
    /** Brings a commit into Wiblet: the admin and the draft website both have it from then on. It goes on by itself. */
    bringIn(commit: string, by: string) {
      if (!repository()) throw new Problem('invalid', 'Connect the website’s repository first.')
      if (builds()[0]?.state === 'building' || store.kept('wanted')) throw new Problem('invalid', 'Another commit is being brought in. Try again once it’s there.')
      bringTrouble = undefined
      // Whoever goes back to an older one doesn't want the newest straight after.
      if (commits[0] && commits[0].commit !== commit) itself.pause('older', by); else { itself.goes(undefined); itself.over() }
      store.keep('wanted', { commit, by, at: new Date().toISOString() } satisfies BroughtIn)
      changed()
      void look()
    },
    /** How many commits are newer than the one in Wiblet. */
    newCommits: () => newCommits(),
    async state(owner: boolean, most = 30): Promise<Deploys> {
      const [from, waits] = [repository(), asked()]
      const [live, testNow, faults] = await Promise.all([about(website), testing ? about(testing) : undefined, website.describe().then((one) => one.faults, () => undefined)])
      const key = owner ? await makeKey() : undefined
      const known = builds()
      // The live website may run one that has gone from here.
      const others = live.builds.filter((one) => !known.some(({ id }) => id === one.id)).map((one): Build => ({ id: one.id, commit: one.commit ?? '', message: one.message ?? '', author: one.author ?? '', committedAt: one.builtAt ?? '', startedAt: one.builtAt ?? '', state: 'ready' }))
      const broughtIn = store.kept<BroughtIn>('brought_in')
      const every = [...known, ...others]
      const askedFor = store.kept<BroughtIn>('wanted')?.commit
      const wanted = askedFor === 'newest' ? commits[0]?.commit : askedFor
      const row = (one: Commit): CommitRow => {
        // The one that runs somewhere says more than a newer try.
        const its = every.filter(({ commit }) => commit === one.commit)
        const build = its.find(({ id, state }) => state === 'building' || id === testNow?.now) ?? its.find(({ id }) => id === live.now) ?? its[0]
        const { commit, message, author, committedAt } = one
        const behind = commits.findIndex((each) => each.commit === one.commit)
        return { commit, message, author, committedAt, ...(behind > -1 && { behind }), ...(build && { build: build.id, state: build.state, ...(build.doing && { doing: build.doing }), ...(build.log && { log: build.log }), ...(build.problems && { problems: build.problems }) }), ...(its.some(({ id }) => id === testNow?.now) && { inWiblet: true as const, ...(!its.some(({ id }) => id === live.now) && isSame(testNow?.now, live.now) && { sameAsLive: true as const }) }), ...(its.some(({ id }) => id === live.now) && { live: true as const }) }
      }
      const shown = commits.slice(0, most)
      // What runs somewhere is always in the list, and so is one that's being built.
      const missing = every.filter((one, index) => one.commit && !shown.some(({ commit }) => commit === one.commit) && (one.id === testNow?.now || one.id === live.now || index === 0 && one.state !== 'ready')).filter((one, index, all) => all.findIndex(({ commit }) => commit === one.commit) === index)
      return {
        newCommits: newCommits(),
        commits: from ? [...shown.map((one, index) => ({ ...row(one), ...(index < newCommits() && { isNew: true as const }), ...(one.outside && { outside: true as const }) })), ...missing.map((one) => ({ ...row(one), ...(!commits.some(({ commit }) => commit === one.commit) && { elsewhere: true as const }) }))] : [],
        ...(from && commits.length > most && { moreCommits: true as const }), ...(from && broughtIn && builds().find(({ id }) => id === onDraft())?.commit === broughtIn.commit && { broughtIn }),
        ...(from ? { repository: from, itself: itself.now(), ...(itself.stays() && { stays: itself.stays()! }) } : waits && { asked: waits }), ...(key && { key }), ...(trouble.repository && { trouble: trouble.repository }), ...(wanted && { bringingIn: wanted }), ...(bringTrouble && { notBroughtIn: bringTrouble.said, notBroughtInCommit: bringTrouble.commit }),
        ...(from && test && { test: { url: test.address, link: testLink(test.address, passes()), ...(testNow?.now && { now: testNow.now }), ...((trouble.test ?? testNow?.trouble) && { trouble: trouble.test ?? testNow!.trouble! }) } }),
        live: { url: website.url, ...(live.now && { now: live.now }), ...(live.trouble && { trouble: live.trouble }), ...(faults && { faults }) },
        builds: [...known, ...others],
      }
    },
    /** Builds the newest commit, even if it's been built before. */
    rebuild(by = 'Someone') { if (!repository()) throw new Problem('invalid', 'Connect the website’s repository first.'); bringTrouble = undefined; void look({ by }) },
    async putLive(id: string, by: string, from?: string) {
      const one = builds().find((each) => each.id === id)
      if (one && one.state !== 'ready') throw new Problem('invalid', one.state === 'failed' ? 'That build failed, so it can’t go live.' : 'That build isn’t finished yet.')
      await send(website, id).catch(async (error) => {
        // What's in front of the website may have stopped waiting for it, while the website carries on by itself.
        for (const until = Date.now() + MINUTE; error instanceof Problem && error.code === 'website_off' && Date.now() < until; await wait(1000, undefined, { ref: false })) {
          const live = await website.builds().catch(() => undefined)
          if (live?.now === id) return
          if (!live) break
        }
        throw error
      })
      if (one) moved('published', { commit: one.commit, by, at: new Date().toISOString(), ...(from && { from }) })
      itself.over()
      await sendNeeded(website, media, (await website.describe()).needs)
      changed()
    },
    /** What's live may have changed, so the draft website may have to. */
    /** After anything goes live, or the redirects change. */
    published(again = false) { void fillTest(again).catch(() => undefined) },
    /** Someone changed a draft. */
    drafted: () => fillLater(1000),
    /** Someone may no longer see the draft website, so everybody comes in from the admin again. */
    shut: () => store.keep('passes', randomBytes(12).toString('base64url')),
    /** Looks at the repository now, without waiting for its turn. */
    look: () => look(),
    /** Settles once everything asked for so far is done. */
    idle: async () => { while (working) await working },
    async stop() { stopped = true; clearTimeout(timer); clearTimeout(fillSoon); stopping.abort(); drawing.stop(); await host?.stop(); await working?.catch(() => undefined); await filling; await host?.stop(); await local?.stop() },
  }
}
export type Deployments = ReturnType<typeof openDeploys>
