import { defineSite, type LayoutProps } from 'wiblet'
import { forms } from 'wiblet/forms'
import { feedback } from './feedback.tsx'
import { GUIDES } from './guides.tsx'
import home from './pages/home.tsx'
import { blog, posts } from './posts.tsx'
import styles from './site.css?url'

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
        <header className="top">
          <a className="brand" href="/"><img src="/mark.svg" alt="" width="34" height="34" /> Wiblet docs</a>
          <nav aria-label="Docs">
            {[...Object.values(GUIDES), blog].map((guide) => (
              <a key={guide.path} href={guide.path} aria-current={guide.path === path ? 'page' : undefined}>{guide.title}</a>
            ))}
          </nav>
        </header>
        <main>{children}</main>
        <footer>These guides describe what Wiblet does today.</footer>
      </body>
    </html>
  )
}

export default defineSite({
  name: 'Wiblet docs',
  layout: Layout,
  pages: { home, ...GUIDES, blog },
  collections: { posts },
  plugins: [forms({ forms: { feedback } })],
  notFound: () => (
    <div className="missing">
      <h1>There’s no page at this address</h1>
      <p>It may have moved. <a href="/">Go to the start of the docs</a>.</p>
    </div>
  ),
})
