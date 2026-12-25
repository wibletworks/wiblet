// Synthetic host adapter. In a deployed admin projection has to happen BEFORE delivery.
import { extendPages, registerPages, resolvePage, type Access } from '../src/plugin-pages.ts';
import type { RecordLine } from '../src/ui/PluginPage.tsx';

const scope = { site: 'workshop', stage: 'Test', plugin: 'forms', pin: 'synthetic' };
const states = ['new', 'open', 'handled', 'spam'];
const form = { field: 'form', label: 'Form' };
const native = registerPages({
  ...scope, table: 'enquiry', list: ['name', 'message', 'form'], states, publicOperations: ['read'],
  operations: { read: { do: 'list', by: 'read', of: 'enquiry' }, sort: { do: 'move', by: 'handle', in: 'enquiry', to: states } }
}, [{
  version: 1, id: 'forms.overview', title: 'Forms', right: 'read', read: 'read',
  blocks: [{ kind: 'list', size: 10, columns: [form] }]
}, {
  version: 1, id: 'forms.enquiries', title: 'Submissions', right: 'read', read: 'read',
  move: { operation: 'sort', right: 'handle' },
  blocks: [{ kind: 'table', size: 10, columns: [{ field: 'message', label: 'Message' }, form] }]
}]);

export const catalogue = extendPages(native, { ...scope, revision: 'approved' }, {
  version: 1, plugin: 'forms', pages: [{
    version: 1, id: 'site.forms.questions', title: 'Workshop follow-up', right: 'read', read: 'read',
    custom: { element: 'summary', tokens: 1 },
    blocks: [
      { kind: 'text', words: 'New and open submissions by form.' },
      { kind: 'list', size: 10, columns: [form] }
    ]
  }]
});

// Synthetic equivalent of the host's currently permitted row references.
export interface PreviewAccess extends Access { rows: ReadonlySet<string> }
export const reader: PreviewAccess = {
  rows: new Set(['one', 'two', 'three', 'four', 'five', 'six', 'seven']),
  site: scope.site, stage: scope.stage, approvedRevision: 'approved', person: 'reader', enabled: true,
  grant: { ...scope, person: 'reader', rights: ['read'] }, allowed: ['read', 'sort']
};

// Published identities come from the simulated approved project, never from answers.
export const published = [
  { id: 'enquiry', name: 'Workshop enquiry' },
  { id: 'question', name: 'Quick question' }
] as const;
type Submission = { id: string; state: string; message: string } & (
  { form: 'enquiry'; name: string } | { form: 'question' }
);

export const examples: Submission[] = [
  { id: 'one', form: 'enquiry', state: 'new', name: 'Sample One',
    message: 'Is the workshop open?' },
  { id: 'two', form: 'enquiry', state: 'open', name: 'Sample Two',
    message: 'Is there step-free access?' },
  { id: 'three', form: 'question', state: 'handled', message: 'Can I bring a sketchbook?' },
  { id: 'four', form: 'question', state: 'spam', message: 'Synthetic trap example' },
  { id: 'five', form: 'question', state: 'open', message: 'Are materials included?' },
  { id: 'six', form: 'enquiry', state: 'handled', name: 'Sample Six',
    message: 'Can we book a group visit?' },
  { id: 'seven', form: 'question', state: 'handled', message: 'When does the gallery close?' }
];

export function permitted(access: Access, pageId: string) {
  // This particular example binds even the published form directory to the approved revision.
  if (access.approvedRevision !== catalogue.project!.revision) return;
  return resolvePage(catalogue, access, pageId);
}

export function project(access: PreviewAccess, pageId: string, sourceRows: Submission[], group = '') {
  const view = permitted(access, pageId);
  if (!view || (group && (pageId !== 'forms.enquiries' || !published.some(f => f.id === group)))) return;
  const rows = sourceRows.filter(row => access.rows.has(row.id));
  if (pageId === 'forms.overview') {
    const destination = permitted(access, 'forms.enquiries');
    if (!destination) return;
    return { view, directory: published.map(f => ({
      ...f, count: rows.filter(r => r.form === f.id).length, href: destination.nav.href + '/all/' + f.id
    })) };
  }
  const lines: RecordLine[] = [];
  for (const row of rows) {
    const source = published.find(f => f.id === row.form);
    if (!source || (group && group !== source.id)) continue;
    const { id, state } = row;
    if (pageId === 'site.forms.questions') {
      if (state === 'new' || state === 'open') lines.push({ id, state, values: { form: source.name } });
    } else if (pageId === 'forms.enquiries') {
      const fields = row.form === 'enquiry'
        ? [{ label: 'Your name', value: row.name }, { label: 'Message', value: row.message }]
        : [{ label: 'What would you like to know?', value: row.message }];
      lines.push({ id, state, values: { form: source.name, message: row.message },
        details: [{ label: 'Form', value: source.name }, ...fields] });
    }
  }
  return { view, lines };
}
