import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { after, test } from 'node:test';
import type { Connection, SiteContent } from '../connected/connection.ts';
import type { Template } from '../connected/site-code/template.ts';
import { exampleSite } from './example-site.ts';
import { quarry } from './example-template.ts';
import { pause, root, shownIn, type Node } from './least-dom.ts';
import { later, type Later } from './directly.ts';

// The screens while what they show is still on its way, or can’t come for a while. In the other tests every answer is there at once.
registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', shortCircuit: true, source: '' } : next(url, context) });
const { createRoot } = await import('react-dom/client'), { Workbench } = await import('../connected/workbench.tsx'), { FullScreen } = await import('../connected/full-screen.tsx');

const example = exampleSite('quarry-steps'), template = quarry as unknown as Template, main = example.collections.find(c => c.main)!, collections = example.collections.map(c => ({ ...c, owner: 'project' as const, revision: 1 }));
const [show] = Object.keys(example.content.entries).filter(id => example.content.entries[id]!.collection === main.id) as [string], never = () => new Promise<never>(() => {}), kit = { id: 'kit', name: 'Kit Example', email: 'kit@example.test' };
const text = (e: Node) => e.textContent.replace(/\s+/g, ' ');
/** The server, as one person has it. `copy` is a fixed copy that changes this exhibition. */
const link = (content: SiteContent = example.content, kinds = collections): Connection => {
  const store = { load: () => null, store() {}, clear() {} }, release: { [name: string]: unknown } = {
    destinations: [{ id: 'live', label: 'Test site', url: 'http://site.test', may: ['prepare', 'approve', 'publish'] }], waiting: { copies: [] }, served: { served: [] }, compare: null,
    candidate: { status: 'ok', candidate: { id: 'c-1', digest: 'd', destination: { id: 'live', label: 'Test site', url: 'http://site.test' }, base: { releaseId: 'r-1', generation: 1 }, preparedBy: 'Kit Example', preparedAt: '2026-12-25T09:00:00Z', note: '', included: [{ recordId: show, recordTitle: 'Tides', fieldId: main.nameField!, before: 'Tide', after: 'Tides', differsFromDraft: false }], leftOut: [], pages: [{ path: '/', label: 'The front page' }, { path: `/exhibitions/${show}`, label: 'Its own page' }], policyVersion: '1', approval: null, blockers: [], activation: null, serving: { releaseId: 'r-1', generation: 1 }, may: { approve: true, publish: true } } },
  };
  return {
    structure: async () => ({ mayChange: true, mark: '1', collections: kinds }), entries: async (c = main.id) => Object.entries(content.entries).filter(([, e]) => e.collection === c).map(([id]) => ({ id, title: id })), site: async (mark?: string) => mark === content.mark ? 'same' : content, picture: async (id: string) => example.pictures[id] ?? null, lastChanges: async () => null, uses: async () => [],
    open: (entry: string) => ({ gateway: { read: async () => ({ status: 'ok', draft: { draftId: entry, revision: 1, body: content.entries[entry]!.body, readOnly: [] } }), save: never }, recovery: store, choices: { read: async () => ({ status: 'ok', choices: [] }), names: async () => ({}) } }),
    request: async (path: string, sent: unknown) => { const name = path.split('/').at(-1)!; return name === 'page' ? { html: `<!doctype html><h1>${(sent as { path: string }).path}</h1>` } : release[name] ?? null; }, keep: () => store, keptIn: () => [], hasKept: () => false, leave: () => 'none', exchange: never, installation: never,
  } as unknown as Connection;
};
const drawn: { unmount(): void }[] = []; after(() => { for (const r of drawn) r.unmount(); setTimeout(() => process.exit(), 50).unref(); });
const put = (screen: React.ReactNode, where: Node = root()) => { const r = createRoot(where as unknown as Element); drawn.push(r); r.render(screen); return { where, end: () => r.unmount(), draw: (screen: React.ReactNode) => r.render(screen) }; };
const workbench = (code: Later['code'], at: string, to: Connection = link()) => { location.hash = at; return put(<Workbench person={kit} link={to} onSignOut={() => {}} onNamed={() => {}} project={{ name: 'Quarry Steps', address: '', code }} />); };
const full = (code: Later['code'], at: string, to: Connection = link()) => { location.hash = at; return put(<FullScreen person={kit} link={to} code={code} editAt={(_, id) => `#/exhibitions/${id}`} />); };
const until = async (what: () => unknown, words: string, ms = 5000) => { for (const end = performance.now() + ms; !what();) { assert.ok(performance.now() < end, words); await pause(10); } };
const field = (where: Node) => where.find('input') ?? where.find('textarea');

