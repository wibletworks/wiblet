import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { ask, asServer, bring, coded, field, freeze, goes, make, me, on, owner, publish, save, SITE, site, stages, structure, update, visit, work } from './entry-pages-kit.ts';
import { PDF } from './documents-kit.ts';

// A document and a film on a page, from Media and an address to what a visitor gets. Quarry Steps, with an entry and a page of its own that have both.
const CODE = `const forms = collection('form', { label: 'Form', plural: 'Forms' });
export const each = forms.pages('/forms', html\`<h1>\${title}</h1>\${forms.document('sheet', { attributes: 'class="get"' }).unlessEmpty(d => html\`<p>\${d}</p>\`)}<div>\${forms.video('clip')}</div>\`);
export const desk = page('desk', '/desk', 'Desk', html\`<div>\${document('prices')}</div>\${video('tour', { from: 'vimeo', id: '76979871', title: 'Round the yard' })}<i title="\${document('prices')}">\${document('prices').as((d, now) => { const f = now.look('prices', d.file); return typeof f === 'string' ? f : f.about; })}</i>\`);`;
const add = async (name: string, bytes: string) => { const r = await fetch(new URL(`/api/documents?${new URLSearchParams({ name, operationId: randomUUID() })}`, on.origin), { method: 'POST', headers: { cookie: owner, origin: on.origin, 'content-type': 'application/octet-stream' }, body: bytes }); assert.equal(r.status, 201, await r.clone().text()); return (await r.json() as { id: string }).id; };
const remove = async (id: string) => (await on.http('POST', `/api/documents/${id}/remove`, { cookie: owner, body: {} })).json;
const get = (path: string, headers = {}) => fetch(new URL(path, site.origin), { headers }), media = async (id: string) => JSON.parse((await on.admin.query('SELECT b.manifest FROM releases.candidates c JOIN releases.bundles b ON b.hash = c.bundle WHERE c.id = $1', [id])).rows[0].manifest).media.filter((m: any) => m.size !== undefined);
const LATER = `${PDF}\n% later`, hash = sha256(Buffer.from(PDF)), film = { from: 'youtube', id: 'abc_DEF-123', title: 'How a step is cut' };
let prices = '', later = '', name = '', form = '', first = '';

