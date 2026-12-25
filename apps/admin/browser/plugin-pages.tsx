import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { extendPages, registerPages, resolvePage, type Access } from '../src/plugin-pages.ts';
import { PluginScreen, type RecordLine } from '../src/ui/PluginPage.tsx';
import { Shell } from '../src/ui/Shell.tsx';

const scope = { site: 'workshop', stage: 'Test', plugin: 'forms', pin: 'synthetic' };
const states = ['new', 'open', 'handled', 'spam'];
const native = registerPages({
  ...scope, table: 'enquiry', list: ['name', 'message', 'form'], states, publicOperations: ['read'],
  operations: { read: { do: 'list', by: 'read', of: 'enquiry' }, sort: { do: 'move', by: 'handle', in: 'enquiry', to: states } }
}, [{
  version: 1, id: 'forms.enquiries', title: 'Enquiries', right: 'read', read: 'read',
  move: { operation: 'sort', right: 'handle' },
  blocks: [
    { kind: 'text', words: 'What visitors sent through your forms.' },
    { kind: 'table', size: 3, columns: [{ field: 'name', label: 'Name' }, { field: 'message', label: 'Message' }] }
  ]
}]);

const catalogue = extendPages(native, { ...scope, revision: 'approved' }, {
  version: 1, plugin: 'forms', pages: [{
    version: 1, id: 'site.forms.questions', title: 'Questions', right: 'read', read: 'read',
    custom: { element: 'summary', tokens: 1 },
    blocks: [
      { kind: 'heading', words: 'By form' },
      { kind: 'list', size: 10, columns: [{ field: 'form', label: 'Form' }, { field: 'message', label: 'Question' }] }
    ]
  }]
});

const examples: RecordLine[] = [
  { id: 'one', state: 'new', values: { name: 'Sample One', form: 'Workshop', message: 'Is the workshop open?' } },
  { id: 'two', state: 'open', values: { name: 'Sample Two', form: 'Workshop', message: 'Is there step-free access?' } },
  { id: 'three', state: 'handled', values: { name: 'Sample Three', form: 'Visits', message: 'Can I bring a sketchbook?' } },
  { id: 'four', state: 'spam', values: { name: 'Test', form: 'Visits', message: '<script>test</script>' + 'x'.repeat(300) } }
];

function Demo() {
  const [hash, change] = useState(location.hash);
  useEffect(() => {
    const read = () => change(location.hash);
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  const [, , pageId = 'forms.enquiries', filter = ''] = hash.split('/');
  const [records, update] = useState(examples);
  const [mode, set] = useState('full');
  useEffect(() => {
    const choose = (e: Event) => set((e as CustomEvent<string>).detail);
    addEventListener('fixture', choose);
    return () => removeEventListener('fixture', choose);
  }, []);
  const access: Access = {
    site: scope.site, stage: scope.stage, approvedRevision: 'approved', person: 'reader', enabled: mode !== 'off',
    grant: { ...scope, person: 'reader', rights: mode === 'refused' ? [] : mode === 'handler' ? ['read', 'handle'] : ['read'] },
    allowed: ['read', 'sort']
  };
  const items = [...catalogue.pages, ...catalogue.project!.pages].flatMap(p => {
    const view = resolvePage(catalogue, access, p.id);
    return view ? [{ ...view.nav, current: p.id === pageId, icon: 'entries' as const }] : [];
  });
  const view = resolvePage(catalogue, access, pageId);
  return <Shell site={{ name: 'Workshop', address: 'Synthetic example' }} sections={[{ label: 'Forms', items }]}
    status="Practice only" person={{ role: mode === 'handler' ? 'Handler' : 'Reader' }}>
    <PluginScreen catalogue={catalogue} access={access} pageId={pageId} filter={filter}
      lines={!view || mode === 'empty' ? [] : mode === 'error' || mode === 'loading' ? mode : records}
      retry={() => set('full')} move={request => {
        const now = resolvePage(catalogue, access, pageId);
        if (request.pageId !== pageId || now?.page.move?.operation !== request.operation || !now.targets.includes(request.state)) return;
        update(old => old.map(r => r.id === request.record ? { ...r, state: request.state } : r));
      }} />
  </Shell>;
}

createRoot(document.getElementById('root')!).render(<Demo />);
