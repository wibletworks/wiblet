import { defineSite, useTree, type LayoutProps } from 'wiblet'
import { forms } from 'wiblet/forms'
import { feedback } from './feedback.tsx'
import { guides } from './guides.tsx'
import { Lockup, LOOK } from './look.tsx'
import home from './pages/home.tsx'
import { blog, posts } from './posts.tsx'
import { search, SearchBox } from './search.tsx'
import styles from './site.css?url'

function Layout({ title, path, children }: LayoutProps) {
  const [first] = useTree(guides)
  const start = first?.children[0] ?? first
  return (
    <html lang="en-AU">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{path === '/' ? 'Wiblet docs' : `${title} | Wiblet docs`}</title>
        <link rel="icon" href="/mark.svg" />
        <link rel="stylesheet" href={styles} />
        <script dangerouslySetInnerHTML={{ __html: LOOK }} />
      </head>
      <body>
        <a className="skip" href="#main">Skip to the page</a>
        <header className="top">
          <a className="brand" href="/" aria-label="Wiblet docs"><Lockup /><span>Docs</span></a>
          <nav aria-label="Docs">
            {start && <a href={start.path} aria-current={path.startsWith(`${guides.path}/`) ? 'true' : undefined}>Guides</a>}
            <a href={blog.path} aria-current={path === blog.path ? 'page' : path.startsWith(`${blog.path}/`) ? 'true' : undefined}>Blog</a>
          </nav>
          {path !== search.path && <SearchBox />}
          <div className="look" role="group" aria-label="Look" data-look-buttons hidden>
            {[['', 'Auto'], ['day', 'Day'], ['ink', 'Ink']].map(([look, name]) => <button key={look} type="button" value={look}>{name}</button>)}
          </div>
        </header>
        <main id="main">{children}</main>
        <footer><p>These guides describe what Wiblet does today. They’re written and published in Wiblet.</p></footer>
        <script src="/docs.js" defer />
      </body>
    </html>
  )
}

export default defineSite({
  name: 'Wiblet docs',
  layout: Layout,
  pages: { home, blog, search },
  collections: { guides, posts },
  // Published guides are for everyone, so agents can read them as data too.
  api: { guides: 'anyone' },
  plugins: [forms({ forms: { feedback } })],
  notFound: () => (
    <div className="missing">
      <h1>There’s no page at this address</h1>
      <p>It may have moved. <a href="/">Go to the start of the docs</a>.</p>
    </div>
  ),
})
