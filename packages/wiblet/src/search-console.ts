// The Google Search Console plugin. It reads what Google knows about the website, and adds it to the admin's SEO screens. It only asks Google for permission to look, until someone has it prove with a DNS record that the website is theirs.
import { createSign } from 'node:crypto'
import { definePlugin, periodInput, periodOf, type Block, type Cell, type Plugin, type PluginContext } from './index.ts'

const TOKENS = 'https://oauth2.googleapis.com/token'
const MAY = 'https://www.googleapis.com/auth/webmasters.readonly'
/** Only for proving whose the website is, and for having Search Console show it then. */
const PROVE = 'https://www.googleapis.com/auth/siteverification.verify_only'
const ADD = 'https://www.googleapis.com/auth/webmasters'
const DAY = 24 * 60 * 60_000
/** How long both halves of the comparison are. */
const DAYS = 28
/** Google keeps sixteen months, and this leaves room for the days that it hasn't counted yet. */
const GOES_BACK = 480
/** Google allows 2,000 looks at a website's pages in a day. This leaves plenty for people. */
const AT_ONCE = 500
/** Google rarely changes its mind faster than this. */
const STALE = 7 * DAY

const PERIOD_INPUT = periodInput(DAYS)

interface Key { client_email: string; private_key: string; private_key_id?: string }
interface Row { keys?: string[]; clicks: number; impressions: number; position: number }
interface Found { clicks: number; shown: number; /** 1 is the top of the first page. */ position: number }
interface Known { path: string; at: string; /** Whether Google shows it. */ shown: boolean; says: string; read: string | null; instead: string | null }

/** The file that Google gives, as it is or in base64, which goes through any .env file unharmed. */
function readKey(text: string): Key {
  try {
    const key = JSON.parse(text.trim().startsWith('{') ? text : Buffer.from(text, 'base64').toString()) as Key
    if (key.client_email && key.private_key) return key
  } catch {}
  throw new Error('GOOGLE_SEARCH_KEY isn’t a service account’s key. It should be everything in the JSON file that Google gave you.')
}
/** Google doesn't let the key in until someone adds its address in Search Console. Nothing touches the address, so it can be copied as it is. */
class NotAdded extends Error {
  blocks: Block[]
  constructor(what: string, todo: string, address: string) {
    super(`${what}. ${todo} ${TOO_NEW} If it never takes it, a DNS record does the same: dns_record gives it, and it’s on the Google tab under SEO. The address to add is ${address}`)
    this.blocks = [{ kind: 'notice', title: what, text: `${todo} ${TOO_NEW}` }, { kind: 'details', items: [{ label: 'Address to add', value: address, copy: true }] }]
  }
}
const TOO_NEW = 'Google can take some hours to know a new address. Until then it says that the address isn’t valid or isn’t found, so wait and try again.'
const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10)
const round = (value: number) => Math.round(value * 10) / 10

