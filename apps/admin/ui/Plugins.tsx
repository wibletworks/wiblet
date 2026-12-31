// The website's plugins, and the ones that come with Wiblet and could be there. They're written in the website's code, so adding one is a commit.
import { useState } from 'react'
import { agents, type AgentList, type Answer } from './api.ts'
import { Copy, Fact, Icon, Notice, Panel, useLook } from './parts.tsx'
import { PluginPart, type Place } from './Plugin.tsx'
import { PluginSettings, usePluginSettings } from './PluginSettings.tsx'
import { Gone, OnePage } from './Settings.tsx'
import { Table, type Column } from './Table.tsx'

type Plugin = Answer<'list_pages'>['plugins'][number]
const HOME = { path: '/settings/plugins', title: 'Plugins' }
/** What comes with Wiblet, for a website that doesn't have it yet. */
const COMES: Record<string, { title: string; about: string; shows: string; needs: number; ask: string; code: string }> = {
  forms: { title: 'Forms', about: 'Forms, and their answers', shows: 'Forms', needs: 0, ask: 'Add the Forms plugin to our Wiblet website, with a contact form.', code: "import { forms } from 'wiblet/forms'\n\nplugins: [forms({ forms: { contact } })]," },
  email: { title: 'Email', about: 'Sends email through Resend', shows: 'Forms', needs: 1, ask: 'Add the Email plugin to our Wiblet website, and send from hello@example.com.', code: "import { email } from 'wiblet/email'\n\nplugins: [email({ from: 'Us <hello@example.com>' })]," },
  posthog: { title: 'PostHog', about: 'Counts visits, without cookies', shows: 'Visitors, each page', needs: 3, ask: 'Add the PostHog plugin to our Wiblet website.', code: "import { posthog } from 'wiblet/posthog'\n\nplugins: [posthog({ region: 'eu' })]," },
  'google-search': { title: 'Google Search Console', about: 'What people search on Google', shows: 'SEO, each page', needs: 1, ask: 'Add the Google Search Console plugin to our Wiblet website.', code: "import { searchConsole } from 'wiblet/search-console'\n\nplugins: [searchConsole({ property: 'sc-domain:example.com' })]," },
}
const missingOf = ({ settings }: Plugin) => settings.filter((one) => !one.set && !one.optional)
const keys = (many: number) => `${many} ${many === 1 ? 'key' : 'keys'}`
const readsOf = ({ reads = [] }: Plugin) => reads.map((one) => (one === 'content' ? 'Everything that’s published' : one)).join(', ')
/** Where people meet it in the admin. */
const placesOf = ({ title, screens }: Plugin) => [screens.includes('menu') && title, screens.includes('seo') && 'SEO', screens.includes('page') && 'each page'].filter(Boolean).join(', ').replace(/^./, (first) => first.toUpperCase())
const State = ({ plugin }: { plugin: Plugin }) => { const missing = missingOf(plugin).length; return <span className="state" data-state={missing ? 'changed' : 'live'}>{missing ? `${keys(missing)} missing` : 'Ready'}</span> }

