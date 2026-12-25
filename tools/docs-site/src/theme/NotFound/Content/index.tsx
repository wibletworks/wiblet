import React, { type ReactNode } from 'react';
import Head from '@docusaurus/Head';
import Link from '@docusaurus/Link';
import Worker from '../../../Worker';

/** An address that has no guide. */
export default function NotFound({ className }: { className?: string }): ReactNode {
  return <main className={`container lost ${className ?? ''}`}>
    <Head><title>There is no guide here | Wiblet</title></Head>
    <Worker name="editor" />
    <h1>There is no guide here</h1>
    <p>It may have moved, or the address has a slip in it. Search for it above, or begin at <Link to="/">the start</Link>.</p>
  </main>;
}