export function searchConsole({ property, api }: {
  /** The property’s name in Search Console, such as "sc-domain:example.com" or "https://example.com/". Leave it out, and it’s the one that fits the website’s address. */
  property?: string
  /** For trying it against something other than Google. */
  api?: string
} = {}): Plugin {
  /** One for each thing that Google lets it do. */
  const tokens = new Map<string, { for: string; value: string; until: number }>()
  async function allowed(settings: PluginContext['settings'], scope: string) {
    const text = settings.GOOGLE_SEARCH_KEY!
    const token = tokens.get(scope)
    if (token?.for === text && Date.now() < token.until) return token.value
    const { client_email, private_key, private_key_id } = readKey(text)
    const now = Math.floor(Date.now() / 1000)
    const claims = `${base64({ alg: 'RS256', typ: 'JWT', ...(private_key_id && { kid: private_key_id }) })}.${base64({ iss: client_email, scope, aud: TOKENS, iat: now, exp: now + 3600 })}`
    let signed: string
    try { signed = createSign('RSA-SHA256').update(claims).sign(private_key, 'base64url') } catch { throw new Error('The private key in GOOGLE_SEARCH_KEY can’t be read. Make a new one in Google Cloud.') }
    const response = await fetch(api ? `${api}/token` : TOKENS, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${claims}.${signed}` }), signal: AbortSignal.timeout(20_000) }).catch(() => undefined)
    if (!response) throw new Error('Google didn’t answer.')
    const { access_token, expires_in = 0, error } = await response.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: string }
    if (!access_token) throw new Error(`Google didn’t take the key in GOOGLE_SEARCH_KEY${error ? ` (${error})` : ''}. It may have been deleted, or this computer’s clock may be wrong.`)
    tokens.set(scope, { for: text, value: access_token, until: Date.now() + (expires_in - 60) * 1000 })
    return access_token
  }

  /** By question, for an hour. Google's own numbers change once a day. */
  const asked = new Map<string, { at: number; answer: Promise<unknown> }>()
  async function google<Answer>({ settings }: PluginContext, url: string, body?: object, { scope = MAY, method = body ? 'POST' : 'GET', named = 'Google Search Console API', refused }: { scope?: string; method?: string; /** What to turn on for it, in Google Cloud. */ named?: string; /** What it means when Google says no, if that isn't about who may see the numbers. */ refused?: (status: number, says: string) => Error } = {}): Promise<Answer> {
    const { pathname, search } = new URL(url)
    const response = await fetch(api ? api + pathname + search : url, { method, headers: { authorization: `Bearer ${await allowed(settings, scope)}`, 'content-type': 'application/json' }, ...(body && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(40_000) }).catch(() => undefined)
    if (!response) throw new Error('Google didn’t answer.')
    const answer = await response.json().catch(() => ({})) as { error?: { message?: string; status?: string } }
    if (response.ok) return answer as Answer
    const says = answer.error?.message ?? ''
    if (/has not been used|is disabled/.test(says)) throw new Error(`The ${named} is off. Turn it on in the Google Cloud project that the key is from, and wait a few minutes.`)
    if (refused) throw refused(response.status, says)
    if (response.status === 429 || /quota/i.test(says)) throw new Error('Google has been asked too much for now. Try again later.')
    if (response.status === 401 || response.status === 403) throw new NotAdded('Google won’t let this key see that', 'In Search Console, open the website’s property, then Settings, then Users and permissions. Add the key’s address as a user, or change it to Full if it’s there already.', readKey(settings.GOOGLE_SEARCH_KEY!).client_email)
    throw new Error(`Google answered with an error (${response.status}).`)
  }
  function kept<Answer>(context: PluginContext, url: string, body?: object) {
    const name = JSON.stringify([context.settings.GOOGLE_SEARCH_KEY!.slice(-20), url, body])
    const known = asked.get(name)
    if (known && Date.now() - known.at < 60 * 60_000) return known.answer as Promise<Answer>
    const answer = google<Answer>(context, url, body)
    asked.set(name, { at: Date.now(), answer })
    // Trouble isn't worth remembering.
    answer.catch(() => asked.delete(name))
    if (asked.size > 500) asked.delete(asked.keys().next().value!)
    return answer
  }

  function whereabouts({ site }: PluginContext) {
    if (!site.address) throw new Error('Wiblet doesn’t know the website’s address yet. Set WIBLET_SITE_ADDRESS in the website’s environment.')
    return new URL(site.address)
  }
  /** The property that this website is in, and the narrowest one if it's in more than one. */
  async function find(context: PluginContext) {
    const { host, hostname, origin } = whereabouts(context)
    if (property) return property
    const { siteEntry = [] } = await kept<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>(context, 'https://www.googleapis.com/webmasters/v3/sites')
    const names = siteEntry.filter((one) => one.permissionLevel !== 'siteUnverifiedUser').map((one) => one.siteUrl)
    const domain = names.filter((one) => { const name = one.startsWith('sc-domain:') && one.slice(10); return name && (hostname === name || hostname.endsWith(`.${name}`)) }).sort((a, b) => b.length - a.length)[0]
    const found = domain ?? names.find((one) => one === `${origin}/`)
    if (!found) {
      // Someone may be adding it right now, so the next look asks Google again.
      asked.clear()
      throw new NotAdded(`Google doesn’t show this key a property for ${host}`, 'In Search Console, open the website’s property, then Settings, then Users and permissions. Add the key’s address as a user.', readKey(context.settings.GOOGLE_SEARCH_KEY!).client_email)
    }
    return found
  }

  /** What the DNS record is for: the property's domain, or the website's own. Google has no use for one on this computer. */
  function domainOf(context: PluginContext) {
    const name = (property?.startsWith('sc-domain:') ? property.slice(10) : property ? URL.parse(property)?.hostname : whereabouts(context).hostname)?.replace(/^www\./, '')
    if (!name?.includes('.') || /^[\d.]+$/.test(name)) throw new Error('Google only takes a DNS record for a website with a domain of its own.')
    return name
  }
  const PROVING = { scope: PROVE, named: 'Google Site Verification API' }
  const answered = (status: number, says: string) => `Google says: ${says || `error ${status}`}`
  /** Google gives the same one each time, so it's only asked once. */
  let record: { for: string; value: string } | undefined
  async function dnsRecord(context: PluginContext) {
    const name = domainOf(context)
    const mine = `${name} ${context.settings.GOOGLE_SEARCH_KEY}`
    if (record?.for !== mine) {
      const { token } = await google<{ token: string }>(context, 'https://www.googleapis.com/siteVerification/v1/token', { verificationMethod: 'DNS_TXT', site: { type: 'INET_DOMAIN', identifier: name } }, { ...PROVING, refused: (status, says) => new Error(`Google didn’t give a record for ${name}. ${answered(status, says)}`) })
      record = { for: mine, value: token }
    }
    return { type: 'TXT', name, value: record.value }
  }
  /** Has Google look for the record. The key's account is then an owner of the domain, and adds it to its own Search Console. */
  async function prove(context: PluginContext) {
    const name = domainOf(context)
    await google(context, 'https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=DNS_TXT', { site: { type: 'INET_DOMAIN', identifier: name } }, { ...PROVING, refused: (status, says) => new Error(`${status === 400 ? `Google hasn’t found the record for ${name}. Check its name and its value. A new one can take from some minutes to two days to get to Google, so try again later.` : `Google didn’t check the record for ${name}.`} ${answered(status, says)}`) })
    await google(context, `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property ?? `sc-domain:${name}`)}`, undefined, { scope: ADD, method: 'PUT', refused: (status, says) => new Error(`Google found the record, but didn’t add ${name} to Search Console for this key. Try again in a few minutes. ${answered(status, says)}`) })
    asked.clear()
    const shown = await find(context).catch((error: unknown) => { throw error instanceof NotAdded ? new Error(`Google found the record, but doesn’t show the key ${name} in Search Console yet. Look again in a few minutes.`) : error })
    return { message: `Google found the record, and lets the key see ${shown}. Keep the record, because Google looks for it again now and then.` }
  }
  /** The other way in, for when Search Console doesn't take the key's address. */
  async function byRecord(context: PluginContext): Promise<Block[]> {
    const title: Block = { kind: 'heading', text: 'If Google doesn’t take the address' }
    try {
      const { type, name, value } = await dnsRecord(context)
      return [title, { kind: 'text', text: 'Add this record where the domain’s DNS is kept, beside what’s there already. It proves to Google that the website is yours, and the key gets in that way. Some DNS services want @ as the name of a whole domain. Leave the record there, because Google looks for it again now and then.' },
        { kind: 'details', items: [{ label: 'Type', value: type }, { label: 'Name', value: name, copy: true }, { label: 'Value', value, copy: true }] },
        { kind: 'acts', items: [{ label: 'Check the record', tool: 'check_dns' }] }]
    } catch (error) { return [title, { kind: 'text', text: `A DNS record can prove to Google that the website is yours. ${(error as Error).message}` }] }
  }

  interface Ask { from: string; to: string; by?: ('date' | 'query' | 'page')[]; page?: string; limit?: number }
  async function searches(context: PluginContext, { from, to, by = [], page, limit = 1000 }: Ask) {
    const { hostname, origin } = whereabouts(context)
    const from_ = await find(context)
    // A whole domain can hold other websites too, such as a shop at shop.example.com.
    const shared = from_.startsWith('sc-domain:') && ![from_.slice(10), `www.${from_.slice(10)}`].includes(hostname)
    const filters = page ? [{ dimension: 'page', operator: 'equals', expression: origin + page }] : shared ? [{ dimension: 'page', operator: 'contains', expression: `://${hostname}/` }] : []
    const { rows = [] } = await kept<{ rows?: Row[] }>(context, `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(from_)}/searchAnalytics/query`, { startDate: from, endDate: to, dimensions: by, rowLimit: limit, ...(filters.length && { dimensionFilterGroups: [{ filters }] }) })
    return rows.map(({ keys = [], clicks, impressions, position }) => ({ keys, clicks, shown: impressions, position: round(position) }))
  }
  type Rows = Awaited<ReturnType<typeof searches>>
  const total = (rows: Rows): Found => { const shown = rows.reduce((sum, one) => sum + one.shown, 0); return { clicks: rows.reduce((sum, one) => sum + one.clicks, 0), shown, position: shown ? round(rows.reduce((sum, one) => sum + one.position * one.shown, 0) / shown) : 0 } }

  /** The last four weeks that Google has finished counting, and the four before. */
  async function weeks(context: PluginContext) {
    const days = await searches(context, { from: dayOf(Date.now() - 70 * DAY), to: dayOf(Date.now()), by: ['date'] })
    const last = days.map((one) => one.keys[0]!).sort().at(-1)
    if (!last) return
    const back = (count: number) => dayOf(Date.parse(last) - count * DAY)
    const between = (from: string, to: string) => days.filter(({ keys: [day] }) => day! >= from && day! <= to)
    const [now, before] = [{ from: back(DAYS - 1), to: last }, { from: back(DAYS * 2 - 1), to: back(DAYS) }]
    return { now, before, total: total(between(now.from, now.to)), was: total(between(before.from, before.to)), days: Array.from({ length: DAYS }, (_, index) => { const day = back(DAYS - 1 - index); const one = days.find(({ keys }) => keys[0] === day); return { day, clicks: one?.clicks ?? 0, shown: one?.shown ?? 0 } }) }
  }

  type Given = { days?: unknown; before?: unknown }
  /** Some days that Google has finished counting, for a dashboard. Without any asked for, they're the last four weeks. */
  async function period(context: PluginContext, given: Given) {
    // A mistake is said before Google is asked for anything.
    periodOf(given, { standard: DAYS, goesBack: GOES_BACK })
    const time = await weeks(context)
    if (!time) return
    const over = periodOf(given, { standard: DAYS, goesBack: GOES_BACK, until: Date.parse(time.now.to) })
    return { ...over, from: over.each[0]!, to: over.each.at(-1)! }
  }
  async function clicksByDay(context: PluginContext, given: Given) {
    const over = await period(context, given)
    if (!over) return
    const found = new Map((await searches(context, { from: over.from, to: over.to, by: ['date'] })).map(({ keys: [day], clicks }) => [day, clicks]))
    return { note: over.note, points: over.each.map((day) => ({ at: day, value: found.get(day) ?? 0 })) }
  }
  /** The searches or pages that brought the most people. */
  async function best(context: PluginContext, by: 'query' | 'page', given: Given) {
    const over = await period(context, given)
    return over ? (await searches(context, { from: over.from, to: over.to, by: [by], limit: 20 })).map(({ keys: [name], clicks, shown, position }) => [by === 'page' ? pathIn(context)(name!) : name!, clicks, shown, position]) : []
  }

  /** The path of an address at this website, whichever way it's written. */
  const pathIn = (context: PluginContext) => { const { host } = whereabouts(context); const plain = (name: string) => name.replace(/^www\./, ''); return (address: string) => { try { const url = new URL(address); return plain(url.host) === plain(host) ? decodeURI(url.pathname) : address } catch { return address } } }

  async function overview(context: PluginContext) {
    const time = await weeks(context)
    if (!time) return
    const path = pathIn(context)
    const [queries, pages, old, both] = await Promise.all([
      searches(context, { ...time.now, by: ['query'], limit: 100 }),
      searches(context, { ...time.now, by: ['page'], limit: 5000 }),
      searches(context, { ...time.before, by: ['page'], limit: 5000 }),
      searches(context, { ...time.now, by: ['query', 'page'], limit: 5000 }),
    ])
    const clicksNow = new Map(pages.map((one) => [one.keys[0], one.clicks]))
    const clicksBefore = new Map(old.map((one) => [one.keys[0], one.clicks]))
    const bySearch = Map.groupBy(both, (one) => one.keys[0]!)
    return {
      from: time.now.from, to: time.now.to, total: time.total, before: time.was, days: time.days,
      searches: queries.map(({ keys: [search], ...one }) => ({ search: search!, ...one })),
      pages: pages.slice(0, 200).map(({ keys: [address], ...one }) => ({ path: path(address!), ...one })),
      /** At least ten clicks and a fifth fewer, so a quiet week for a quiet page isn't news. */
      losing: old.map(({ keys: [address], clicks }) => ({ path: path(address!), before: clicks, now: clicksNow.get(address) ?? 0 })).filter(({ before, now }) => before - now >= 10 && now <= before * 0.8).sort((a, b) => b.before - b.now - (a.before - a.now)).slice(0, 20),
      gaining: pages.map(({ keys: [address], clicks }) => ({ path: path(address!), before: clicksBefore.get(address) ?? 0, now: clicks })).filter(({ before, now }) => now - before >= 10 && now >= before * 1.2).sort((a, b) => b.now - b.before - (a.now - a.before)).slice(0, 20),
      /** On the first page of results, and fewer than one in a hundred people open it. */
      passedOver: pages.filter(({ position, shown, clicks }) => position <= 10 && shown >= 200 && clicks < shown / 100).sort((a, b) => b.shown - a.shown).slice(0, 20).map(({ keys: [address], ...one }) => ({ path: path(address!), ...one })),
      /** On the second page of results, where a better page could bring it to the first. */
      nearly: both.filter(({ position, shown }) => position > 10 && position <= 20 && shown >= 20).sort((a, b) => b.shown - a.shown).slice(0, 20).map(({ keys: [search, address], position, shown }) => ({ search: search!, path: path(address!), position, shown })),
      /** Two pages that Google can't choose between, so each does worse. */
      competing: [...bySearch].flatMap(([search, rows]) => { const all = rows.reduce((sum, one) => sum + one.shown, 0); const [first, second] = rows.toSorted((a, b) => b.shown - a.shown); return second && second.shown >= 20 && second.shown >= all / 4 ? [{ search, shown: all, paths: [path(first!.keys[1]!), path(second.keys[1]!)] }] : [] }).sort((a, b) => b.shown - a.shown).slice(0, 20),
    }
  }
  async function ofPage(context: PluginContext, page: string) {
    const time = await weeks(context)
    if (!time) return
    const [[now], [before], queries] = await Promise.all([searches(context, { ...time.now, page }), searches(context, { ...time.before, page }), searches(context, { ...time.now, page, by: ['query'], limit: 25 })])
    const plain = (one?: Rows[number]): Found => ({ clicks: one?.clicks ?? 0, shown: one?.shown ?? 0, position: one?.position ?? 0 })
    return { from: time.now.from, to: time.now.to, total: plain(now), before: plain(before), searches: queries.map(({ keys: [search], ...one }) => ({ search: search!, ...one })) }
  }

  // Whether Google has each page. It's asked one page at a time, so the answers are kept.
  const known = ({ database }: PluginContext) => ({
    all: async () => new Map((await database<Omit<Known, 'at' | 'read'> & { at: Date; read: Date | null }>`SELECT * FROM pages`).map((row) => [row.path, { ...row, at: row.at.toISOString(), read: row.read?.toISOString() ?? null } satisfies Known])),
    keep: ({ path, at, shown, says, read, instead }: Known) => database`INSERT INTO pages (path, at, shown, says, read, instead) VALUES (${path}, ${at}, ${shown}, ${says}, ${read}, ${instead}) ON CONFLICT (path) DO UPDATE SET at = excluded.at, shown = excluded.shown, says = excluded.says, read = excluded.read, instead = excluded.instead`,
  })
  const checking: { left: number; trouble?: Error } = { left: 0 }
  async function look(context: PluginContext, paths: string[]) {
    checking.left = paths.length
    delete checking.trouble
    try {
      const { origin } = whereabouts(context)
      const siteUrl = await find(context)
      for (const path of paths) {
        const address = origin + path
        const { inspectionResult: { indexStatusResult: one = {} } = {} } = await google<{ inspectionResult?: { indexStatusResult?: { verdict?: string; coverageState?: string; lastCrawlTime?: string; googleCanonical?: string } } }>(context, 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', { inspectionUrl: address, siteUrl })
        await known(context).keep({ path, at: new Date().toISOString(), shown: one.verdict === 'PASS', says: one.coverageState ?? 'Google didn’t say', read: one.lastCrawlTime ? new Date(one.lastCrawlTime).toISOString() : null, instead: one.googleCanonical && one.googleCanonical !== address && one.googleCanonical !== `${address}/` ? one.googleCanonical : null })
        checking.left--
      }
    } catch (error) { checking.trouble = error as Error } finally { checking.left = 0 }
  }
  /** Looks at the pages that Google hasn't been asked about for a while, a few hundred at a time. */
  async function refresh(context: PluginContext, older = STALE) {
    const now = await known(context).all()
    if (checking.left) return checking.left
    const due = context.site.pages().map(({ path }) => path).filter((path) => { const one = now.get(path); return !one || Date.now() - Date.parse(one.at) > older }).slice(0, AT_ONCE)
    if (due.length) { checking.left = due.length; context.later(() => look(context, due)) }
    return due.length
  }
  const inGoogle = async (context: PluginContext) => { const all = await known(context).all(); return context.site.pages().flatMap(({ path }) => all.get(path) ?? []).sort((a, b) => Number(a.shown) - Number(b.shown) || a.path.localeCompare(b.path)) }
  /** What Google's own words mean for whoever wrote the page. */
  const means = ({ shown, says, instead }: Known) => (shown ? (instead ? `Yes, as ${instead}` : 'Yes') : /unknown to google/i.test(says) ? 'No, Google hasn’t found it yet' : /noindex/i.test(says) ? 'No, the page asks Google to leave it out' : /discovered/i.test(says) ? 'No, Google knows about it and hasn’t read it yet' : /crawled/i.test(says) ? 'No, Google read it and chose not to show it' : instead ? `No, Google shows ${instead} in its place` : 'No')

  const many = (value: number) => value.toLocaleString('en')
  const change = (now: number, was: number) => (!was ? 'last 28 days' : now === was ? 'the same as the 28 days before' : `${many(Math.abs(Math.round((now - was) / was * 100)))}% ${now > was ? 'more' : 'fewer'} than the 28 days before`)
  const top = ({ total, before }: { total: Found; before: Found }): Block => ({ kind: 'numbers', items: [
    { label: 'Clicks', value: many(total.clicks), note: change(total.clicks, before.clicks) },
    { label: 'Times shown', value: many(total.shown), note: change(total.shown, before.shown) },
    { label: 'Average position', value: total.shown ? String(total.position) : 'None', ...(before.shown && { note: `${before.position} the 28 days before` }) },
  ] })
  /** A screen that shows the address to add, with a button to copy it, when that's what is missing. */
  const orAsk = <Params,>(show: (context: PluginContext, params: Params) => Promise<Block[]>, more?: 'and the other way in') => (context: PluginContext, params: Params) => show(context, params).catch(async (error: unknown) => { if (!(error instanceof NotAdded)) throw error; return [...error.blocks, ...(more ? await byRecord(context) : [])] })
  const ready = ({ settings }: PluginContext) => !!settings.GOOGLE_SEARCH_KEY

  return definePlugin({
    name: 'google-search',
    title: 'Google',
    about: 'What people search on Google',
    tables: ['CREATE TABLE pages (path text PRIMARY KEY, at timestamptz NOT NULL, shown boolean NOT NULL, says text NOT NULL, read timestamptz, instead text)'],
    settings: { GOOGLE_SEARCH_KEY: { title: 'Google service account key', label: 'the key of a Google service account that can see the website in Search Console', find: 'In Google Cloud, under Service accounts. Make a key as JSON, and paste everything that’s in the file.', link: 'https://console.cloud.google.com/iam-admin/serviceaccounts', onlyLive: true } },
    screens: {
      seo: orAsk(async (context, { show = '' }: Record<string, string>) => {
        if (!ready(context)) return [{ kind: 'text', text: 'This shows what people searched for on Google when they found the website, and which pages Google has. The guide about plugins says how to get the key.' }]
        const page = (path: string): Cell => { const one = context.site.pages().find((one) => one.path === path); return one ? { text: path, page: one.id } : path }
        const tabs: Block = { kind: 'links', label: 'Google', items: [['', 'Overview'], ['searches', 'Searches'], ['pages', 'Pages'], ['index', 'In Google']].map(([to, label]) => ({ label: label!, open: { show: to! }, ...(show === to && { current: true }) })) }
        if (show === 'index') {
          const left = await refresh(context)
          const rows = await inGoogle(context)
          const missing = rows.filter((one) => !one.shown).length
          return [tabs,
            ...(checking.trouble instanceof NotAdded ? checking.trouble.blocks : checking.trouble ? [{ kind: 'notice' as const, title: 'The last check didn’t finish', text: checking.trouble.message }] : []),
            { kind: 'text', text: left ? `Asking Google about ${many(left)} more ${left === 1 ? 'page' : 'pages'}.` : missing ? `Google doesn’t show ${many(missing)} of these ${many(rows.length)} pages.` : rows.length ? 'Google can show every page.' : 'Google hasn’t been asked yet.' },
            { kind: 'table', columns: ['Page', 'Shown by Google', 'Google’s own words', 'Google last read it'], rows: rows.map((one) => ({ cells: [page(one.path), means(one), { text: one.says, quiet: true }, one.read ?? { text: 'Never', quiet: true }] })) },
            { kind: 'acts', items: [{ label: 'Ask Google again', tool: 'check_index' }] },
          ]
        }
        const all = await overview(context)
        if (!all) return [tabs, { kind: 'text', text: 'Google has no numbers for this website yet. They start a few days after Google first shows it to someone.' }]
        const about: Block = { kind: 'text', text: 'From Google Search Console, for the last 28 days that Google has finished counting.' }
        if (show === 'searches') return [tabs, about, { kind: 'table', columns: ['Search', 'Clicks', 'Shown', 'Position'], rows: all.searches.map((one) => ({ cells: [one.search, many(one.clicks), many(one.shown), String(one.position)] })) }]
        if (show === 'pages') return [tabs, about, { kind: 'table', columns: ['Page', 'Clicks', 'Shown', 'Position'], rows: all.pages.map((one) => ({ cells: [page(one.path), many(one.clicks), many(one.shown), String(one.position)] })) }]
        return [tabs, top(all), { kind: 'chart', label: 'Clicks from Google', points: all.days.map((one) => ({ at: one.day, value: one.clicks })) },
          ...(all.losing.length ? [{ kind: 'heading' as const, text: 'Pages losing visitors' }, { kind: 'text' as const, text: 'These get fewer clicks than in the 28 days before. Something in them may be out of date, or another website may answer better.' }, { kind: 'table' as const, columns: ['Page', 'Clicks before', 'Clicks now'], rows: all.losing.map((one) => ({ cells: [page(one.path), many(one.before), many(one.now)] })) }] : []),
          ...(all.passedOver.length ? [{ kind: 'heading' as const, text: 'Shown often, seldom opened' }, { kind: 'text' as const, text: 'These are on Google’s first page, and fewer than one in a hundred people open them. A clearer title or description may help.' }, { kind: 'table' as const, columns: ['Page', 'Shown', 'Clicks', 'Position'], rows: all.passedOver.slice(0, 10).map((one) => ({ cells: [page(one.path), many(one.shown), many(one.clicks), String(one.position)] })) }] : []),
          ...(all.nearly.length ? [{ kind: 'heading' as const, text: 'Close to the first page' }, { kind: 'text' as const, text: 'Google shows these on its second page of results. Answer the search more fully on the page, and link to it from others.' }, { kind: 'table' as const, columns: ['Search', 'Page', 'Position', 'Shown'], rows: all.nearly.slice(0, 10).map((one) => ({ cells: [one.search, page(one.path), String(one.position), many(one.shown)] })) }] : []),
          ...(all.competing.length ? [{ kind: 'heading' as const, text: 'Two pages for the same search' }, { kind: 'text' as const, text: 'Google goes back and forth between these. Join them, or make clear what each one is for.' }, { kind: 'table' as const, columns: ['Search', 'One page', 'The other'], rows: all.competing.slice(0, 10).map((one) => ({ cells: [one.search, ...one.paths.map(page)] })) }] : []),
          ...(all.gaining.length ? [{ kind: 'heading' as const, text: 'Pages gaining visitors' }, { kind: 'table' as const, columns: ['Page', 'Clicks before', 'Clicks now'], rows: all.gaining.slice(0, 10).map((one) => ({ cells: [page(one.path), many(one.before), many(one.now)] })) }] : []),
        ]
      }, 'and the other way in'),
      page: orAsk(async (context, { path = '/' }: Record<string, string>) => {
        if (!ready(context)) return []
        const found = await ofPage(context, path)
        const one = (await known(context).all()).get(path)
        if (!found?.total.shown) return [{ kind: 'heading', text: 'On Google' }, { kind: 'text', text: one ? `Shown by Google: ${means(one).replace(/^./, (first) => first.toLowerCase())}.` : 'Nobody has seen it there in the last 28 days.' }]
        return [{ kind: 'heading', text: 'On Google' }, { kind: 'numbers', items: [{ label: 'Clicks', value: many(found.total.clicks), note: 'last 28 days' }, { label: 'Position', value: String(found.total.position), note: 'on average' }] },
          { kind: 'table', columns: ['Search', 'Clicks', 'Position'], rows: found.searches.slice(0, 8).map((one) => ({ cells: [one.search, many(one.clicks), String(one.position)] })), empty: 'Google keeps rare searches to itself.' }]
      }),
    },
    data: {
      clicks: { title: 'Clicks from Google', description: 'How many people came from Google. It counts back from the last day that Google has finished, which is two or three days ago.', gives: 'number', goesBack: GOES_BACK, input: PERIOD_INPUT, run: async (context, given) => {
        const { note = 'Google has no numbers yet', points = [] } = await clicksByDay(use(context), given) ?? {}
        const time = given.days === undefined && !given.before ? await weeks(context) : undefined
        return { value: points.reduce((sum, one) => sum + one.value, 0), note: time ? change(time.total.clicks, time.was.clicks) : note }
      } },
      clicks_each_day: { title: 'Clicks from Google each day', description: 'How many people came from Google on each day, up to the last one that it has finished counting.', gives: 'days', goesBack: GOES_BACK, input: PERIOD_INPUT, run: async (context, given) => ({ points: (await clicksByDay(use(context), given))?.points ?? [] }) },
      searches: { title: 'What people search for', description: 'The searches on Google that brought the most people.', gives: 'rows', goesBack: GOES_BACK, input: PERIOD_INPUT, run: async (context, given) => ({ columns: ['Search', 'Clicks', 'Shown', 'Position'], rows: await best(use(context), 'query', given) }) },
      pages: { title: 'Best pages on Google', description: 'The pages that Google brought the most people to.', gives: 'rows', goesBack: GOES_BACK, input: PERIOD_INPUT, run: async (context, given) => ({ columns: ['Page', 'Clicks', 'Shown', 'Position'], rows: await best(use(context), 'page', given) }) },
    },
    tools: {
      overview: {
        title: 'Show how the website does on Google', description: 'Gives the last 28 days from Google Search Console, beside the 28 before: clicks, times shown and average position, the searches and pages that bring them, pages gaining and losing visitors, pages that are shown often and seldom opened, searches close to the first page, and searches that two pages compete for.', level: 'read',
        run: async (context) => await overview(use(context)) ?? { message: 'Google has no numbers for this website yet.' },
      },
      page: {
        title: 'Show how one page does on Google', description: 'Gives one page’s last 28 days from Google Search Console, and the searches that find it. Use it before rewriting a page’s title or words.', level: 'read',
        input: { path: { type: 'text', description: 'The page’s path, such as /hire' } },
        run: async (context, { path }: { path: string }) => ({ ...await ofPage(use(context), path) ?? { message: 'Google has no numbers for this website yet.' }, index: (await known(context).all()).get(path) ?? null }),
      },
      index: {
        title: 'Show which pages Google has', description: 'Gives whether Google shows each page, in Google’s own words, and when Google last read it. Use check_index to ask Google again.', level: 'read',
        run: async (context) => ({ pages: await inGoogle(use(context)), left: checking.left, ...(checking.trouble && { trouble: checking.trouble.message }) }),
      },
      check_index: {
        title: 'Ask Google about every page again', description: 'Asks Google whether it shows each page. It carries on by itself, and the answers come with index. Google only allows a couple of thousand a day, so pages asked about in the last hour are left out.', level: 'edit',
        run: async (context) => ({ asking: await refresh(use(context), 60 * 60_000) }),
      },
      dns_record: {
        title: 'Show the DNS record that lets the key in', description: 'Gives the DNS record that proves to Google that the website is its owner’s, for when Search Console doesn’t take the key’s address as a user. Somebody adds it where the domain’s DNS is kept, beside what’s there. It isn’t a secret. Use check_dns after that.', level: 'read',
        run: (context) => dnsRecord(use(context)),
      },
      check_dns: {
        title: 'Check the DNS record', description: 'Has Google look for the record that dns_record gives. If it’s there, the key’s account becomes an owner of the domain in Search Console, and Google’s numbers start to show here. If not, it says what Google answered.', level: 'publish',
        run: (context) => prove(use(context)),
      },
    },
  })

  function use(context: PluginContext) { if (!ready(context)) throw new Error('The Google service account key isn’t set for the website.'); return context }
}
