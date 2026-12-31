// The PostHog plugin. It counts visits with PostHog's own script, and shows the numbers in the admin. Unless the code says otherwise it uses no cookies, and collects only which pages people open.
import { createElement as h, Fragment } from 'react'
import { definePlugin, field, useWords, wordsId, type Block, type Cell, type Plugin, type PluginContext } from './index.ts'

export interface PostHogOptions {
  /** Where the PostHog project is: its cloud in the EU or the US, or the address of one that you run yourself. */
  region: 'eu' | 'us' | (string & {})
  /**
   * 'never' uses no cookies and nothing else that stays in the browser, so it needs no question. PostHog then can't tell that someone came back on another day.
   * 'ask' asks each visitor first. Whoever says no is counted without cookies.
   */
  cookies?: 'never' | 'ask'
  /** What the question starts as, for cookies: 'ask'. People change it in the admin. */
  question?: { words: string; yes: string; no: string }
  /** Also collects what people click, with the words on it. */
  clicks?: boolean
  /** Also records what people do on the page, for the ones who said yes to cookies. What they type is always hidden. */
  recordings?: boolean
}

const QUESTION = { words: 'Can we use cookies to see how people use this website? If you say no, we still count the visit, without them.', yes: 'Yes, that’s fine', no: 'No thanks' }
const inScript = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c')
const STYLE = ':where(#posthog-ask){position:fixed;inset:auto 16px 16px;z-index:1000;box-sizing:border-box;max-width:460px;padding:18px 20px;border:1px solid;border-radius:12px;background:Canvas;color:CanvasText;font:16px/1.5 system-ui,sans-serif}:where(#posthog-ask[hidden]){display:none}:where(#posthog-ask p){margin:0 0 14px}:where(#posthog-ask button){margin:0 8px 0 0;padding:8px 16px;border:1px solid;border-radius:8px;background:Canvas;color:CanvasText;font:inherit;cursor:pointer}'

/** Runs in the visitor's browser, so it's written the way every browser understands. */
const browser = (key: string, config: object, script: string, asks: boolean) => `(function(w,d,n){
if(n.globalPrivacyControl||n.doNotTrack==='1')return;
w.posthog=Object.assign([],{_i:[[${inScript(key)},${inScript(config)},'posthog']],people:[],__SV:1});
function ready(){var p=w.posthog,f=d.querySelector('[data-form=sent]');if(!p||!p.capture)return;
if(f)p.capture('form_sent',{form:f.id.replace('form-','')});
${asks ? `var b=d.getElementById('posthog-ask');if(!b)return;
if(p.get_explicit_consent_status()==='pending')b.hidden=false;
b.addEventListener('click',function(e){var a=e.target.getAttribute('data-answer');if(!a)return;a==='yes'?p.opt_in_capturing():p.opt_out_capturing();b.hidden=true});
d.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('[data-posthog-ask]');if(a){e.preventDefault();b.hidden=false;b.querySelector('button').focus()}});` : ''}}
function load(){var s=d.createElement('script');s.async=true;s.crossOrigin='anonymous';s.src=${inScript(script)};s.onload=ready;d.head.appendChild(s)}
d.readyState==='complete'?load():w.addEventListener('load',load)})(window,document,navigator)`

/** How far back the numbers go, unless someone asks for something else. */
const DAYS = 30
const PATH_INPUT = { type: 'text', description: 'Only this page, by its address on the website, such as /hire. Left out, it’s all of them', optional: true } as const
const lastDays = (days: number) => (days === 1 ? 'last day' : `last ${days} days`)
const DAYS_INPUT = { type: 'number', description: 'How many days back to look, from 1 to 365. Left out, it’s 30', optional: true } as const

type Row = (string | number | null)[]

