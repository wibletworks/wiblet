import assert from 'node:assert/strict';
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { ownFiles } from '../src/own-files.ts';
import { sound } from '../src/project.ts';
import { forReact, reactOptions } from '../src/react/bundle.ts';
import { templateDesign } from '../src/releases/design.ts';
import { film, withFilm } from '../src/releases/drawing.ts';
import { styles } from '../src/styles.ts';
import { filmFrame } from '../../../internal/publishing/film-frame.ts';

// Whoever makes a site owes nobody their code. So all of Wiblet’s that ends up in one is under the MIT licence, each file says so at its top, and
// docs/architecture/33-licensing.md names them. Everything else here is under the AGPL, and may not get into a site.

const root = fileURLToPath(new URL('../../../', import.meta.url)), read = (file: string) => readFileSync(join(root, file), 'utf8');
const TAG = '// SPDX-License-Identifier: MIT\n', freed = globSync('{apps,internal,tools}/**/*.ts', { cwd: root, exclude: name => /^(?:node_modules|dist)$/.test(name.split('/').at(-1)!) }).filter(f => read(f).startsWith(TAG)).sort();
/** Written into a page, or only read by TypeScript, so no bundle has them. */
const NOT_BUNDLED = ['apps/server/src/react/collection.d.ts', 'apps/server/src/react/contract.ts', 'apps/server/src/react/files.d.ts', 'internal/publishing/film-frame.ts'];

test('only what is under the MIT licence gets into a site', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'wiblet-licence-')); t.after(() => rmSync(folder, { recursive: true, force: true }));
  const at = join(folder, 'site'); cpSync(join(root, 'starter/blank'), at, { recursive: true }); writeFileSync(join(at, 'wiblet.json'), read('starter/blank/wiblet.json').replace('"id": ""', '"id": "all-of-it"'));
  // A site that uses all there is.
  writeFileSync(join(at, 'template/site.tsx'), `import { Fragment, createElement } from 'react';
import { collection, design, details, entryPages, menu, page, site, template, text, useEntries, video, type CollectionEntry } from 'wiblet';
const works = collection('work', { plural: 'Works' }), Work = ({ entry }: { entry: CollectionEntry }) => <article><h1>{entry.title}</h1>{entry.picture('front')}</article>;
const Home = () => <><h1>{text('lead', 'Hello')}</h1>{video('tour')}{useEntries(works).map(w => <a key={w.id} href={w.path}>{w.title}</a>)}</>, home = page('home', '/', 'Home', Home);
export const { parts, pages, render } = site({ layout: ({ children }) => <html lang="en"><head><title>A</title><style>{\`a{color:\${design.colour('ink', '#123456')}}\`}</style></head><body>{menu('main', 'Menu', [home])}{children}{createElement(Fragment, null, details.text('phone', '1'))}</body></html>, pages: [home, template('words', 'Words', Home), entryPages('/works', Work, { of: works })] });
`);
  const p = await sound(at); assert.ok(p.schema.parts?.collections?.length && p.schema.parts.menus?.length);
  // Wiblet doesn’t tell a site’s developer which files of its own it added. So the same code is put together here again, where it can be asked.
  const { outputFiles, metafile } = await build({ ...reactOptions, absWorkingDir: at, entryPoints: { site: join(at, 'template/site.tsx') }, bundle: true, write: false, outdir: '.', format: 'esm', platform: 'neutral', target: 'es2022', charset: 'utf8', metafile: true, logLevel: 'silent', plugins: [styles(at, true), forReact(at, { titleField: 'entry_title', fields: [{ id: 'entry_title', label: 'Title', type: 'text' }] }), ownFiles(at, 'template')] });
  assert.equal(outputFiles[0]!.text.trim(), p.code.replace(/\/\/# source.*$/gm, '').trim(), 'it is the very code of the site');
  const all = Object.keys(metafile.inputs), ours = all.filter(name => /^wiblet:/.test(name) && !/^wiblet:(?:react|react-dom)\//.test(name) && name !== 'wiblet:wiblet:collection').map(name => `apps/server/src/react/${name.slice('wiblet:'.length)}`);
  // And each as it is in its file, with nothing added on the way.
  for (const file of ours) assert.equal(metafile.inputs[`wiblet:${file.slice('apps/server/src/react/'.length)}`]!.bytes, Buffer.byteLength(read(file)), file);
  // What a stage keeps of the site and draws its pages with. The bundler says above each part of it where that comes from.
  const plain = await templateDesign(p.id, { ...p.schema, parts: undefined, ready: [] } as unknown as typeof p.schema, p.code, folder), whole = await templateDesign(p.id, { ...p.schema, ready: [{ id: 'later', label: 'Later', type: 'text' }] } as typeof p.schema, p.code, folder);
  const beside = [plain, whole].flatMap(({ code }) => [...code.matchAll(/^\/\/ (\S+)$/gm)].map(m => m[1]!)).filter(name => !/^(?:site:template\.js|imported\.ts)$/.test(name));
  // What joins them says only which site it is.
  for (const { code } of [plain, whole]) assert.match(code.split('// imported.ts\n')[1]!.split('\nexport {')[0]!, /^var imported_default = (?:readyFor\()?(?:entryDesign\(\(\w+\) => )?(?:designOf|siteDesign)\([^;]*\);$/);
  assert.deepEqual([...new Set([...ours, ...beside, ...NOT_BUNDLED])].sort(), freed);
  assert.deepEqual(all.filter(name => !name.startsWith('wiblet:') && !/^template\//.test(name)), [], 'and nothing without a name of its own');
});

test('round a film a page has what that file gives, and nothing else', () => {
  const it = { from: 'vimeo', id: '1', title: 'Up the stairs' } as const;
  assert.equal(film(it), filmFrame(it)); assert.equal(withFilm((() => '') as unknown as Parameters<typeof withFilm>[0]).film!(it), filmFrame(it));
});

test('what is under it takes in nothing else, and the documents name each file', () => {
  const licence = read('docs/architecture/33-licensing.md');
  for (const file of freed) {
    assert.ok(licence.includes(`\`${file}\``), `33-licensing.md names ${file}`);
    for (const [line, from] of read(file).matchAll(/^(?:import|export)\b(?! type\b)[^;]*? from '(\.[^']+)';/gm)) assert.ok(freed.includes(join(file, '..', from!)) || !line.replace(/^import \{(.*)\} from.*/, '$1').split(',').some(n => !n.trim().startsWith('type ')), `${file} takes ${from}, which is under the AGPL`);
  }
  assert.equal(read('apps/server/src/react/LICENSE'), read('starter/blank/LICENSE')); assert.match(read('NOTICE.md'), /apps\/server\/src\/react\/LICENSE/);
});
