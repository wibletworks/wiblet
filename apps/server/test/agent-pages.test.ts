import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { AT_A_TIME, codePages, PAGES_TOOL, type PageBundle } from '../src/agent-pages.ts';
import { mcpHandler } from '../src/mcp/handler.ts';
import { load, type Project } from '../src/project.ts';

// The list of pages that a site’s own code makes, from a bundle with invented words. No agent has the tool yet, and there is no database here: what may be in a bundle is for the check of a key.
type Entries = PageBundle['kinds'][string]['entries'];
const work = mkdtempSync(join(tmpdir(), 'wiblet-pages-')), root = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
after(() => rmSync(work, { recursive: true, force: true }));

/** A site whose code is these lines. */
const bundle = (pages: string, more: Partial<PageBundle> = {}): PageBundle => ({
  kinds: { shows: { main: true, part: false, name: 'title', entries: { dusk: { title: 'Dusk' }, tide: { title: 'Tide' } } }, site_pages: { main: false, part: true, name: 'page_title', entries: {} }, artists: { main: false, part: false, name: 'name', entries: {} } },
  template: `export const pages = records => { ${pages} };\nexport const render = () => ({ html: '' });`, parts: null, ...more,
});
const list = (pages: string, from = '') => codePages(bundle(pages), { after: from });
/** What a project has, as an installation that was just made from it. */
const from = (p: Project, records = p.fixtures as Entries, held: PageBundle['kinds'] = {}): PageBundle => ({ kinds: { exhibition: { main: true, part: false, name: 'title', entries: records }, site_pages: { main: false, part: true, name: 'page_title', entries: p.kept as Entries }, ...held }, template: p.code, parts: p.schema.parts ?? null });
const paths = async (input: PageBundle) => { const said = await codePages(input, { after: '' }); assert.ok(said.status === 'ok', JSON.stringify(said)); return said.pages.map(p => p.path); };

test('only addresses and names come out, in order', async () => {
  assert.deepEqual(await list("return [{ path: '/z', label: 'Last', source: '/srv/secret.ts', password: 'x', entry: 'dusk' }, { path: '/shows/dusk', label: 'Dusk' }, { path: '/', label: 'Front' }];"),
    { status: 'ok', pages: [{ path: '/', name: 'Front' }, { path: '/z', name: 'Last' }], more: false });
  // An entry’s own page is the first with its ID. The others are the code’s.
  assert.deepEqual(await list("return Object.keys(records).flatMap(id => [{ path: '/shows/' + id, label: 'x' }, { path: '/shows/' + id + '/press', label: 'Press' }]);"), { status: 'ok', pages: [{ path: '/shows/dusk/press', name: 'Press' }, { path: '/shows/tide/press', name: 'Press' }], more: false });
  assert.deepEqual(await list("return [{ path: '/x', label: 'x'.repeat(300) }, { path: '/y', label: 7 }];"), { status: 'ok', pages: [{ path: '/x', name: 'x'.repeat(200) }, { path: '/y', name: '' }], more: false });
  assert.deepEqual(await list('return [];'), { status: 'ok', pages: [], more: false });
});

test('the examples and the starter give what only their code makes, and none that a draft stands for', async () => {
  const quarry = await load(root('projects/quarry-steps')), gallery = await load(root('projects/gallery')), starter = await load(root('starter/site'));
  assert.deepEqual(await paths(from(quarry)), []); assert.deepEqual(await paths(from(gallery)), ['/', '/exhibitions']); assert.deepEqual(await paths(from(starter)), []);
});

let site: Project;
before(async () => {
  const at = join(work, 'site'), file = join(at, 'template/site.ts'), was = 'export const pages = (records: Records, site: Site): Page[] => [';
  cpSync(root('projects/quarry-steps'), at, { recursive: true }); const code = readFileSync(file, 'utf8'); assert.ok(code.includes(was));
  // One that is always there, marked as if it were a draft’s, and one for each fee, which only owners see.
  writeFileSync(file, code.replace(was, () => `export const pages = (records: Records, site: Site): Page[] => [...own(records, site), { path: '/archive', label: 'Archive', entry: 'visit' } as Page,
  ...Object.values(records).flatMap(r => 'fee' in r ? [{ path: '/fees/' + String(r.fee), label: 'Fee' }] : [])];
const own = (records: Records, site: Site): Page[] => [`));
  site = await load(at);
});