test('an owner adds both fields, and the page’s own come with the code', { timeout: 60_000 }, async () => {
  const made = await structure({ make: 'collection', label: 'Form', plural: 'Forms', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' }); assert.equal(made.collection, 'form');
  assert.equal(await field('form', 'Sheet', { type: 'document' }), 'sheet'); assert.equal(await field('form', 'Clip', { type: 'video' }), 'clip');
  const schema = JSON.parse(await asServer('SELECT read_schema($1, $2)', SITE, me)).collections.find((c: any) => c.id === 'form'); name = schema.nameField;
  assert.deepEqual(schema.fields.slice(1).map((f: any) => [f.id, f.type, f.target]), [['sheet', 'document', undefined], ['clip', 'video', undefined]]);
  const said = await bring(coded(CODE, 'each, desk')); assert.match(said, /a page for each of Forms/);
  const answer = await on.http('GET', '/api/site', { cookie: owner }), drafts = answer.json; assert.equal(answer.status, 200, answer.text); assert.deepEqual(drafts.entries.desk.body.tour, { from: 'vimeo', id: '76979871', title: 'Round the yard' }); assert.equal(drafts.entries.desk.body.prices, null);
});

test('what isn’t one is never stored, and what is unfinished waits in the draft', async () => {
  prices = await add('First name', PDF);
  assert.deepEqual(JSON.parse(await asServer('SELECT name_document($1, $2, $3, 0, $4)', SITE, me, prices, 'Price list')), { status: 'saved', revision: 1 });
  later = await add('Old prices', LATER); form = await make('form', { [name]: 'Loan form' });
  for (const [f, v] of [['clip', 'https://youtu.be/abc_DEF-123'], ['clip', { ...film, id: 'short' }], ['clip', { ...film, from: 'elsewhere' }], ['clip', { ...film, src: 'x' }], ['clip', { ...film, title: 'a\nb' }], ['sheet', 'x'], ['sheet', { file: prices, href: 'x' }], ['sheet', { file: 'nowhere' }]] as const)
    await assert.rejects(save(form, { [f]: v as any }), JSON.stringify(v));
  await save(form, { sheet: { file: prices, words: 'The form' }, clip: { ...film, title: '' } }); await save('desk', { prices: { file: prices } });
  const choices = (await on.http('GET', `/api/entries/${form}/choices/sheet`, { cookie: owner })).json; assert.deepEqual(choices.choices.map((c: any) => [c.label, c.about]), [['Old prices', 'PDF, 1 kB'], ['Price list', 'PDF, 1 kB']]);
  const whole = (await on.http('GET', '/api/site', { cookie: owner })).json; assert.deepEqual([whole.names.sheet, whole.names.prices, whole.files], [{ [prices]: 'Price list' }, { [prices]: 'Price list' }, { [prices]: { type: 'pdf', bytes: PDF.length } }]);
  const no = await freeze('all'); assert.equal(no.status, 'changed'); assert.match(no.message, /Give the film in Clip a title, for people who can’t see it\./);
  await save(form, { clip: film });
});

test('visitors get the link with its size, the file in parts, and a film that asks nobody before it is pressed', async () => {
  const c = await publish(); first = c.id;
  assert.deepEqual(await media(c.id), [{ path: `/files/${hash}/Price-list.pdf`, type: 'application/pdf', file: hash, size: PDF.length, name: 'Price list' }]);
  assert.deepEqual((await on.admin.query('SELECT hash, size::int FROM releases.large_files')).rows, [{ hash, size: PDF.length }]); assert.equal((await on.admin.query('SELECT count(*)::int AS n FROM releases.files WHERE hash = $1', [hash])).rows[0].n, 0, 'the bytes stay out of the database');
  const page = String(await visit('/forms/loan-form')), link = `/files/${hash}/Price-list.pdf`;
  assert.ok(page.includes(`<p><a href="${link}" class="get">The form (PDF, 1 kB)</a></p>`), page); assert.match(page, /<div><iframe title="How a step is cut"/);
  const desk = String(await visit('/desk')); assert.ok(desk.includes(`<div><a href="${link}">Price list (PDF, 1 kB)</a></div>`), desk); assert.match(desk, /<span style="display:block"><iframe title="Round the yard"[^>]*srcdoc="[^"]*player\.vimeo\.com\/video\/76979871/); assert.ok(desk.includes('<i title="Price list">PDF, 1 kB</i>'), desk);
  const policy = async (path: string) => /frame-src[^;]*/.exec((await get(path)).headers.get('content-security-policy') ?? '')?.[0] ?? null;
  assert.equal(await policy('/desk'), 'frame-src https://player.vimeo.com'); assert.equal(await policy('/forms/loan-form'), 'frame-src https://www.youtube-nocookie.com'); assert.equal(await policy('/'), null, 'and no other page allows one');
  const file = await get(link, { range: 'bytes=0-7' }); assert.deepEqual([file.status, await file.text(), file.headers.get('content-disposition')], [206, '%PDF-1.4', `inline; filename="Price list.pdf"; filename*=UTF-8''Price%20list.pdf`]);
  const seen = await ask('candidate', { candidateId: c.id }); assert.equal(seen.candidate.names.sheet[prices], 'Price list'); assert.deepEqual(seen.candidate.findings, []);
  await on.http('POST', '/api/release/check', { cookie: owner, body: { candidateId: c.id, generation: 1 } });
  assert.equal((await on.admin.query('SELECT check_state FROM releases.activations ORDER BY generation DESC LIMIT 1')).rows[0].check_state, 'matched', 'the site has it');
});

test('an update compares the same film frames and document links that visitors get', async () => {
  const at = coded(CODE, 'each, desk'), template = join(at, 'template');
  const served = await Promise.all(['/desk', '/forms/loan-form'].map(path => visit(path)));
  // Use the documented direct call. Change only pages whose entire main section
  // matches the visitor’s, including the document address, size and film frame.
  const helper = join(template, 'wiblet.ts'), site = join(template, 'site.ts');
  writeFileSync(helper, readFileSync(helper, 'utf8').replace('look.film?.(value)', 'look.film(value)'));
  const comparison = async () => {
    const result = await update(at);
    assert.ok('plan' in result, result.status);
    return result.plan.says.find(s => s.about === 'Pages')!.lines.join(' ');
  };
  assert.match(await comparison(), /Every page looks the same as before/);
  writeFileSync(site, readFileSync(site, 'utf8').replace('  return { html:', () =>
    `  if (typeof request.look('prices', ${JSON.stringify(later)}) !== 'string') throw Error('Unused document exposed');
  if (${JSON.stringify(served)}.includes(main.replace(/ data-wb-(occurrence|part)="[^"]*"/g, ''))) main += '<p>New</p>';\n  return { html:`));
  const pages = await comparison();
  assert.match(pages, /Different, with the same content:/);
  assert.ok(pages.includes('/desk') && pages.includes('/forms/loan-form'), pages);
});

test('one that a draft uses stays, and one that only a release has can go and come back with it', async () => {
  assert.equal((await remove(prices)).status, 'used');
  await save(form, { sheet: { file: later } }); await save('desk', { prices: null }); const c = await publish(); assert.deepEqual((await media(c.id)).map((m: any) => m.name), ['Old prices']);
  assert.equal((await remove(prices)).status, 'removed'); await assert.rejects(save(form, { sheet: { file: prices } })); assert.equal((await get(`/files/${hash}/Price-list.pdf`)).status, 404);
  // Nobody may choose it again. A release that has it still can go back.
  const [{ release }] = (await on.admin.query('SELECT release FROM releases.activations WHERE candidate = $1', [first])).rows, back = await ask('restore', { operationId: randomUUID(), destinationId: 'test', releaseId: release, part: 'all', expectedGeneration: c.base.generation + 1, note: '', removes: [] });
  assert.equal(back.status, 'frozen', JSON.stringify(back)); await goes(back.candidateId); assert.equal(await (await get(`/files/${hash}/Price-list.pdf`)).text(), PDF);
  await publish();
});

test('a lost file stops a copy with its name, and another stage gets the files with the pages', async () => {
  const lost = await add('Lost', `${PDF}\n% lost`), at = sha256(Buffer.from(`${PDF}\n% lost`)); await save('desk', { prices: { file: lost } });
  const waits = await freeze([['desk', 'prices', { file: lost }]]); assert.equal(waits.status, 'frozen', JSON.stringify(waits)); rmSync(join(work, 'media', at.slice(0, 2), at));
  const { candidate: c } = await ask('candidate', { candidateId: waits.candidateId }), intent = () => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
  assert.deepEqual(await ask('approve', intent()), { status: 'applied' }); const no = await ask('activate', intent()); assert.equal(no.status, 'changed'); assert.match(no.message, /A document in this copy can’t be read on the server/);
  const again = await freeze([['desk', 'prices', { file: lost }]]); assert.match(again.message, /The file of Lost can’t be read on this server/);
  assert.equal(await add('Lost', `${PDF}\n% lost`) !== lost, true); assert.deepEqual(await ask('activate', intent()), { status: 'applied' }, 'the same file again mends it'); assert.match(String(await visit('/desk')), /Lost \(PDF, 1 kB\)/);
  const s = await stages();
  try { await s.across(); assert.match(String(await s.there('/forms/loan-form')), /Old-prices\.pdf/); } finally { await s.stop(); }
});
