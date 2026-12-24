import { cover } from './components/cover.ts';
import { run } from './components/dates.ts';
import { marks, text, type Marks } from './components/marks.ts';
import { page } from './components/page.ts';
import type { Page, Records, Rendered, Request } from './contract.ts';

const pathOf = (id: string) => `/exhibitions/${id}`;

/** Every page these records make. A record’s own page comes before the site’s. */
export const pages = (records: Records): Page[] => [
  ...Object.keys(records).map(id => ({ path: pathOf(id), label: 'Its own page' })),
  { path: '/exhibitions', label: 'Exhibitions' }, { path: '/', label: 'Visit' },
];

export function render(request: Request): Rendered {
  const { path, records } = request, m = marks(request);
  const shown = Object.entries(records).sort(([, a], [, b]) => String(a.opens ?? '').localeCompare(String(b.opens ?? '')));
  const own = shown.find(([id]) => path === pathOf(id));
  let title = 'Page not found', main = '<h1>Page not found</h1>';

  if (own) {
    const [id, body] = own;
    title = String(body.title || 'Exhibition');
    main = `<article>${cover(m, request, 'cover', id, body)}<div><h1${m.at('title', id, 'title')}>${m.value(body, 'title', 'No title yet')}</h1>`
      + `<p class="by"${m.at('artist', id, 'artist')}>${m.value(body, 'artist', 'No artist yet', value => named(request, String(value)))}</p>${run(m, 'dates', id, body)}`
      + `<p class="room"${m.at('room', id, 'room')}>${m.value(body, 'room', 'No room yet')}</p><p class="text"${m.at('summary', id, 'summary')}>${m.value(body, 'summary', 'No description yet')}</p></div></article>`;
  } else if (path === '/exhibitions') {
    title = 'Exhibitions';
    main = `<h1>Exhibitions</h1><ul class="shelf">${shown.map(([id, body]) => `<li><a href="${pathOf(id)}">${cover(m, request, 'card-cover', id, body)}${heading(m, 'card-title', id, body)}</a>${run(m, 'card-dates', id, body)}</li>`).join('')}</ul>`;
  } else if (path === '/') {
    const next = shown[0];
    title = 'Ninefold Yard';
    main = `<h1>Three rooms round a yard.</h1><p>Open Thursday to Sunday, ten until five. No booking, no shop, one kettle.</p>`
      + (next ? `<p>First through the door:</p><a href="${pathOf(next[0])}">${heading(m, 'next-title', ...next)}</a>${run(m, 'next-dates', ...next)}` : '');
  }
  return { html: page(path, title, main), occurrences: m.occurrences };
}

const heading = (m: Marks, slot: string, id: string, body: Records[string]) => `<h2${m.at(slot, id, 'title')}>${m.value(body, 'title', 'No title yet')}</h2>`;
/** Words in place of a name are for an editor. */
const named = ({ look, purpose }: Request, value: string) => {
  const found = look('artist', value);
  return typeof found !== 'string' ? text(found.label) : purpose === 'preview' ? text(found) : '';
};