export function Plugins({ plugins, one, at, onServer, owner }: { owner: boolean; plugins: Plugin[]; /** The plugin whose page is open, or add/ and one that isn't there. */ one: string | undefined; at: Place; onServer: boolean }) {
  const adding = one?.startsWith('add/') ? COMES[one.slice(4)] : undefined
  if (one && !adding) { const plugin = plugins.find(({ name }) => name === one); return plugin ? <PluginPage key={plugin.name} plugin={plugin} at={at} owner={owner} onServer={onServer} /> : <Gone up={HOME} what="The website doesn’t have that plugin" /> }
  interface Row { id: string; title: string; about: string; shows: string; plugin?: Plugin; needs: number }
  const rows = [
    ...plugins.map((plugin): Row => ({ id: plugin.name, title: plugin.title, about: plugin.about ?? COMES[plugin.name]?.about ?? '', shows: placesOf(plugin), plugin, needs: plugin.settings.length })).sort((a, b) => missingOf(b.plugin!).length - missingOf(a.plugin!).length),
    ...Object.entries(COMES).filter(([name]) => !plugins.some((plugin) => plugin.name === name)).map(([name, { title, about, shows, needs }]): Row => ({ id: `add/${name}`, title, about, shows, needs })),
  ]
  const state = ({ plugin }: Row) => (plugin ? <State plugin={plugin} /> : <span className="when">Not added</span>)
  const columns: Column<Row>[] = [
    { key: 'title', label: 'Plugin', by: ({ title }) => title, show: (row) => <div className="names"><div><a href={`${HOME.path}/${row.id}`} tabIndex={-1}>{row.title}</a><small>{state(row)}</small></div></div> },
    { key: 'about', label: 'What it does', leaves: 'early', show: ({ about }) => <span className="when one-line">{about}</span> },
    { key: 'state', label: 'State', leaves: 'phone', by: ({ plugin }) => (plugin ? missingOf(plugin).length ? 0 : 1 : 2), show: state },
    { key: 'needs', label: 'Needs', leaves: 'early', by: ({ needs }) => needs, show: ({ needs, plugin }) => (!needs ? <span className="when">Nothing</span> : `${keys(needs)}${plugin && !missingOf(plugin).length ? ', set' : ''}`) },
    { key: 'shows', label: 'Shows in', leaves: 'early', by: ({ shows }) => shows, show: ({ shows }) => shows || <span className="when">Settings</span> },
  ]
  return (
    <div className="list-screen">
      <header><h1>Plugins</h1></header>
      <Table<Row> id="plugins" one="plugin" many="plugins" tight keyed={false} rows={rows} columns={columns} name={({ title }) => title} words={({ title, about }) => `${title} ${about}`} open={({ id }) => `${HOME.path}/${id}`} edit={({ id, plugin }) => (plugin ? undefined : { path: `${HOME.path}/${id}`, label: 'Add' })} go={at.go} empty={null}
        views={[{ key: 'all', label: 'All', has: () => true }, { key: 'on', label: 'On this website', has: ({ plugin }) => !!plugin }, { key: 'look', label: 'Needs a look', has: ({ plugin }) => !!plugin && missingOf(plugin).length > 0 }, { key: 'add', label: 'Can add', has: ({ plugin }) => !plugin }]} />
      {adding && (
        <Panel title={`Add ${adding.title}`} shut={() => at.go(HOME.path)}>
          <div className="in">
            <p>{adding.about}. {!adding.needs && 'It needs no keys.'}</p>
            {adding.needs > 0 && <><h3>{adding.needs > 1 ? 'What it needs' : 'The key it needs'}</h3><Before plugin={one!.slice(4)} title={adding.title} owner={owner} onServer={onServer} /></>}
            <p>Plugins come from the website’s code, so adding one takes a commit. {onServer ? 'Bring that in and put it live, and it shows up here.' : 'Once it’s there, it shows up here.'}</p>
            <section><h3>Ask an agent that can change the code</h3><div className="command"><code>{adding.ask}</code><Copy text={adding.ask} label="Copy" /></div></section>
            <section><h3>Or in src/site.tsx</h3><div className="command"><code>{adding.code}</code><Copy text={adding.code} label="Copy the code" /></div></section>
          </div>
        </Panel>
      )}
    </div>
  )
}

/** Its key can be there before the code is, so it works from the start. */
function Before({ plugin, title, owner, onServer }: { plugin: string; title: string; owner: boolean; onServer: boolean }) {
  const known = usePluginSettings(plugin)
  return known.list && !known.list.canSet ? <p className="help">Its page asks for {title === 'PostHog' ? 'them' : 'it'} once the website has it.</p> : <PluginSettings plugin={plugin} title={title} known={known} owner={owner} onServer={onServer} before />
}

function PluginPage({ plugin, at, owner, onServer }: { plugin: Plugin; at: Place; owner: boolean; onServer: boolean }) {
  const [tools, setTools] = useState<AgentList['tools']>()
  useLook(() => agents(), (list) => setTools(list.tools.filter((one) => one.plugin === plugin.title)), 300)
  const { name, title, settings, screens } = plugin
  const known = usePluginSettings(name, !settings.length)
  // What was just set counts before the menu hears of it.
  const now = known.settings ? { ...plugin, settings: settings.map((one) => ({ ...one, set: !!known.settings!.find(({ name: its }) => its === one.name)?.live.from })) } : plugin
  const missing = missingOf(now)
  const opens = screens.includes('menu') ? [`/plugins/${name}`, `Open ${title}`] : screens.includes('seo') ? [`/seo/plugins/${name}`, 'Open it under SEO'] : undefined
  const about = plugin.about ?? COMES[name]?.about
  return (
    <OnePage up={HOME} title={title} beside={<State plugin={now} />} actions={opens && <a className="button" href={opens[0]}>{opens[1]}</a>} about={<>
      <dl className="facts">
        {about && <Fact name="What it does">{about}</Fact>}
        <Fact name="Shows in">{placesOf(plugin) || 'Only here'}</Fact>
        {plugin.reads && <Fact name="Can also read">{readsOf(plugin)}</Fact>}
        <Fact name="Written in">The website’s code, in <span className="path">src/site.tsx</span></Fact>
      </dl>
      {!!tools?.length && <><h2>Agents can</h2><ul className="can">{tools.map((one) => <li key={one.name}><Icon name="check" /> {one.title}</li>)}</ul></>}
    </>}>
      {missing.length > 0 && <Notice title="It can’t work yet"><p>It still needs {missing.length === 1 ? 'one thing' : `${missing.length} things`} set{owner ? ', below' : ', and only an owner can do that'}.</p></Notice>}
      {settings.length > 0 && <PluginSettings plugin={name} title={title} known={known} owner={owner} onServer={onServer} />}
      {screens.includes('settings') ? <PluginPart plugin={name} place="settings" at={at} /> : !settings.length && <p>{title} is working, and there’s nothing to set up here.{opens && ' What it knows is on its own screen.'}</p>}
    </OnePage>
  )
}
