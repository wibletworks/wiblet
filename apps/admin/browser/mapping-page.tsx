import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import { useState } from 'react';
import { DraftSession, RecordEditor, type PreviewAdapter } from '../src/index.ts';
import { schema, served } from '../example/fixture.ts';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import { renderSite } from '../example/site.ts';

/** For mapping.check.ts only. The real editor, with a template that can change under it. Everything is in this page’s memory. */
const drafts = new MemoryDrafts({ tides: served.tides!, banks: served.banks! });
const session = new DraftSession({ draftId: 'tides', gateway: drafts.as('Jo') });
const range = /(<time data-wb-part="opens">[^<]*<\/time>)( – )(<time data-wb-part="closes">[^<]*<\/time>)/;
export type Template = 'original' | 'reversed' | 'unmarked' | 'unprinted' | 'mistaken' | 'undated' | 'broken' | 'none';
const using = (template: Template): PreviewAdapter => ({
  pages: () => template === 'none' ? [] : [{ path: '/exhibitions/tides', label: 'Tides' }, { path: '/exhibitions', label: 'Exhibitions' }],
  async render({ path, source }) {
    if (template === 'broken') throw new Error('The template failed');
    const { html, occurrences } = renderSite(path, { ...served, ...(source.kind === 'draft' ? { tides: source.body } : {}) }, 'preview');
    const mine = occurrences.filter(o => o.recordId === 'tides');
    if (template === 'reversed') return { html: html.replace(range, '$3$2$1'), occurrences: [...mine].reverse() };
    if (template === 'unmarked') return { html: html.replaceAll(/ data-wb-(occurrence|part)="[^"]*"/g, ''), occurrences: [] };
    // The list says what should be there, but the template printed none of the marks, or not the dates’.
    if (template === 'unprinted') return { html: html.replaceAll(/ data-wb-(occurrence|part)="[^"]*"/g, ''), occurrences: mine };
    if (template === 'undated') return { html: html.replaceAll(/ data-wb-occurrence="dates:[^"]*"/g, ''), occurrences: mine };
    // The dates’ second part claims a field that isn’t in this area’s list.
    if (template === 'mistaken') return { html: html.replace('data-wb-part="closes"', 'data-wb-part="summary"'), occurrences: mine };
    return { html, occurrences: mine };
  },
  showing: async () => [],
});
function Harness() {
  const [template, setTemplate] = useState<Template>((new URLSearchParams(location.search).get('template') ?? 'original') as Template);
  const [preview, setPreview] = useState(() => using(template));
  Object.assign(window, { drafts, look: () => session.refresh(), change: (to: Template) => { setTemplate(to); setPreview(using(to)); } });
  return <div className="wb-app" style={{ display: 'block' }}><main style={{ height: '100vh' }} data-template={template}><RecordEditor recordId="tides" schema={schema} session={session} preview={preview} served={[]} listing={{ label: 'Exhibitions', href: '#' }} /></main></div>;
}
void session.open();
createRoot(document.getElementById('root')!).render(<Harness />);
