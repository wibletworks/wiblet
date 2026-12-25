import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Json } from '../../admin/src/contracts.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { planned, updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { project, remove } from './parts-project.ts';
import { reactSite } from './react-project.ts';

// A site that was imported in the plain way, used, and then written in React: docs/react-pages.md.
const work = mkdtempSync(join(tmpdir(), 'wiblet-react-')), entry = join(work, 'main.ts'), delivery = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, folders: string[] = [];
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
let state: Installation, on: Running, visitors: Awaited<ReturnType<typeof serveSite>>, owner: string;
const old = (): string => { const at = project({ change: m => { m.parts.menus.pop(); } }); folders.push(at); return at; };

const own = (...how: Parameters<typeof reactSite>): string => { const at = reactSite(...how); folders.push(at); return at; };
const update = (at: string, agreed?: string) => updateSite(state.database, at, { agreed, builds: delivery.builds });
async function bring(at: string): Promise<string> { const r = await update(at); assert.ok('plan' in r, r.status); assert.equal((await update(at, r.mark)).status, 'done'); return planned(r.plan); }
const read = async (id: string) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie: owner })).json.draft;
const save = async (id: string, change: { [fieldId: string]: Json }) => { const now = await read(id), r = await on.http('POST', `/api/entries/${id}/draft`, { cookie: owner, body: { draftId: id, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } }); assert.equal(r.json.status, 'saved', r.text); };
const drafts = async () => (await on.admin.query('SELECT m.name, d.revision::int, d.body FROM drafts.site_drafts m CROSS JOIN LATERAL drafts.read_draft(m.draft) d ORDER BY 1')).rows;
const ask = async (name: string, body: object) => (await on.http('POST', `/api/release/${name}`, { cookie: owner, body })).json;
const front = async () => (await fetch(visitors.origin)).text();
async function publish(): Promise<string> {
  const { serving, design, differences } = await ask('compare', { destinationId: 'test' }).then(r => { assert.ok(r.serving, JSON.stringify(r)); return r; });
  const made = await ask('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', ...(design?.next ? { design: design.next } : {}), changes: differences.map((d: any) => ({ recordId: d.recordId, fieldId: d.fieldId, value: d.draft })) }); assert.equal(made.status, 'frozen', JSON.stringify(made));
  const { candidate: c } = await ask('candidate', { candidateId: made.candidateId });
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(act, { operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion }), { status: 'applied' }, act);
  return c.id;
}

before(async () => {
  visitors = await serveSite(join(delivery.delivery, 'test'), await freePort()); state = await bare(); on = await run(state, entry, { publishing: installedPublishing(delivery) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201); owner = await on.signIn(ada);
  const at = old(); await importSite(state.database, at); await openPublishing(state.database, delivery, visitors.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
});
after(async () => { await on?.stop(); await visitors?.stop(); stopDatabase(); for (const at of folders) remove(at); rmSync(work, { recursive: true, force: true }); });

test('a site moves to React with every word kept, and visitors see nothing until it is published', { timeout: 60_000 }, async () => {
  const dusk = (await on.http('POST', '/api/exhibitions', { cookie: owner, body: { title: 'Dusk', operationId: 'dusk' } })).json.id as string; await save(dusk, { starts: '2027-02-01' });
  await save('home', { lead: 'Bring two coats.' }); await save('about', { words: 'Ours.', page_path: '/us' }); await save('site_details', { phone: '99' }); await publish();
  const before = await drafts(), seen = await front(), text = await bring(own());
  assert.match(seen, /Bring two coats/); assert.deepEqual(await drafts(), before, 'no draft has another word or another edit'); assert.equal(await front(), seen);
  assert.doesNotMatch(text, /Pages people edit|Menus|Site details|Gone|New/, 'there is nothing to say of the fields'); assert.match(text, /Different, with the same content: \/, \/us and \/walks\/<Dusk>\./);
  assert.equal((await update(own())).status, 'already');
  await publish(); const now = await front();
  assert.match(now, /<p class="lead">Bring two coats\.<\/p>/); assert.match(now, /<img [^>]*src="\/[^"]+"[^>]*alt="A paper lamp"/, 'the picture is a file of the site'); assert.doesNotMatch(now, /data:|data-wb|<script/);
  assert.ok(now.includes(`<li><a href="/walks/${dusk}">Dusk</a></li>`), now); assert.match(await (await fetch(`${visitors.origin}/walks/${dusk}`)).text(), /<h1>Dusk<\/h1><p>From <span>2027-02-01<\/span><\/p>/);
  assert.match(await (await fetch(`${visitors.origin}/nowhere`)).text(), /There is nothing here/);
});

test('the editor’s pages are drawn from the same code, with the marks', async () => {
  await save('home', { lead: 'Not published.' });
  // The admin loads this module and draws with it at every letter.
  const { digest } = (await on.admin.query('SELECT digest FROM installation.sites')).rows[0];
  const { text } = await on.http('GET', `/workbench/site/${digest}.js`, { cookie: owner }), { render } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
  const { html, occurrences } = render({ path: '/', records: {}, purpose: 'preview', look: () => '', page: { id: 'home', path: '/', title: 'Tonight', template: 'front', values: { lead: 'Not published.' } }, site: { pages: {}, menus: {}, details: {}, design: {} } });
  assert.match(html, /<p class="lead" data-wb-occurrence="lead:home">Not published\.<\/p>/); assert.ok(occurrences.length); assert.doesNotMatch(await front(), /Not published/);
});

test('an earlier release still draws after the site changed again', async () => {
  const seen = await front(); await bring(own([["<h1>{title}</h1>\n    {lead.filled", "<h1>{title}</h1><p>{text('hint', 'Lamps are by the gate.')}</p>\n    {lead.filled"]]));
  assert.equal(await front(), seen); assert.equal((await read('home')).body.hint, 'Lamps are by the gate.');
  await publish(); assert.match(await front(), /<p>Lamps are by the gate\.<\/p>/);
});
