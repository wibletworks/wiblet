// The whole document around each page, from <html> down.
import { defineShared, field, useShared, type LayoutProps, type Page } from 'wiblet'
import { blog } from './blog.tsx'
import { contact } from './contact.tsx'
import about from './pages/about.tsx'
import { Subscribe } from './plugins/subscribers/index.tsx'
import styles from './site.css?url'

const MENU: Page[] = [about, blog, contact]

/** What every page has. People change it in the admin, under Settings, and this is only what it says until they do. */
export const shared = defineShared({
  fields: {
    menu: field.list({ label: 'Menu', item: 'link', fields: { link: field.link({ label: 'Link' }) } }),
    footer: field.text({ label: 'Heading at the foot of each page', optional: true }),
    missing: field.text({ label: 'What a missing page says' }),
  },
  start: { menu: MENU.map(({ title, path }) => ({ link: { label: title, href: path } })), footer: 'Hear from us now and then', missing: 'There’s no page here' },
})

export function Layout({ title, path, site, children }: LayoutProps) {
  const { menu, footer } = useShared(shared)
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        <link rel="stylesheet" href={styles} />
      </head>
      <body>
        <a className="skip" href="#main">Skip to the page</a>
        <header>
          <a className="name" href="/">{site.name}</a>
          <nav aria-label="Main">{menu.map(({ link }, index) => <a key={index} href={link.href} aria-current={link.href === path ? 'page' : undefined}>{link.label}</a>)}</nav>
        </header>
        <main id="main">{children}</main>
        <footer>
          <section>{footer && <h2>{footer}</h2>}<Subscribe /></section>
        </footer>
      </body>
    </html>
  )
}
