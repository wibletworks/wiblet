import type { Answer } from './api.ts'
import { PagesTable } from './PagesTable.tsx'
import { PluginPart } from './Plugin.tsx'
import { Art, Notice, websiteTrouble } from './parts.tsx'

export function Pages({ site, retry, onServer, go }: { site: Answer<'list_pages'> | undefined; retry: () => void; onServer: boolean; go: (path: string) => void }) {
  const { website, pages, leaving = [] } = site ?? {}
  return (
    <div className="list-screen">
      <header><h1>Pages</h1></header>
      {website && !website.on && (
        <Notice title={pages!.length ? websiteTrouble(website) : 'Wiblet hasn’t found your website yet'}>
          <p>{website.message} {pages!.length > 0 && 'You can still edit drafts.'}</p>
          <button type="button" className="button" onClick={retry}>Check again</button>
        </Notice>
      )}
      {website?.older && <Notice title="The website is running older code"><p>{website.older}</p></Notice>}
      {site?.plugins.filter((one) => !one.notLive && one.screens.includes('start')).map((one) => <PluginPart key={one.name} plugin={one.name} place="start" quiet />)}
      {(!website || website.on || pages!.length > 0) && <PagesTable id="pages" one="page" many="pages" pages={pages} go={go} empty={website?.notLive ? (
        <div className="empty"><Art name="compositor" /><strong>Your pages appear here when Wiblet has read the code</strong><p>Connect the website’s repository. Wiblet builds it, then lists every page by itself.</p>{onServer && <a className="button main" href="/settings/repository">Connect the repository</a>}</div>
      ) : (
        <div className="empty"><Art name="compositor" /><strong>This website’s code has no pages yet</strong><p><a href={`${website?.url}/guides/building-a-website`} target="_blank" rel="noreferrer">See how to add one</a>.</p></div>
      )} />}
      {leaving.length > 0 && <p className="leaving">Visitors still see {leaving.map(({ title }) => title).join(', ')}, which the code in Wiblet doesn’t have. {leaving.length === 1 ? 'It goes' : 'They go'} when that code goes live. What {leaving.length === 1 ? 'it says' : 'they say'} is kept.</p>}
    </div>
  )
}
