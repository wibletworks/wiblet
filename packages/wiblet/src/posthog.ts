// The PostHog plugin. It counts visits with PostHog's own script, and shows the numbers in the admin. Unless the code says otherwise it uses no cookies, and collects only which pages people open.
import { createElement as h, Fragment } from 'react'
import { definePlugin, field, periodInput, periodOf, useWords, wordsId, type Block, type Cell, type Period, type Plugin, type PluginContext } from './index.ts'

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
/** The last year, beside the one before. */
const GOES_BACK = 730
const PERIOD_INPUT = periodInput(DAYS)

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

  /** By question, for ten minutes, so opening the admin doesn't ask PostHog the same thing again and again. PostHog keeps answers for much longer by itself, so it's told to look again. */
  const asked = new Map<string, { at: number; rows: Promise<Row[]> }>()
  function ask({ settings }: PluginContext, query: string, values: Record<string, string> = {}) {
    const name = JSON.stringify([query, values])
    const known = asked.get(name)
    if (known && Date.now() - known.at < 10 * 60_000) return known.rows
    const rows = (async () => {
      const response = await fetch(`${app}/api/projects/${encodeURIComponent(settings.POSTHOG_PROJECT_ID!)}/query/`, { method: 'POST', headers: { authorization: `Bearer ${settings.POSTHOG_PERSONAL_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'wiblet', refresh: 'force_blocking', query: { kind: 'HogQLQuery', query, values } }), signal: AbortSignal.timeout(40_000) }).catch(() => undefined)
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
  /** These end up in the question, and periodOf only gives whole numbers. */
  const since = ({ days, before }: Period) => `timestamp > now() - INTERVAL ${days + before} DAY${before ? ` AND timestamp <= now() - INTERVAL ${before} DAY` : ''}`
  const visitsOf = (over: Period) => `event = '$pageview' AND ${since(over)}`
  /** Only this website's, if its project counts others too. */
  const here = ({ site }: PluginContext): { and: string; values: Record<string, string> } => (site.address ? { and: ' AND properties.$host = {host}', values: { host: new URL(site.address).host } } : { and: '', values: {} })
  const canRead = ({ settings }: PluginContext) => !!settings.POSTHOG_PERSONAL_KEY && !!settings.POSTHOG_PROJECT_ID
  const many = (value: string | number | null | undefined) => Number(value ?? 0).toLocaleString('en')

  async function numbers(context: PluginContext, over = periodOf()) {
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
  const onPage = (context: PluginContext, over: Period, path: string) => { if (!path.startsWith('/')) throw new Error('Start the path with /, such as /blog.'); return `${visitsOf(over)}${here(context).and} AND properties.$pathname = {path}` }
  async function countPage(context: PluginContext, path: string, over = periodOf()) {
    const [all] = await ask(context, `SELECT count(), uniq(person_id) FROM events WHERE ${onPage(context, over, path)}`, { ...here(context).values, path })
    return { views: Number(all?.[0] ?? 0), visitors: Number(all?.[1] ?? 0) }
  }
  async function pageNumbers(context: PluginContext, path: string, over = periodOf()) {
    const { values } = here(context)
    const where = onPage(context, over, path)
    const [all, days, from] = await Promise.all([
      countPage(context, path, over),
      ask(context, `SELECT toDate(timestamp) AS day, count() FROM events WHERE ${where} GROUP BY day ORDER BY day LIMIT 400`, { ...values, path }),
      ask(context, `SELECT properties.$referring_domain AS source, uniq(person_id) AS people FROM events WHERE ${where} AND source != '$direct' AND source != properties.$host GROUP BY source ORDER BY people DESC LIMIT 10`, { ...values, path }),
    ])
    return { path, ...all, days: days.map(([day, views]) => ({ day: String(day).slice(0, 10), views: Number(views) })), from: from.map(([source, visitors]) => ({ source: String(source), visitors: Number(visitors) })) }
  }
  const over = (given: { days?: unknown; before?: unknown }) => periodOf(given, { goesBack: GOES_BACK })
  const mustRead = (context: PluginContext) => { if (!canRead(context)) throw new Error('POSTHOG_PERSONAL_KEY and POSTHOG_PROJECT_ID aren’t set for the website, so the numbers can only be seen in PostHog.') }
  /** Every one of its days, so a quiet one shows as nothing and not as a shorter line. */
  const everyDay = (days: { day: string; views: number }[], { each } = periodOf()) => each.map((day) => ({ at: day, value: days.find((one) => one.day === day)?.views ?? 0 }))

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
        const { views, visitors, days } = await pageNumbers(context, path)
        if (!views) return [{ kind: 'heading', text: 'Visitors' }, { kind: 'text', text: 'Nobody has opened it in the last 30 days.' }]
        return [{ kind: 'heading', text: 'Visitors' }, { kind: 'numbers', items: [{ label: 'times opened', value: many(views) }, { label: visitors === 1 ? 'visitor' : 'visitors', value: many(visitors) }] }, { kind: 'chart', label: 'Times opened each day, in the last 30', points: everyDay(days) }]
      },
    },
    data: {
      visitors: { title: 'Visitors', description: 'How many people visited the website, or only one page of it. Someone who came on two days is one person, so shorter periods don’t add up to a longer one.', gives: 'number', goesBack: GOES_BACK, input: { path: PATH_INPUT, ...PERIOD_INPUT }, run: async (context, { path, ...given }) => { mustRead(context); return { value: (path ? await countPage(context, path, over(given)) : await numbers(context, over(given))).visitors, note: over(given).note } } },
      pages_opened: { title: 'Pages opened', description: 'How many times people opened a page, on the whole website or only one page of it.', gives: 'number', goesBack: GOES_BACK, input: { path: PATH_INPUT, ...PERIOD_INPUT }, run: async (context, { path, ...given }) => { mustRead(context); return { value: (path ? await countPage(context, path, over(given)) : await numbers(context, over(given))).views, note: over(given).note } } },
      opened_each_day: { title: 'Pages opened each day', description: 'How many times people opened a page on each day, on the whole website or only one page of it.', gives: 'days', goesBack: GOES_BACK, input: { path: PATH_INPUT, ...PERIOD_INPUT }, run: async (context, { path, ...given }) => { mustRead(context); return { points: everyDay((path ? await pageNumbers(context, path, over(given)) : await numbers(context, over(given))).days, over(given)) } } },
      top_pages: { title: 'Most opened pages', description: 'The pages that people opened most, with how often and by how many people.', gives: 'rows', goesBack: GOES_BACK, input: PERIOD_INPUT, run: async (context, given) => { mustRead(context); return { columns: ['Page', 'Opened', 'Visitors'], rows: (await numbers(context, over(given))).pages.map((one) => [one.path, one.views, one.visitors]) } } },
      came_from: { title: 'Where people come from', description: 'The websites that people came from, with how many each one brought.', gives: 'rows', goesBack: GOES_BACK, input: { path: PATH_INPUT, ...PERIOD_INPUT }, run: async (context, { path, ...given }) => { mustRead(context); return { columns: ['Website', 'Visitors'], rows: (path ? await pageNumbers(context, path, over(given)) : await numbers(context, over(given))).from.map((one) => [one.source, one.visitors]) } } },
    },
    tools: {
      visits: {
        title: 'Show how many people visit', description: 'Gives the live website’s visits from PostHog: how many, by day, the most opened pages, the websites people came from, and how often each form was sent. Days with no visits are left out. page_visits has one page.', level: 'read',
        input: PERIOD_INPUT,
        run(context, given) { mustRead(context); return numbers(context, over(given)) },
      },
      page_visits: {
        title: 'Show how many people visit one page', description: 'Gives one page’s visits from PostHog: how many, by day, and the websites people came from. Days with no visits are left out.', level: 'read',
        input: { path: { type: 'text', description: 'The page’s address on the website, such as /blog/first-post. It’s the path in list_pages' }, ...PERIOD_INPUT },
        run(context, { path, ...given }: { path: string; days?: number; before?: number }) { mustRead(context); return pageNumbers(context, path, over(given)) },
      },
    },
  })
}
