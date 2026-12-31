import type { Answer } from './api.ts'
import { PluginPart } from './Plugin.tsx'
import { Notice, PageList, websiteTrouble } from './parts.tsx'

export function Pages({ site, retry, onServer }: { site: Answer<'list_pages'> | undefined; retry: () => void; onServer: boolean }) {
  if (!site) return <div className="screen" aria-busy="true"><h1>Pages</h1><div className="waiting" /><div className="waiting" /></div>
  const { website, pages, leaving } = site
  return (
    <div className="screen">
      <h1>Pages</h1>
      {!website.on && (
        <Notice title={pages.length ? websiteTrouble(website) : 'Wiblet hasn’t found your website yet'}>
          <p>{website.message} {pages.length > 0 && 'You can still edit drafts.'}</p>
          <button type="button" className="button" onClick={retry}>Check again</button>
        </Notice>
      )}
      {website.older && <Notice title="The website is running older code"><p>{website.older}</p></Notice>}
      {website.notLive && !pages.length && <>
        <p>Your pages are in your website’s code. Connect its repository, and they show up here by themselves.</p>
        {onServer && <div className="actions after"><a className="button main" href="/settings/repository">Connect the repository</a></div>}
      </>}
      {website.on && !website.notLive && !pages.length && <p>This website’s code has no pages yet. <a href={`${website.url}/guides/building-a-website`} target="_blank" rel="noreferrer">See how to add one</a>.</p>}
      {site.plugins.filter((one) => one.screens.includes('start')).map((one) => <PluginPart key={one.name} plugin={one.name} place="start" quiet />)}
      {pages.length > 0 && <PageList pages={pages} />}
      {leaving.length > 0 && <p className="help after">Visitors still see {leaving.map(({ title }) => title).join(', ')}, which the code in Wiblet doesn’t have. {leaving.length === 1 ? 'It goes' : 'They go'} when that code goes live. What {leaving.length === 1 ? 'it says' : 'they say'} is kept.</p>}
    </div>
  )
}
