import { defineSite, type LayoutProps } from 'wiblet'
import { forms } from 'wiblet/forms'
import { feedback } from './feedback.tsx'
import { ALL, GUIDES } from './guides.tsx'
import home from './pages/home.tsx'
import { blog, posts } from './posts.tsx'
import { search, SearchBox } from './search.tsx'
import styles from './site.css?url'

/** Puts a button on each piece of code that copies it. Without scripts, the page is the same without the buttons. */
const COPY = `for (const code of document.querySelectorAll('article pre')) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = 'Copy'
  button.onclick = async () => {
    try { await navigator.clipboard.writeText(code.textContent.replace(/\\n$/, '')); button.textContent = 'Copied' } catch { button.textContent = 'Select it, and copy it by hand' }
    setTimeout(() => { button.textContent = 'Copy' }, 2000)
  }
  const box = document.createElement('div')
  box.className = 'code'
  code.replaceWith(box)
  box.append(code, button)
}`

function Layout({ title, path, children }: LayoutProps) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{path === '/' ? 'Wiblet docs' : `${title} | Wiblet docs`}</title>
        <link rel="icon" href="/mark.svg" />
        <link rel="stylesheet" href={styles} />
      </head>
      <body>
        <a className="skip" href="#main">Skip to the page</a>
        <header className="top">
          <a className="brand" href="/"><img src="/mark.svg" alt="" width="34" height="34" /> Wiblet docs</a>
          <nav aria-label="Docs">
            <a href={ALL[0]!.path} aria-current={path.startsWith('/guides/') ? 'true' : undefined}>Guides</a>
            <a href={blog.path} aria-current={path === blog.path ? 'page' : path.startsWith(`${blog.path}/`) ? 'true' : undefined}>Blog</a>
          </nav>
          {path !== search.path && <SearchBox />}
        </header>
        <main id="main">{children}</main>
        <footer>These guides describe what Wiblet does today.</footer>
        {path.startsWith('/guides/') && <script dangerouslySetInnerHTML={{ __html: COPY }} />}
      </body>
    </html>
  )
}

export default defineSite({
  name: 'Wiblet docs',
  layout: Layout,
  pages: { home, ...GUIDES, blog, search },
  collections: { posts },
  plugins: [forms({ forms: { feedback } })],
  notFound: () => (
    <div className="missing">
      <h1>There’s no page at this address</h1>
      <p>It may have moved. <a href="/">Go to the start of the docs</a>.</p>
    </div>
  ),
})
