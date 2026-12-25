import type { ReactNode } from 'react';
import { design, details, menu, usePage, type Item } from 'wiblet';
import style from './site.css';

/** What is round every page. `links` is what the menu starts with. */
export function Layout({ links, children }: { links: Item[]; children?: ReactNode }) {
  const name = details.text('name', 'Tin Roof Workshops');
  const phone = details.text('phone', '01632 960 142');
  const accent = design.colour('accent', '#9c3f2a');
  return <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width" />
      <link rel="icon" href="data:," />
      <title>{usePage().title} | {name}</title>
      <style>{`:root{--accent:${accent}}`}{style}</style>
    </head>
    <body>
      <a className="skip" href="#main">Skip to the page</a>
      <header>
        <a className="name" href="/">{name}</a>
        <nav aria-label="Main">{menu('main', 'Main menu', links)}</nav>
      </header>
      <main id="main">{children}</main>
      <footer>{phone.filled && <p>Call {phone}</p>}</footer>
    </body>
  </html>;
}
