// The whole document around each page, from <html> down.
import { useAddress, type LayoutProps, type Page } from 'wiblet'
import { blog } from './blog.tsx'
import { contact } from './contact.tsx'
import about from './pages/about.tsx'
import { Subscribe } from './plugins/subscribers/index.tsx'
import styles from './site.css?url'

export const NAME = 'My website'
const MENU: Page[] = [about, blog, contact]

/** People can move a page in the admin, so this asks where it is. */
function MenuLink({ page, here }: { page: Page; here: string }) {
  const address = useAddress(page)
  return <a href={address} aria-current={here === address ? 'page' : undefined}>{page.title}</a>
}

export function Layout({ title, path, children }: LayoutProps) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{path === '/' ? NAME : `${title} | ${NAME}`}</title>
        <link rel="stylesheet" href={styles} />
      </head>
      <body>
        <a className="skip" href="#main">Skip to the page</a>
        <header>
          <a className="name" href="/">{NAME}</a>
          <nav aria-label="Main">{MENU.map((page) => <MenuLink key={page.title} page={page} here={path} />)}</nav>
        </header>
        <main id="main">{children}</main>
        <footer>
          <section><h2>Hear from us now and then</h2><Subscribe /></section>
        </footer>
      </body>
    </html>
  )
}
