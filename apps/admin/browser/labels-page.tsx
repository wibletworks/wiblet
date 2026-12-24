import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import { useState } from 'react';
import { DraftSession, RecordEditor, type PreviewAdapter, type RecordSchema } from '../src/index.ts';
import { schema, served } from '../example/fixture.ts';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import { renderSite } from '../example/site.ts';

/** For labels.check.ts only. The real editor and template over two exhibitions, whose field labels can change. The drafts stay open and the screen starts again, as after a new build of the site. Everything is in this page’s memory. */
const drafts = new MemoryDrafts(served);
const sessions = Object.fromEntries(Object.keys(served).map(id => [id, new DraftSession({ draftId: id, gateway: drafts.as('Jo') })]));
/** The last list of areas each exhibition’s page gave the editor. */
const mapped: { [recordId: string]: unknown } = {};
const preview: PreviewAdapter = {
  pages: id => [{ path: `/exhibitions/${id}`, label: 'Its own page' }],
  async render({ recordId, path, source }) {
    const { html, occurrences } = renderSite(path, { ...served, ...(source.kind === 'draft' ? { [recordId]: source.body } : {}) }, 'preview');
    mapped[recordId] = occurrences;
    return { html, occurrences: occurrences.filter(o => o.recordId === recordId) };
  },
  showing: async () => [],
};
const relabelled = (labels: { [fieldId: string]: string }): RecordSchema => ({ ...schema, fields: schema.fields.map(f => ({ ...f, label: labels[f.id] ?? f.label })) });
function Harness() {
  const [id, setId] = useState('tides'), [labels, setLabels] = useState<{ [fieldId: string]: string }>({});
  Object.assign(window, { show: setId, relabel: setLabels, stored: () => Object.keys(served).map(id => ({ revision: drafts.current(id).revision, body: JSON.stringify(drafts.current(id).body) })), mapped });
  return <div className="wb-app" style={{ display: 'block' }}><main style={{ height: '100vh' }}><RecordEditor key={id + JSON.stringify(labels)} recordId={id} schema={relabelled(labels)} session={sessions[id]!} preview={preview} served={[]} listing={{ label: 'Exhibitions', href: '#' }} /></main></div>;
}
for (const s of Object.values(sessions)) void s.open();
createRoot(document.getElementById('root')!).render(<Harness />);
