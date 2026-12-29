import type { Content } from 'wiblet'
import { isSeo } from 'wiblet/content'
import type { Answer } from './api.ts'
import { Form, type Editing } from './Fields.tsx'

/** A picture that's only in the draft isn't on the website yet, so it comes from the admin. */
const pictureAt = (address: string) => /\/media\/[^/?]+$/.exec(address)?.[0] ?? address

/** What search engines and share previews get from the page, and the fields that change it. */
export function Search({ page, seo, content, editing, open, setOpen }: { page: Answer<'get_page'>; seo: Answer<'preview_page'>['seo'] | undefined; content: Content; editing: Editing; open: boolean; setOpen: (open: boolean) => void }) {
  const fields = Object.fromEntries(Object.entries(page.fields).filter(([name]) => isSeo(name)))
  if (!Object.keys(fields).length) return null
  return (
    <section className="search" aria-label="Search and sharing">
      <h2>Search and sharing</h2>
      {seo ? <>
        <div className="result">
          <span className="path">{(seo.address || page.url).replace(/^https?:\/\//, '')}</span>
          <strong>{seo.title || 'No title'}</strong>
          <p>{seo.description || 'No description'}</p>
          {seo.picture && <img src={pictureAt(seo.picture)} alt="" />}
        </div>
        {seo.advice.length > 0 && <ul className="advice">{seo.advice.map(({ about, message }) => <li key={about}>{message}</li>)}</ul>}
      </> : <p className="quiet">What search engines get shows here once the website has drawn the page.</p>}
      {open ? <Form fields={fields} content={content} editing={editing} /> : <button type="button" className="button" onClick={() => setOpen(true)}>Change what they get</button>}
    </section>
  )
}
