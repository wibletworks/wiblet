import type { ReactNode } from 'react';
import { details, usePage } from 'wiblet';
import manifest from '../wiblet.json';
import style from './site.css';

/** What is round every page. */
export function Layout({ children }: { children?: ReactNode }) {
  const name = details.text('siteName', manifest.name);
  return <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width" />
      <link rel="icon" href="data:," />
      <title>{usePage().title} | {name}</title>
      <style>{style}</style>
    </head>
    <body>
      <a className="skip" href="#main">Skip to the page</a>
      <header><a href="/">{name}</a></header>
      <main id="main">{children}</main>
    </body>
  </html>;
}
