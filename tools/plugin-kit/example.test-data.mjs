// Invented Guestbook with every kind of operation, made from the template that kit 0.4.0 ships.
import { readFileSync } from 'node:fs';

const template = new URL('../plugin-sdk/template/', import.meta.url);
const read = path => readFileSync(new URL(path, template));

export function guestbook(change = () => {}) {
  const manifest = JSON.parse(read('plugin.json'));
  const { entry } = manifest.tables;
  Object.assign(entry.columns, { name: 'text?', from: 'email?', note: 'long?', tag: 'text?' });
  entry.personal.push('name', 'from', 'note', 'tag');
  entry.list = ['form', 'name', 'from', 'message', 'like', 'state'];
  Object.assign(manifest.operations, {
    annotate: { by: 'handle', do: 'set', in: 'entry', columns: ['note', 'tag'] },
    export: { by: 'export', do: 'export', of: 'entry' },
    remove: { by: 'delete', do: 'delete', from: 'entry' },
  });
  Object.assign(manifest.rights, { export: 'Export entries', delete: 'Delete entries' });
  change(manifest);
  return new Map([['plugin.json', Buffer.from(JSON.stringify(manifest))],
    ['guides/use.md', read('guides/use.md')], ['guides/build.md', read('guides/build.md')]]);
}

export function page(change = {}) {
  return { version: 2, id: 'guestbook.entries', title: 'Messages', right: 'read', read: 'browse',
    blocks: [{ kind: 'heading', words: 'Review messages' }, { kind: 'table', size: 20, columns: [
      { field: 'name', label: 'Name' }, { field: 'message', label: 'Message' }, { field: 'form', label: 'Form' }] }],
    personal: ['name', 'message'],
    move: { operation: 'mark', right: 'handle' },
    note: { operation: 'annotate', right: 'handle', column: 'note' },
    export: { operation: 'export', right: 'export', columns: ['form', 'state', 'message'] },
    delete: { operation: 'remove', right: 'delete' }, ...change };
}
