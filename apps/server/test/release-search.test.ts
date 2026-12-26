import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Json } from '../../admin/src/contracts.ts';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { checkExport, exportLive } from '../../site/src/export.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// A site whose template has a page for search results, from its import to what visitors find.
const work = mkdtempSync(join(tmpdir(), 'wiblet-searched-')), entry = join(work, 'main.ts'), project = join(work, 'gallery'), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
cpSync(fileURLToPath(new URL('../../../projects/gallery', import.meta.url)), project, { recursive: true });
const change = (file: string, from: string, to: string) => { const at = join(project, 'template', file), was = readFileSync(at, 'utf8'); assert.equal(was.split(from).length, 2, from); writeFileSync(at, was.replace(from, () => to)); };
change('site.ts', "{ path: '/', label: 'Visit' },", "{ path: '/', label: 'Visit' }, { path: '/search', label: 'Search' },");
change('site.ts', "  } else if (path === '/') {", "  } else if (path === '/search') {\n    title = 'Search';\n    main = '<h1>Search</h1><div data-wiblet-results><p>Type a word above.</p></div>';\n  } else if (path === '/') {");
change('components/page.ts', '</nav></header>', '</nav><form action="/search" role="search"><label>Search <input type="search" name="q"></label></form></header>');
const fixtures = JSON.parse(readFileSync(join(project, 'fixtures.json'), 'utf8')), ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
let state: Installation, on: Running, site: Awaited<ReturnType<typeof serveSite>>, owner: string, id = '', managing = false;

const ask = async (name: string, body: object = {}) => { const r = await on.http('POST', `/api/release/${name}`, { cookie: owner, body }); assert.equal(r.status, 200, `${name}: ${r.text}`); return r.json; };
const visit = async (path: string) => { const r = await fetch(new URL(path, site.origin)); return { status: r.status, text: await r.text() }; };
async function save(body: { [fieldId: string]: Json }) {
  const path = `/api/exhibitions/${id}/draft`, now = (await on.http('GET', path, { cookie: owner })).json.draft;
  assert.equal((await on.http('POST', path, { cookie: owner, body: { draftId: now.draftId ?? id, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...body } } })).json.status, 'saved');
}
async function publish(body: { [fieldId: string]: Json }) {
  const { serving } = await ask('compare', { recordId: id, destinationId: 'test' });
  const r = await ask('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', changes: Object.entries(body).filter(([, v]) => v !== null && v !== '').map(([fieldId, value]) => ({ recordId: id, fieldId, value })) });
  assert.equal(r.status, 'frozen', JSON.stringify(r));
  const c: Candidate = (await ask('candidate', { candidateId: r.candidateId })).candidate, intent = () => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
  assert.deepEqual(await ask('approve', intent()), { status: 'applied' }); assert.deepEqual(await ask('activate', intent()), { status: 'applied' });
  await ask('check', { candidateId: c.id, generation: serving.generation + 1 });
  assert.equal((await ask('candidate', { candidateId: c.id })).candidate.activation.check.state, 'matched', 'the results page is checked like any other');
}

before(async () => {
  site = await serveSite(join(folders.delivery, 'test'), await freePort());
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders) }); managing = true;
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada);
  await importSite(state.database, project);
  await openPublishing(state.database, folders, site.origin, 'solo', async () => { throw new Error('nobody else is asked'); });
});
after(async () => { if (managing) await on.stop(); await site?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('visitors find what was approved, and never a draft', async () => {
  assert.match((await visit('/search?q=weather')).text, /Nothing found for “weather”/);
  const body = fixtures['paper-weather'], made = await on.http('POST', '/api/exhibitions', { cookie: owner, body: { title: body.title, operationId: randomUUID() } });
  assert.equal(made.status, 201, made.text); id = made.json.id;
  await save(body); await publish(body);
  const found = await visit('/search?q=wea');
  assert.equal(found.status, 200);
  assert.match(found.text, new RegExp(`<li><a href="/exhibitions/${id}">Paper <mark>weather</mark></a>`)); assert.doesNotMatch(found.text, /Type a word above/);
  assert.match(found.text, /<header>.*<input value="wea" type="search" name="q">.*<\/header><main><h1>Search<\/h1>/, 'in the site’s own page');
  assert.match((await visit('/search?q=calloway')).text, /Paper weather/, 'also by the artist, whose name is on the page');
  await save({ title: 'Canarytitle unapproved' });
  assert.match((await visit('/search?q=canarytitle')).text, /Nothing found/); assert.match((await visit('/search?q=weather')).text, /Paper <mark>weather/);
});

test('it goes on with management stopped', async () => {
  managing = false; await on.stop(); stopDatabase();
  assert.match((await visit('/search?q=weather')).text, /Paper <mark>weather/);
});

test('and can be exported with its search, without the draft', async () => {
  const from = join(folders.delivery, 'test'), to = join(work, 'exported'), { record, digest } = await exportLive(from, to);
  await checkExport(to, digest);
  const texts = record.files.filter(f => /html|json/.test(f.type)).map(f => readFileSync(join(to, 'site', f.file), 'utf8'));
  assert.ok(record.files.some(f => f.path === `/exhibitions/${id}`)); assert.match(readFileSync(join(to, 'site/search/index.html'), 'utf8'), new RegExp(`<details class="results-pages">.*<a href="/exhibitions/${id}">Paper weather</a>`));
  assert.ok(texts.some(t => /"weather"/.test(t))); assert.doesNotMatch(texts.join(), /canarytitle/i);
});
