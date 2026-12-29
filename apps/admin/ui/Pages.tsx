import type { Answer } from './api.ts'
import { ago, exactly, Notice, State } from './parts.tsx'

export function Pages({ site, retry }: { site: Answer<'list_pages'> | undefined; retry: () => void }) {
  if (!site) return <div className="screen" aria-busy="true"><h1>Pages</h1><div className="waiting" /><div className="waiting" /></div>
  const { website, pages } = site
  const editable = pages.filter((page) => page.state !== 'code')
  const inCode = pages.filter((page) => page.state === 'code')
  return (
    <div className="screen">
      <h1>Pages</h1>
      {!website.on && (
        <Notice title={pages.length ? 'The website is off' : 'Wiblet hasn’t found your website yet'}>
          <p>{website.message} {pages.length > 0 && 'You can still edit drafts.'}</p>
          <button type="button" className="button" onClick={retry}>Check again</button>
        </Notice>
      )}
      {website.on && !pages.length && <p>This website’s code has no pages yet. <a href={`${website.url}/guides/building-a-website`} target="_blank" rel="noreferrer">See how to add one</a>.</p>}
      {editable.length > 0 && (
        <ul className="pages">
          {editable.map((page) => (
            <li key={page.id}>
              <a href={`/pages/${encodeURIComponent(page.id)}`}>
                <strong>{page.title}</strong>
                <span className="path">{page.path}</span>
                <State state={page.state} />
                <span className="when">
                  {page.state !== 'live' && page.editedAt ? <span title={exactly(page.editedAt)}>Edited by {page.editedBy}, {ago(page.editedAt)}</span>
                    : page.publishedAt ? <span title={exactly(page.publishedAt)}>Published by {page.publishedBy}, {ago(page.publishedAt)}</span>
                    : 'Shows its starting content'}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {inCode.length > 0 && (
        <section className="in-code">
          <h2>Written in code</h2>
          <p>These have nothing to fill in here. They change in the website’s repository.</p>
          <ul>{inCode.map((page) => <li key={page.id}><a href={page.url} target="_blank" rel="noreferrer">{page.title}</a> <span className="path">{page.path}</span></li>)}</ul>
        </section>
      )}
    </div>
  )
}
