import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { missingParts } from '../../admin/src/selection.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode } from '../src/installation.ts';
import { editable } from '../src/parts.ts';
import { publicPages, sound } from '../src/project.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { planned, updateSite } from '../src/update.ts';
import { bare, run, stopDatabase } from './installation-kit.ts';

// Does what docs/editable-pages.md says to a copy of the example, line for line, and then to a site that was imported from it.
const root = fileURLToPath(new URL('../../../', import.meta.url)), guide = readFileSync(join(root, 'docs/editable-pages.md'), 'utf8');

/** Every change the guide shows, with the file it names last before it, and the step it is in. The code after “In a new file” is that file. */
const changes = (step: (n: number) => boolean) => guide.split(/^## /m).slice(1).flatMap(part => {
  let file = '', whole = false;
  return !step(parseInt(part)) ? [] : [...part.matchAll(/(new file, )?`([\w./-]+)`:\n|```(diff|ts)\n([\s\S]*?)\n```/g)].flatMap(([, fresh, named, kind, code]) => {
    if (named) { file = named; whole = !!fresh; return []; }
    if (kind === 'ts' && !whole) return [];
    whole = false; return [{ file, lines: code!.split('\n'), fresh: kind === 'ts' }];
  });
});
function follow(at: string, step: (n: number) => boolean): number {
  const all = changes(step), copies = [...guide.matchAll(/^cp (.*) projects\/gallery\/(.*)$/gm)].flatMap(([, files, to]) => files!.split(' ').map(f => [f, to!] as const));
  assert.equal(copies.length, 2); if (step(1)) for (const [from, to] of copies) cpSync(join(root, from), join(at, to, from.split('/').at(-1)!));
  for (const { file, lines, fresh } of all) {
    if (fresh) { writeFileSync(join(at, file), lines.join('\n')); continue; }
    const now = readFileSync(join(at, file), 'utf8'), side = (not: string) => lines.filter(l => l[0] !== not).map(l => l.slice(1)).join('\n');
    assert.equal(now.split(side('+')).length, 2, `${file} has this once:\n${side('+')}`);
    writeFileSync(join(at, file), now.replace(side('+'), () => side('-')));
  }
  return all.length;
}

function example(t: TestContext): string {
  const at = join(mkdtempSync(join(tmpdir(), 'wiblet-editable-')), 'site'); t.after(() => rmSync(join(at, '..'), { recursive: true, force: true }));
  cpSync(join(root, 'projects/gallery'), at, { recursive: true, filter: file => !file.endsWith('/dist') });
  return at;
}

test('the guide’s steps make the example’s front page editable, and visitors get the same pages', async t => {
  const at = example(t), drawn = async () => Object.fromEntries((await publicPages(await sound(at))).map(p => [p.path, p.html])), before = await drawn();
  assert.equal(follow(at, n => n <= 4), 5); assert.deepEqual(await drawn(), before, 'nobody can tell'); assert.ok(guide.includes(editable(await sound(at)).trim()), 'and it finds what the guide says');
  assert.equal(follow(at, n => n === 5), 6); const after = await drawn();
  assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort());
  for (const [path, html] of Object.entries(after)) assert.equal(html.replace('<span>01632 960 077</span> ', ''), before[path], path);
});

test('its last step gives a collection of the admin pages, and the rest stays as it was', async t => {
  const at = example(t); follow(at, n => n <= 5); const drawn = async () => Object.fromEntries((await publicPages(await sound(at))).map(p => [p.path, p.html])), before = await drawn();
  assert.equal(follow(at, n => n === 7), 3); const after = await drawn(), more = Object.keys(after).filter(path => !(path in before)); assert.deepEqual(Object.fromEntries(Object.entries(after).filter(([path]) => path in before)), before);
  assert.ok(more.includes('/work') && more.length > 2, more.join()); assert.match(after['/work']!, /<ul><li><a href="\/work\/[a-z0-9-]+">/); assert.match(after[more.find(p => p !== '/work')!]!, /<h1>[^<]+<\/h1>\s*<p>For <span>Ninefold Yard<\/span><\/p>/);
  assert.match(editable(await sound(at)), /Works \(work\), at \/work\/…/);
});