test('the fields open and stay where they are while the page is on its way', async () => {
  const site = later(template), { where, end } = workbench(site.code, `#/exhibitions/${show}`);
  await until(() => text(where).includes('Reading the site…'), 'it says that it reads'); assert.equal(field(where), undefined, 'for a moment, because most pages come sooner'); await until(() => field(where), 'then its fields are there', 3000);
  const fields = where.find('section', 'aria-label', 'Fields')!, place = where.find('section', 'aria-label', 'Page')!, editor = where.find('div', 'data-view')!; assert.match(text(place), /The page isn’t here yet/); assert.equal(editor.attrs['data-view'], 'page');
  await site.settle(); await until(() => shownIn(where).length, 'the page comes'); assert.match(shownIn(where)[0]!.html, /<h1/);
  assert.equal(where.find('section', 'aria-label', 'Fields'), fields, 'the same fields'); assert.equal(editor.attrs['data-view'], 'page'); assert.equal(where.find('i', 'class', 'wb-gap'), undefined); assert.doesNotMatch(text(where), /isn’t here yet/); end(); site.code.end();
});

test('the fields of every entry open where the site’s code can’t run at all, and nobody is told that its developer made a mistake', async () => {
  const site = later(template, { there: false, again: 300 }); const { where, end } = workbench(site.code, `#/exhibitions/${show}`);
  await until(() => field(where), 'its fields are there', 1500); assert.match(text(where), /The site’s pages can’t be shown now/); assert.doesNotMatch(text(where), /template|developer/);
  location.hash = `#/in/pages/${Object.keys(example.content.entries).find(id => example.content.entries[id]!.collection === 'pages')}`; await until(() => /Address/.test(text(where)) && field(where), 'and those of a page', 1500);
  site.there = true; await until(() => { site.go(); return shownIn(where).length; }, 'its page comes by itself'); assert.doesNotMatch(text(where), /can’t be shown/); end(); site.code.end();
});

test('a full screen preview that had no place to be drawn in for a moment comes back by itself', async () => {
  const site = later(template, { there: false, again: 200 }); const { where, end } = full(site.code, '#/draft/');
  await until(() => shownIn(where).length, 'something is said'); assert.match(shownIn(where).at(-1)!.html, /can’t be shown just now/); assert.doesNotMatch(shownIn(where).at(-1)!.html, /template/);
  site.there = true; await until(() => { site.go(); return /<h1/.test(shownIn(where).at(-1)!.html); }, 'the page itself comes'); end(); site.code.end();
});

test('a preview and an editor that follow each other in one tab have the right pictures', async () => {
  const site = later(template), to = link(), pictures = (where: Node) => { const last = shownIn(where).at(-1), has = new Map(shownIn(where).flatMap(d => d.pictures)); return last && [...last.html.matchAll(/data:image\/x-wiblet,\d+-end/g)].map(([name]) => has.get(name)); };
  const of = (id: string) => example.pictures[(example.content.entries[id]!.body.cover as { asset: string }).asset]!.src, other = 'a-ladder-for-rain'; assert.notEqual(of(show), of(other));
  for (const [screen, id] of [[full, show], [workbench, other], [full, other], [workbench, show]] as const) {
    const { where, end } = screen(site.code, `#/${screen === full ? 'draft/' : ''}exhibitions/${id}`, to); await until(() => { site.go(); return pictures(where)?.length; }, 'there is a page with a picture'); await site.settle();
    assert.deepEqual([...new Set(pictures(where))], [of(id)], `${id} has its own cover`); end();
  }
  site.code.end();
});

