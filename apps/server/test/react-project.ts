import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { project } from './parts-project.ts';

// The invented site of parts-project.ts, written in React.
const NAMES = "import { collection, design, details, entryPages, longText, menu, option, page, picture, site, template, text, title, useEntries, usePage, type CollectionEntry, type Entry, type Field } from 'wiblet';\n";
/** Writes it to a folder of its own. `change` is what stands in place of what, and `more` goes above the export. */
export function reactSite(change: readonly (readonly [string, string])[] = [], more = ''): string {
  let code = SITE;
  const at = project({ change: m => { (m as { parts?: unknown }).parts = undefined; m.template = 'site.tsx'; } });
  for (const [from, to] of change) { if (!code.includes(from)) throw new Error(`${from} isn’t in the site`); code = code.replace(from, () => to); }
  writeFileSync(join(at, 'site.tsx'), NAMES + code.replace('export const {', () => `${more}\nexport const {`));
  return at;
}
const SITE = `
function Home() {
  const lead = text('lead', 'Bring a coat.', { label: 'Opening line' });
  return <>
    <h1>{title}</h1>
    {lead.filled && <p className="lead">{lead}</p>}
    {picture('poster', { asset: 'lamp', alt: 'A paper lamp' })}
    <ul>{useEntries().map(walk => <li key={walk.id}><a href={walk.path}>{walk.title}</a></li>)}</ul>
  </>;
}
const Words = () => <article><h1>{title}</h1><p>{text('lead')}</p><div>{longText('words')}</div></article>;
function Walk({ entry }: { entry: Entry }) {
  const starts = entry.date('starts');
  return <><h1>{entry.title}</h1>{starts.filled && <p>From {starts}</p>}<div>{entry.picture('cover')}</div></>;
}
const home = page('home', '/', 'Tonight', Home, { template: 'front', label: 'Front page' });
const plain = template('plain', 'Words', Words, { help: 'A heading and text.' }), about = plain.page('about', '/about', 'About');
function Layout({ children }: { children?: unknown }) {
  const corners = design.option('corners', { round: 'Round', square: 'Square' }, 'square');
  return <html lang="en">
    <head><title>{usePage().title} | {details.text('phone', '01 234')}</title>
      <style>{\`:root{--accent:\${design.colour('accent', '#1d2526')};--corners:\${corners.value === 'round' ? '9px' : '0'}}\`}</style></head>
    <body><nav>{menu('main', 'Main menu', [home, about, { label: 'Write', href: 'mailto:hello@example.test' }])}</nav><main>{children as any}</main><p>{details.text('phone', '01 234')}</p></body>
  </html>;
}
export const { parts, pages, render } = site({ layout: Layout, pages: [plain, about, home, entryPages('/walks', Walk)], notFound: () => <h1>There is nothing here</h1> });
`;
