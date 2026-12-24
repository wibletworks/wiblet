import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import { DraftSession, RecordEditor, type Json, type PreviewAdapter } from '../src/index.ts';
import { schema, served } from '../example/fixture.ts';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import { renderSite } from '../example/site.ts';

/** For text.check.ts only. The real editor for Jo, and a colleague who saves to the same drafts. Everything is in this page’s memory. */
const drafts = new MemoryDrafts({ tides: { ...served.tides!, summary: 'Pencil on card. Forty sheets.' } });
const session = new DraftSession({ draftId: 'tides', gateway: drafts.as('Jo'), merges: ['summary'] });
const preview: PreviewAdapter = {
  pages: () => [{ path: '/exhibitions/tides', label: 'Tides' }],
  render: async ({ path, source }) => { const { html, occurrences } = renderSite(path, source.kind === 'draft' ? { tides: source.body } : {}, 'preview'); return { html, occurrences: occurrences.filter(o => o.recordId === 'tides') }; },
  showing: async ({ fieldId, body }) => renderSite('/exhibitions/tides', { tides: body }, 'preview').occurrences.some(o => o.fieldIds.includes(fieldId)) ? [{ path: '/exhibitions/tides', label: 'Tides' }] : [],
};
let n = 0;
Object.assign(window, {
  drafts, look: () => session.refresh(),
  /** Kit changes one field of what is stored now. `look` false leaves Jo’s page unaware. */
  async kit(field: string, value: Json, look = true) {
    const { revision, body } = drafts.current('tides');
    const said = await drafts.as('Kit').save({ draftId: 'tides', operationId: `kit-${++n}`, baseRevision: revision, body: { ...body, [field]: value } });
    if (said.status !== 'saved') throw new Error(said.status);
    if (look) await session.refresh();
  },
});
void session.open();
createRoot(document.getElementById('root')!).render(<div className="wb-app" style={{ display: 'block' }}><main style={{ height: '100vh' }}>
  <RecordEditor recordId="tides" schema={schema} session={session} preview={preview} served={[]} listing={{ label: 'Exhibitions', href: '#' }} /></main></div>);
