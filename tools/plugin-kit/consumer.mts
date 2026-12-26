import { generate, describePlugin, previewPages, type Files, type Pages } from '@wiblet/plugin-kit';

// No workspace files or Node type packages.
declare const process: { getBuiltinModule(name: string): { readFileSync(path: URL): Uint8Array } };
const { readFileSync } = process.getBuiltinModule('fs');

const template = new URL('./template/', import.meta.resolve('@wiblet/plugin-kit'));
const files: Files = new Map(['plugin.json', 'guides/build.md', 'guides/use.md']
  .map(path => [path, readFileSync(new URL(path, template))] as const));
const { pin, operations, valid } = describePlugin(files);
const pages: Pages = { version: 2, pin, table: 'entry', exports: ['browse'], pages: [{
  version: 2, id: 'guestbook.entries', title: 'Messages', right: 'read', read: 'browse',
  blocks: [{ kind: 'list', columns: [{ field: 'form', label: 'Form' }], size: 10 }],
}] };
const preview = previewPages(files, [], JSON.stringify(pages));
console.log(JSON.stringify({ sdk: generate(files).report.sdk, names: operations.map(item => item.name),
  valid: valid('guestbook.browse', '{"columns":["form"],"offset":0,"limit":5}'), drawn: preview.drawn }));
