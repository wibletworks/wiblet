import { defineSite, useAddress, useShared, useTree, type LayoutProps } from 'wiblet'
import { email } from 'wiblet/email'
import { forms } from 'wiblet/forms'
import { posthog } from 'wiblet/posthog'
import { searchConsole } from 'wiblet/search-console'
import { feedback } from './feedback.tsx'
import { guides } from './guides.tsx'
import { Lockup, LOOK } from './look.tsx'
import home from './pages/home.tsx'
import { blog, posts } from './posts.tsx'
import { search, SearchBox } from './search.tsx'
import { shared } from './shared.tsx'
import styles from './site.css?url'

function Layout({ title, path, site, children }: LayoutProps) {
  const { menu, beside, footer } = useShared(shared)
  const all = useAddress(guides)
  const [first] = useTree(guides)
  /** There's no page with all of them, so that leads to the first one. Without any, there's nowhere to go. */
  const leads = (href: string) => (href === all || href === guides.path ? (first?.children[0] ?? first)?.path : href)
  const links = menu.flatMap(({ link }) => { const to = leads(link.href); return to ? [{ ...link, to, over: to === link.href ? to : all }] : [] })
  return (
    <html lang="en-AU">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        <link rel="icon" href="/mark.svg" />
        <link rel="stylesheet" href={styles} />
        <script dangerouslySetInnerHTML={{ __html: LOOK }} />
      </head>
      <body>
        <a className="skip" href="#main">Skip to the page</a>
        <header className="top">
          <a className="brand" href="/" aria-label={site.name}><Lockup />{beside && <span>{beside}</span>}</a>
          <nav aria-label="Docs">
            {links.map(({ label, to, over }, index) => <a key={index} href={to} aria-current={path === to && over === to ? 'page' : over !== '/' && path.startsWith(`${over}/`) ? 'true' : undefined}>{label}</a>)}
          </nav>
          {path !== useAddress(search) && <SearchBox />}
          <div className="look" role="group" aria-label="Look" data-look-buttons hidden>
            {[['', 'Auto'], ['day', 'Day'], ['ink', 'Ink']].map(([look, name]) => <button key={look} type="button" value={look}>{name}</button>)}
          </div>
        </header>
        <main id="main">{children}</main>
        {footer && <footer><p>{footer}</p></footer>}
        <script src="/docs.js" defer />
      </body>
    </html>
  )
}

export default defineSite({
  name: 'Wiblet docs',
  titles: '{page} | {site}',
  layout: Layout,
  shared,
  pages: { home, blog, search },
  collections: { guides, posts },
  // Published guides are for everyone, so agents can read them as data too.
  api: { guides: 'anyone' },
  // Each one's keys go on its own page in the admin. Without them, the website works the same, and nothing is sent or counted.
  plugins: [
    forms({ forms: { feedback } }),
    email({ from: 'Wiblet docs <docs@wibletworks.com>' }),
    posthog({ region: 'us' }),
    searchConsole(),
  ],
  notFound: function NotFound() {
    const { missing, missing_words: words, missing_link: link } = useShared(shared)
    return <div className="missing"><h1>{missing}</h1><p>{words && <span>{words}</span>} {link.href && <><a href={link.href}>{link.label}</a>.</>}</p></div>
  },
})