test('the button to edit a page is there only for that page, and keeps its room', async () => {
  const site = later(template), { where, end } = full(site.code, `#/draft/exhibitions/${show}`, link({ ...example.content, mayChange: [show] })), edit = () => where.find('button', 'aria-label', 'Edit this page here');
  await until(() => { site.go(); return edit() && edit()!.style.visibility !== 'hidden'; }, 'this one may be changed'); location.hash = '#/draft/visit'; await pause(60); assert.equal(edit()?.style.visibility, 'hidden', 'nobody knows yet of the next'); await site.settle(); assert.equal(edit()?.style.visibility, 'hidden');
  location.hash = `#/draft/exhibitions/${show}`; await site.settle(); assert.notEqual(edit()!.style.visibility, 'hidden'); end(); site.code.end();
});

test('a field’s details are all there from the start, whatever is still being found out about it', async () => {
  const site = later(template), { where, end } = workbench(site.code, `#/structure/${main.id}/${main.nameField}`), panel = () => where.find('aside', 'aria-label', 'The chosen field'), outline = () => panel()!.all().filter(e => ['h2', 'dt', 'dd', 'p', 'button'].includes(e.localName)).map(e => e.localName + (['h2', 'dt'].includes(e.localName) ? ` ${e.textContent}` : '') + (e.style.minHeight ? ' with room' : ''));
  await until(panel, 'it is open'); const first = outline(); assert.ok(first.includes('dt What visitors see') && first.includes('dd with room') && first.includes('dt ID in code') && first.at(-1) === 'p', String(first)); assert.doesNotMatch(text(panel()!), /pages show it|can’t be told/, 'nothing is said too soon');
  await site.settle(); await until(() => /The site’s pages show it/.test(text(panel()!)), 'then it is told'); assert.deepEqual(outline(), first, 'nothing came or went'); end(); site.code.end();
});

test('a fixed copy that is opened by its address compares the page of what it changes', async () => {
  const site = later(template), { where, end } = workbench(site.code, '#/releases/c-1'), pages = () => where.find('select', 'aria-label', 'Page to compare');
  await until(pages, 'the copy is there'); await pause(60); assert.deepEqual(shownIn(where), [], 'no page is shown before it is known which'); assert.equal(pages()!.style.visibility, 'hidden');
  await site.settle(); await until(() => shownIn(where).length, 'then it is'); assert.deepEqual([...new Set(shownIn(where).map(d => /<h1>(.*)<\/h1>/.exec(d.html)![1]))], [`/exhibitions/${show}`]); assert.notEqual(pages()!.style.visibility, 'hidden'); end(); site.code.end();
});

test('on a site without entries of its own everything else still opens, and an old address of theirs leads Home', async () => {
  const site = later(template), bare = { ...example.content, entries: Object.fromEntries(Object.entries(example.content.entries).filter(([, e]) => e.collection !== main.id)) }, to = link(bare, collections.map(c => c.main ? { ...c, unused: true as const } : c));
  await site.settle(); const { where, end } = workbench(site.code, '#/changes', to), top = () => { const h = where.find('h1'); return h ? text(h) : ''; };
  for (const [at, says] of [['#/changes', /Changes/], ['#/releases', /Releases/], ['#/releases/c-1', /c-1|Copy|copy/], ['#/pages', /Pages/], ['#/exhibitions', /Quarry Steps|Home/], [`#/exhibitions/${show}`, /Quarry Steps|Home/]] as const) { location.hash = at; await until(() => { site.go(); return says.test(top()); }, `${at} opens, not ${top()}`); }
  end();
});
