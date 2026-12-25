// The synthetic gallery’s page design, in the form a release needs. The pages come from the same function as the editor’s preview.
import type { Body, PageLink } from '../../../admin/src/contracts.ts';
import { renderSite } from '../../../admin/example/site.ts';
import type { Look, SiteDesign } from './drawing.ts';

type Records = { [id: string]: Body };
/** In the order they open, so the list doesn’t depend on how the records were stored. */
const ordered = (records: Records): Records => Object.fromEntries(Object.entries(records).sort(([a, x], [b, y]) => `${x.opens} ${a}` < `${y.opens} ${b}` ? -1 : 1));
const pages = (records: Records): PageLink[] => [
  // The home page is written around Tides, so there is none until that is published.
  ...(records.tides ? [{ path: '/', label: 'Home' }] : []),
  { path: '/exhibitions', label: 'Exhibitions' },
  ...Object.entries(ordered(records)).map(([id, r]) => ({ path: `/exhibitions/${id}`, label: String(r.title) })),
];
const draw = (path: string, records: Records, look: Look) => renderSite(path, ordered(records), 'public', look).html;

export default {
  contract: {
    id: 'alder-street-gallery',
    fields: {
      title: { type: 'text', required: true }, opens: { type: 'date', required: true }, closes: { type: 'date', required: true },
      artist: { type: 'choice' }, cover: { type: 'image' }, summary: { type: 'long-text' },
    },
  },
  pages,
  render: (path, records, look) => pages(records).some(p => p.path === path) ? draw(path, records, look) : null,
  missing: (records, look) => draw('/not-found', records, look),
} satisfies SiteDesign;
