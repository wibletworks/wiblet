import { defineSite, type LayoutProps } from 'wiblet'
import home from './pages/home.tsx'
import styles from './site.css?url'

const NAME = 'My website'

/** The whole document around each page. */
function Layout({ title, path, children }: LayoutProps) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{path === '/' ? NAME : `${title} | ${NAME}`}</title>
        <link rel="stylesheet" href={styles} />
      </head>
      <body>
        <header><a href="/">{NAME}</a></header>
        <main>{children}</main>
      </body>
    </html>
  )
}

export default defineSite({
  name: NAME,
  layout: Layout,
  // Each name ties a page to its content, so keep it when you change the title or the path.
  pages: { home },
  notFound: () => <><h1>There’s no page here</h1><p><a href="/">Go to the start</a></p></>,
})