test('the other code that the guide shows works as it stands', async t => {
  const at = example(t); follow(at, n => n <= 4);
  const shown = [...guide.matchAll(/```ts\n([\s\S]*?)\n```/g)].map(m => m[1]!).filter(code => !code.startsWith('import')), pieces = shown.filter(c => /^(html|menu)/.test(c)), whole = shown.filter(c => !pieces.includes(c));
  assert.deepEqual([pieces.length, whole.length], [2, 4]);
  writeFileSync(join(at, 'template/pages.ts'), `import { css, declare, design, document, html, longText, menu, page, raw, template, text, title, video, when, type Now } from './wiblet.ts';
const team = [{ name: 'Iris' }, { name: 'Oona' }], list = (now: Now) => '<ul>' + Object.keys(now.records).map(id => '<li>' + id + '</li>').join('') + '</ul>';
${whole.join('\n').replace("page('about', '/about', 'About us', html", "page('us', '/us', 'Us', html").replace('export const about = page', 'const us = page')}
const home = page('home', '/', 'Home', ${pieces.find(c => c.startsWith('html'))}), way = ${pieces.find(c => c.startsWith('menu'))};
export const site = declare(home, about, us, loans, way);`);
  assert.match((await sound(at).then(() => '', (e: Error) => e.message)), /has description, and its page is the same without it/, 'a head that was forgotten is found');
  const file = join(at, 'template/site.ts'); writeFileSync(file, readFileSync(file, 'utf8').replace('page(path, title, main)', "page(path, title, main).replace('</title>', () => `</title>${kept ? show(kept, 'head') : ''}`)"));
  const p = await sound(at), front = (await publicPages(p)).find(x => x.path === '/')!.html; assert.match(front, /<ul><li>Fri 11–6<\/li><li>Sat 10–4<\/li><\/ul>\s*<ul><li>Iris<\/li><li>Oona<\/li><\/ul>\s*<h2>Now showing<\/h2>\s*<ul><li>paper-weather/); assert.doesNotMatch(front, /class="note"/);
  const loans = (await publicPages(p)).find(x => x.path === '/loans')!.html; assert.match(loans, /<p><\/p>\s*<div class="film"><iframe title="Round the yard"/, 'no document is there yet, and the film is');
  assert.match(editable(p), /Person 1 name \(person1Name\)/);
});

test('a site that has pages in its code gets them to edit in Wiblet, and visitors see it once they publish', { timeout: 90_000 }, async t => {
  const at = example(t), folders = { delivery: join(at, '../delivery'), builds: join(at, '../designs') }, ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
  const site = await serveSite(join(folders.delivery, 'test'), await freePort()), state = await bare(), on = await run(state, join(root, 'apps/admin/connected/installed.tsx'), { publishing: installedPublishing(folders) });
  t.after(async () => { await on.stop(); await site.stop(); stopDatabase(); });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  const owner = await on.signIn(ada), post = async (path: string, body: object) => (await on.http('POST', path, { cookie: owner, body })).json, release = (name: string, body: object) => post(`/api/release/${name}`, body), front = async () => (await fetch(site.origin)).text();
  await importSite(state.database, at); await openPublishing(state.database, folders, site.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
  const before = await front(); assert.match(before, /<h1>Three rooms round a yard\.<\/h1>/);

  follow(at, n => n <= 5);
  const look = await updateSite(state.database, at, { agreed: undefined, builds: folders.builds }); assert.ok('plan' in look); assert.match(planned(look.plan), /Visitors see no change until someone publishes one/);
  assert.equal((await updateSite(state.database, at, { agreed: look.mark, builds: folders.builds })).status, 'done');
  const { draft } = (await on.http('GET', '/api/entries/home/draft', { cookie: owner })).json; assert.deepEqual([draft.body.page_path, draft.body.lead], ['/', 'Three rooms round a yard.']); assert.equal(await front(), before);

  const saved = await post('/api/entries/home/draft', { draftId: 'home', operationId: randomUUID(), baseRevision: draft.revision, body: { ...draft.body, lead: 'Three rooms, and a fourth.' } }); assert.equal(saved.status, 'saved', JSON.stringify(saved));
  const comparison = await release('compare', { destinationId: 'test' }), { serving, design, differences } = comparison;
  assert.deepEqual(missingParts({ comparison, unsettled: {} }, {}).map(d => d.recordId).sort(), ['home', 'menu_main', 'site_details'], 'whoever ticks the design is offered these');
  const alone = await release('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', design: design.next, changes: [] }); assert.deepEqual([alone.status, alone.removes?.map((r: any) => r.path)], ['changed', ['/']], JSON.stringify(alone));
  const made = await release('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', design: design.next, changes: differences.map((d: any) => ({ recordId: d.recordId, fieldId: d.fieldId, value: d.draft })) }); assert.equal(made.status, 'frozen', JSON.stringify(made));
  const { candidate: c } = await release('candidate', { candidateId: made.candidateId });
  for (const act of ['approve', 'activate']) assert.deepEqual(await release(act, { operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion }), { status: 'applied' }, act);
  assert.equal(await front(), before.replace('Three rooms round a yard.', 'Three rooms, and a fourth.').replace('<footer>', '<footer><span>01632 960 077</span> '));
});