test('a page follows from what is in the bundle, and from nothing else', async () => {
  const [id, body] = Object.entries(site.fixtures as Entries)[0]!;
  assert.deepEqual(await paths(from(site)), ['/archive']);
  assert.deepEqual(await paths(from(site, { [id]: { ...body, fee: 'nine-hundred' } })), ['/archive', '/fees/nine-hundred']);
  const artist = { artist: { main: false, part: false, name: 'name', entries: { ulla: { name: 'Ulla Example' } } } }; assert.deepEqual(await paths(from(site, {}, artist)), ['/archive'], 'a collection that the code doesn’t draw');
});

test('what goes wrong in the code is never told, and never passes for an empty list', async () => {
  const said = await list("throw new Error('Private words in /srv/secret/site.ts');"); assert.equal(said.status, 'stopped'); assert.doesNotMatch(JSON.stringify(said), /Private|secret|\.ts|Error/);
  const one = (path: unknown) => `return [{ path: '/ok', label: 'x' }, { path: ${JSON.stringify(path)}, label: 'x' }];`;
  for (const pages of ['return null;', 'return 7;', 'return [null];', 'return Array.from({ length: 20001 }, (_, i) => ({ path: "/" + i, label: "" }));', ...[7, 'nowhere', 'C:/site.ts', '/a b', '//example.test/x', '/../x', '/a?b=c', '/a#b', '/-/x', '', `/${'x'.repeat(1000)}`].map(one)]) assert.deepEqual(await list(pages), said, pages.slice(0, 80));
  assert.deepEqual(await codePages(bundle('', { template: 'This is no code.' }), { after: '' }), said);
  // One that publishing takes is one here too.
  assert.deepEqual((await list(one('/by/a.b')) as { pages: { path: string }[] }).pages.map(p => p.path), ['/by/a.b', '/ok']);
});

test('a long list goes on from the last address, and has no total', async () => {
  const pages = "return Array.from({ length: 250 }, (_, i) => ({ path: '/p/' + String(i).padStart(3, '0'), label: 'Page ' + i }));", seen: string[] = []; let mark = '', rounds = 0, more = true;
  while (more) { const said = await list(pages, mark); assert.ok(said.status === 'ok'); assert.ok(said.pages.length <= AT_A_TIME); assert.deepEqual(Object.keys(said), ['status', 'pages', 'more', ...(said.more ? ['after'] : [])]); seen.push(...said.pages.map(p => p.path)); more = said.more; mark = said.after ?? ''; rounds++; }
  assert.deepEqual([rounds, seen.length, new Set(seen).size], [3, 250, 250]); assert.deepEqual(seen, [...seen].sort());
});

test('code that never ends stops, and another list meanwhile hears so at once', { timeout: 30_000 }, async () => {
  const long = list('for (;;);'); await setTimeout(500); const began = Date.now(), other = await list('return [];'); assert.equal(other.status, 'busy'); assert.ok(Date.now() - began < 500);
  assert.equal((await long).status, 'stopped'); assert.ok(Date.now() - began < 10_000); assert.equal((await list('return [];')).status, 'ok', 'it is free again');
});

test('no agent has the tool: it isn’t listed and can’t be called', async () => {
  let asked = 0; const handle = mcpHandler(async () => { asked++; throw new Error(); }, async () => { asked++; throw new Error(); }, async () => { asked++; throw new Error(); }), say = async (method: string, params?: object) => JSON.parse((await handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })))!);
  const { tools } = (await say('tools/list')).result; assert.ok(tools.length > 5); assert.ok(!JSON.stringify(tools).includes(PAGES_TOOL.name));
  const called = await say('tools/call', { name: PAGES_TOOL.name, arguments: {} }); assert.ok(called.error, JSON.stringify(called)); assert.equal(asked, 0);
  assert.doesNotMatch(readFileSync(root('apps/server/src/serve.ts'), 'utf8'), /agent-pages|codePages|api\/agent\/pages/);
});
