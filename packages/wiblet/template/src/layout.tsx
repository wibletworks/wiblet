// The whole document around each page, from <html> down.
import type { LayoutProps } from 'wiblet'
import { Subscribe } from './plugins/subscribers/index.tsx'
import styles from './site.css?url'

export const NAME = 'My website'
// A page that isn’t published yet isn’t there for visitors, so only link to ones that are.
const MENU = [{ label: 'About', href: '/about' }, { label: 'Blog', href: '/blog' }, { label: 'Contact', href: '/contact' }]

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
          <nav aria-label="Main">{MENU.map(({ label, href }) => <a key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</a>)}</nav>
        </header>
        <main id="main">{children}</main>
        <footer>
          <section><h2>Hear from us now and then</h2><Subscribe /></section>
        </footer>
      </body>
    </html>
  )
}