export function posthog({ region, cookies = 'never', question = QUESTION, clicks = false, recordings = false }: PostHogOptions): Plugin {
  const cloud = region === 'eu' || region === 'us'
  if (!cloud && !/^https?:\/\/[^/\s]+$/.test(region)) throw new Error(`The PostHog plugin’s region is "${region}". Use 'eu', 'us', or the address of your own PostHog, such as https://posthog.example.com`)
  if (recordings && cookies !== 'ask') throw new Error('The PostHog plugin can only record visits of people who said yes. Set cookies to \'ask\' as well, or leave recordings off')
  const [takes, app, files] = cloud ? [`https://${region}.i.posthog.com`, `https://${region}.posthog.com`, `https://${region}-assets.i.posthog.com`] : [region, region, region]

  const at = (settings: string) => (app.startsWith('https://') ? { link: `${app}/settings/${settings}` } : {})
  // Everything that PostHog could collect is said here, so nothing starts because someone changed a setting over there.
  const config = {
    api_host: takes, ui_host: app, defaults: '2026-08-30',
    cookieless_mode: cookies === 'ask' ? 'on_reject' : 'always', person_profiles: cookies === 'ask' ? 'identified_only' : 'never', respect_dnt: true,
    capture_pageview: true, capture_pageleave: true, autocapture: clicks, rageclick: false, capture_dead_clicks: false, capture_heatmaps: false, capture_performance: false, capture_exceptions: false,
    disable_session_recording: !recordings, ...(recordings && { session_recording: { maskAllInputs: true } }), advanced_disable_flags: !recordings,
    disable_surveys: true, disable_web_experiments: true, mask_personal_data_properties: true,
  }

  /** By question, for ten minutes, so opening the admin doesn't ask PostHog the same thing again and again. */
  const asked = new Map<string, { at: number; rows: Promise<Row[]> }>()
  function ask({ settings }: PluginContext, query: string, values: Record<string, string> = {}) {
    const name = JSON.stringify([query, values])
    const known = asked.get(name)
    if (known && Date.now() - known.at < 10 * 60_000) return known.rows
    const rows = (async () => {
      const response = await fetch(`${app}/api/projects/${encodeURIComponent(settings.POSTHOG_PROJECT_ID!)}/query/`, { method: 'POST', headers: { authorization: `Bearer ${settings.POSTHOG_PERSONAL_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'wiblet', query: { kind: 'HogQLQuery', query, values } }), signal: AbortSignal.timeout(40_000) }).catch(() => undefined)
      if (!response) throw new Error('PostHog didn’t answer.')
      if (response.status === 401 || response.status === 403) throw new Error('PostHog didn’t take the key in POSTHOG_PERSONAL_KEY. It needs the permission to read queries, for the project in POSTHOG_PROJECT_ID.')
      if (response.status === 429) throw new Error('PostHog has been asked too much for now. Try again in a while.')
      if (!response.ok) throw new Error(`PostHog answered with an error (${response.status}).`)
      return (await response.json() as { results?: Row[] }).results ?? []
    })()
    asked.set(name, { at: Date.now(), rows })
    // Trouble isn't worth remembering.
    rows.catch(() => asked.delete(name))
    if (asked.size > 200) asked.delete(asked.keys().next().value!)
    return rows
  }
  const since = (days: number) => `timestamp > now() - INTERVAL ${days} DAY`
  const visitsOf = (days: number) => `event = '$pageview' AND ${since(days)}`
  /** Only this website's, if its project counts others too. */
  const here = ({ site }: PluginContext): { and: string; values: Record<string, string> } => (site.address ? { and: ' AND properties.$host = {host}', values: { host: new URL(site.address).host } } : { and: '', values: {} })
  const canRead = ({ settings }: PluginContext) => !!settings.POSTHOG_PERSONAL_KEY && !!settings.POSTHOG_PROJECT_ID
  const many = (value: string | number | null | undefined) => Number(value ?? 0).toLocaleString('en')

  async function numbers(context: PluginContext, over = DAYS) {
    const LATELY = visitsOf(over)
    const { and, values } = here(context)
    const [days, [all], pages, from, sent] = await Promise.all([
      ask(context, `SELECT toDate(timestamp) AS day, count() FROM events WHERE ${LATELY}${and} GROUP BY day ORDER BY day LIMIT 400`, values),
      ask(context, `SELECT count(), uniq(person_id) FROM events WHERE ${LATELY}${and}`, values),
      ask(context, `SELECT properties.$pathname AS path, count() AS views, uniq(person_id) FROM events WHERE ${LATELY}${and} GROUP BY path ORDER BY views DESC LIMIT 15`, values),
      ask(context, `SELECT properties.$referring_domain AS source, uniq(person_id) AS people FROM events WHERE ${LATELY}${and} AND source != '$direct' AND source != properties.$host GROUP BY source ORDER BY people DESC LIMIT 10`, values),
      ask(context, `SELECT properties.form AS form, count() FROM events WHERE event = 'form_sent' AND ${since(over)}${and} GROUP BY form ORDER BY form`, values),
    ])
    return { views: Number(all?.[0] ?? 0), visitors: Number(all?.[1] ?? 0), days: days.map(([day, views]) => ({ day: String(day).slice(0, 10), views: Number(views) })), pages: pages.map(([path, views, visitors]) => ({ path: String(path), views: Number(views), visitors: Number(visitors) })), from: from.map(([source, visitors]) => ({ source: String(source), visitors: Number(visitors) })), forms: sent.map(([form, times]) => ({ form: String(form), sent: Number(times) })) }
  }
  /** One page's path goes beside the question and never into it. */
  const onPage = (context: PluginContext, over: number) => `${visitsOf(over)}${here(context).and} AND properties.$pathname = {path}`
  async function countPage(context: PluginContext, path: string, over = DAYS) {
    const [all] = await ask(context, `SELECT count(), uniq(person_id) FROM events WHERE ${onPage(context, over)}`, { ...here(context).values, path })
    return { views: Number(all?.[0] ?? 0), visitors: Number(all?.[1] ?? 0) }
  }
  async function pageNumbers(context: PluginContext, path: string, over: number) {
    const { values } = here(context)
    const where = onPage(context, over)
    const [all, days, from] = await Promise.all([
      countPage(context, path, over),
      ask(context, `SELECT toDate(timestamp) AS day, count() FROM events WHERE ${where} GROUP BY day ORDER BY day LIMIT 400`, { ...values, path }),
      ask(context, `SELECT properties.$referring_domain AS source, uniq(person_id) AS people FROM events WHERE ${where} AND source != '$direct' AND source != properties.$host GROUP BY source ORDER BY people DESC LIMIT 10`, { ...values, path }),
    ])
    return { path, ...all, days: days.map(([day, views]) => ({ day: String(day).slice(0, 10), views: Number(views) })), from: from.map(([source, visitors]) => ({ source: String(source), visitors: Number(visitors) })) }
  }
  /** How many days someone asked for. It ends up in the question, so it can only be a whole number. */
  const daysOf = (given: unknown) => { if (given === undefined) return DAYS; if (!Number.isInteger(given) || Number(given) < 1 || Number(given) > 365) throw new Error('days has to be a whole number from 1 to 365.'); return Number(given) }
  const mustRead = (context: PluginContext) => { if (!canRead(context)) throw new Error('POSTHOG_PERSONAL_KEY and POSTHOG_PROJECT_ID aren’t set for the website, so the numbers can only be seen in PostHog.') }
  /** Every one of the last days, so a quiet one shows as nothing and not as a shorter line. */
  const everyDay = (days: { day: string; views: number }[], over = DAYS) => Array.from({ length: over }, (_, index) => { const day = new Date(Date.now() - (over - 1 - index) * 24 * 60 * 60_000).toISOString().slice(0, 10); return { at: day, value: days.find((one) => one.day === day)?.views ?? 0 } })

  const about: Block = { kind: 'details', items: [
    { label: 'Sends to', value: cloud ? `PostHog’s cloud in the ${region.toUpperCase()}` : region },
    { label: 'Collects', value: ['Which pages people open', clicks && 'What they click', recordings && 'Recordings of visits, without what they type'].filter(Boolean).join('\n') },
    { label: 'Cookies', value: cookies === 'ask' ? 'Only for the ones who say yes' : 'None' },
  ] }

  const asks = cookies === 'ask'
  /** The question, at the foot of the page. It stays hidden until the script in the head shows it. */
  const box = (says: { words?: string; yes?: string; no?: string }, hidden = true) => h(Fragment, null, h('style', null, STYLE), h('div', { id: 'posthog-ask', role: 'region', 'aria-label': 'Cookies', hidden }, h('p', null, says.words), h('button', { type: 'button', 'data-answer': 'yes' }, says.yes), h('button', { type: 'button', 'data-answer': 'no' }, says.no)))

  return definePlugin({
    name: 'posthog',
    title: 'Visitors',
    about: 'Counts visits, without cookies',
    settings: {
      POSTHOG_PROJECT_KEY: { title: 'Project API key', label: 'the project’s API key from PostHog, which starts with phc_', find: 'In PostHog, in the project’s settings, under General. Visitors’ browsers get it too, so it isn’t a secret.', ...at('project'), public: true, onlyLive: true },
      POSTHOG_PERSONAL_KEY: { title: 'Personal API key', label: 'a personal API key that can read queries, to show the numbers here', find: 'In PostHog, in your own settings, under Personal API keys. Only let it read queries, and only for this project.', ...at('user-api-keys'), optional: true, onlyLive: true },
      POSTHOG_PROJECT_ID: { title: 'Project number', label: 'the project’s number, to show the numbers here', find: 'In PostHog, in the project’s settings, under General.', ...at('project'), plain: true, optional: true, onlyLive: true },
    },
    ...(asks && { words: { question: {
      what: 'question', title: 'About cookies', start: question,
      fields: {
        words: field.longText({ label: 'What it asks', help: 'Say what you collect, and that people are counted without cookies if they say no.' }),
        yes: field.text({ label: 'Button for yes', max: 60 }), no: field.text({ label: 'Button for no', max: 60 }),
      },
      alone: () => box(useWords('posthog', 'question'), false),
    } } }),
    everyPage({ settings, mode, words }) {
      // Only real visits to the live website count.
      if (mode !== 'live' || !settings.POSTHOG_PROJECT_KEY) return {}
      return {
        head: h('script', { dangerouslySetInnerHTML: { __html: browser(settings.POSTHOG_PROJECT_KEY, config, `${files}/static/array.js`, asks) } }),
        ...(asks && { end: box(words('question')) }),
      }
    },
    screens: {
      async menu(context) {
        const project = context.settings.POSTHOG_PROJECT_ID
        const head: Block = { kind: 'head', title: 'Visitors', ...(asks && { edit: { label: 'Change the cookie question', page: wordsId('posthog', 'question') } }), ...(project && app.startsWith('https://') && { out: [{ label: 'Open PostHog', href: `${app}/project/${encodeURIComponent(project)}` }] }) }
        const what: Block[] = [{ kind: 'heading', text: 'What it collects' }, about]
        if (!canRead(context)) return [head, ...(context.settings.POSTHOG_PROJECT_KEY ? [{ kind: 'notice' as const, title: 'The numbers are only in PostHog for now', text: 'Visits are being counted. To see them here too, it needs a personal API key and the project’s number.', secrets: true as const }] : []), ...what]
        const { views, visitors, days, pages, from, forms } = await numbers(context)
        if (!views) return [head, { kind: 'empty', art: 'magnifier', title: 'No visits in the last 30 days', text: `New ones take a few minutes to show. ${cookies === 'never' ? 'If people have been here in the last 30 days, turn on cookieless tracking in the PostHog project’s settings, under Web analytics. PostHog leaves these visits out until then.' : ''}`.trim() }, ...what]
        const named = (path: string): Cell => { const one = context.site.pages({ hidden: true }).find((one) => one.path === path); return one ? { text: one.title, page: one.id } : path }
        const most = Math.max(...pages.map((one) => one.views), 1)
        return [
          head,
          { kind: 'numbers', items: [{ label: visitors === 1 ? 'visitor' : 'visitors', value: many(visitors) }, { label: views === 1 ? 'page opened' : 'pages opened', value: many(views) }, ...forms.map((one) => ({ label: `sent the form “${one.form}”`, value: many(one.sent) }))] },
          { kind: 'chart', label: 'Pages opened each day', points: everyDay(days) },
          { kind: 'beside', left: [
            { kind: 'heading', text: 'Most opened' },
            { kind: 'table', columns: ['Page', 'Opened', 'Visitors'], rows: pages.map((one) => ({ share: one.views / most, cells: [named(one.path), many(one.views), many(one.visitors)] })) },
          ], right: [{ kind: 'bars', label: 'Where people come from', empty: 'Nobody came from another website.', items: from.map((one) => ({ label: one.source, value: one.visitors })) }] },
          { kind: 'text', text: 'The last 30 days, from PostHog. Only visits to the live website count, and days are in UTC.' },
          ...what,
        ]
      },
      async page(context, { path = '/' }) {
        if (!canRead(context)) return []
        const { views, visitors, days } = await pageNumbers(context, path, DAYS)
        if (!views) return [{ kind: 'heading', text: 'Visitors' }, { kind: 'text', text: 'Nobody has opened it in the last 30 days.' }]
        return [{ kind: 'heading', text: 'Visitors' }, { kind: 'numbers', items: [{ label: 'times opened', value: many(views) }, { label: visitors === 1 ? 'visitor' : 'visitors', value: many(visitors) }] }, { kind: 'chart', label: 'Times opened each day, in the last 30', points: everyDay(days) }]
      },
    },
    data: {
      visitors: { title: 'Visitors', description: 'How many people visited the website.', gives: 'number', input: { days: DAYS_INPUT }, run: async (context, { days }) => { mustRead(context); return { value: (await numbers(context, daysOf(days))).visitors, note: lastDays(daysOf(days)) } } },
      pages_opened: { title: 'Pages opened', description: 'How many times people opened a page, on the whole website or only one page of it.', gives: 'number', input: { path: PATH_INPUT, days: DAYS_INPUT }, run: async (context, { path, days }) => { mustRead(context); return { value: (path ? await countPage(context, path, daysOf(days)) : await numbers(context, daysOf(days))).views, note: lastDays(daysOf(days)) } } },
      opened_each_day: { title: 'Pages opened each day', description: 'How many times people opened a page on each day, on the whole website or only one page of it.', gives: 'days', input: { path: PATH_INPUT, days: DAYS_INPUT }, run: async (context, { path, days }) => { mustRead(context); return { points: everyDay((path ? await pageNumbers(context, path, daysOf(days)) : await numbers(context, daysOf(days))).days, daysOf(days)) } } },
      top_pages: { title: 'Most opened pages', description: 'The pages that people opened most, with how often and by how many people.', gives: 'rows', input: { days: DAYS_INPUT }, run: async (context, { days }) => { mustRead(context); return { columns: ['Page', 'Opened', 'Visitors'], rows: (await numbers(context, daysOf(days))).pages.map((one) => [one.path, one.views, one.visitors]) } } },
      came_from: { title: 'Where people come from', description: 'The websites that people came from, with how many each one brought.', gives: 'rows', input: { path: PATH_INPUT, days: DAYS_INPUT }, run: async (context, { path, days }) => { mustRead(context); return { columns: ['Website', 'Visitors'], rows: (path ? await pageNumbers(context, path, daysOf(days)) : await numbers(context, daysOf(days))).from.map((one) => [one.source, one.visitors]) } } },
    },
    tools: {
      visits: {
        title: 'Show how many people visit', description: 'Gives the live website’s visits from PostHog: how many, by day, the most opened pages, the websites people came from, and how often each form was sent. Days with no visits are left out. page_visits has one page.', level: 'read',
        input: { days: DAYS_INPUT },
        run(context, { days }: { days?: number }) { mustRead(context); return numbers(context, daysOf(days)) },
      },
      page_visits: {
        title: 'Show how many people visit one page', description: 'Gives one page’s visits from PostHog: how many, by day, and the websites people came from. Days with no visits are left out.', level: 'read',
        input: { path: { type: 'text', description: 'The page’s address on the website, such as /blog/first-post. It’s the path in list_pages' }, days: DAYS_INPUT },
        run(context, { path, days }: { path: string; days?: number }) { mustRead(context); if (!path.startsWith('/')) throw new Error('Start the path with /, such as /blog.'); return pageNumbers(context, path, daysOf(days)) },
      },
    },
  })
}
