import { useId } from 'react';

/** Where the source of this Wiblet is, as the server says in the page itself. Only with `version` is it known to be the code that runs. */
export type Source = { is: 'given' | 'unknown'; address: string } | { is: 'version'; address: string; version: string };
const UPSTREAM: Source = { is: 'unknown', address: 'https://github.com/wibletworks/wiblet' };
/** For the example and the checks, which can run without that page. */
export function sourceIn(page: Document | undefined): Source {
  const said = page?.querySelector<HTMLMetaElement>('meta[name="wiblet-source"]'), address = said?.content ?? '', { is, version } = said?.dataset ?? {};
  if (!/^https?:\/\//.test(address)) return UPSTREAM;
  return is === 'given' || is === 'unknown' ? { is, address } : is === 'version' && version ? { is, address, version } : UPSTREAM;
}
/** It never changes while a page is open. */
export const source = sourceIn(globalThis.document);

export const SourceLink = ({ of = source, about }: { of?: Source; about?: string }) => <a className="wb-link" href={of.address} target="_blank" rel="noreferrer" aria-describedby={about}>Source code</a>;
/** For everyone who uses Wiblet, signed in or not: section 13 of the licence asks a changed one to offer its source to them all. */
export function SourceCode({ source: of = source }: { source?: Source }) {
  const id = useId();
  return <div className="wb-source"><p><SourceLink of={of} about={id} /><a className="wb-link" href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">AGPL-3.0 licence</a></p>
    <p id={id}>{of.is === 'version' ? `Version ${of.version}` : of.is === 'given' ? 'Given by whoever runs this copy.' : 'Wiblet’s own. This copy may differ.'}</p></div>;
}
