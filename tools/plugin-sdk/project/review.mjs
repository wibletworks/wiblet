import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { generate, previewRegistration } from '@wiblet/plugin-kit';

// Fixed synthetic package shipped with the kit. For your own packages use a
// trusted complete inventory including every extra file.
const template = new URL('./template/', import.meta.resolve('@wiblet/plugin-kit'));
const files = new Map(['plugin.json', 'admin.json', 'guides/build.md', 'guides/use.md']
  .map(path => [path, readFileSync(new URL(path, template))]));
const { pin } = generate(files).report;
const columns = [{ field: 'form', label: 'Form' }];
const page = {
  version: 1, id: 'guestbook.entries', title: 'Messages', read: 'browse', right: 'read',
  blocks: [{ kind: 'heading', words: 'Review messages' }, { kind: 'table', columns, size: 20 }],
  move: { operation: 'mark', right: 'handle' },
};
const descriptor = JSON.stringify({ version: 1, pin, table: 'entry', exports: ['browse'], pages: [page] });
const base = previewRegistration(files, [], descriptor);
const file = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(new URL('views.json', import.meta.url)));
const project = { revision: 'a'.repeat(40), file, registration: base.registration,
  digest: createHash('sha256').update(file).digest('hex') };
const preview = previewRegistration(files, [], descriptor, project);
console.log(JSON.stringify(preview, null, 2));
