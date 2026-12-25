import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// The way docs/react-pages.md goes, from a copy of the starter to a page that visitors get.
const work = mkdtempSync(join(tmpdir(), 'wiblet-start-')), at = join(work, 'lighthouse'), entry = join(work, 'main.ts'), delivery = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
let state: Installation, on: Running, visitors: Awaited<ReturnType<typeof serveSite>>, owner: string;
const change = (file: string, from: string, to: string) => { const was = readFileSync(join(at, file), 'utf8'); assert.ok(was.includes(from), from); writeFileSync(join(at, file), was.replace(from, () => to)); };
const save = async (id: string, change: { [fieldId: string]: string }) => {
  const now = (await on.http('GET', `/api/entries/${id}/draft`, { cookie: owner })).json.draft;
  const r = await on.http('POST', `/api/entries/${id}/draft`, { cookie: owner, body: { draftId: id, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } }); assert.equal(r.json.status, 'saved', JSON.stringify(r.json));
};
const ask = async (name: string, body: object) => (await on.http('POST', `/api/release/${name}`, { cookie: owner, body })).json;
const page = async (path = '/') => (await fetch(`${visitors.origin}${path}`)).text();
async function publish(): Promise<void> {
  const { serving, design, differences } = await ask('compare', { destinationId: 'test' });
  const made = await ask('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', ...(design?.next ? { design: design.next } : {}), changes: differences.map((d: any) => ({ recordId: d.recordId, fieldId: d.fieldId, value: d.draft })) });
  assert.ok(made.candidateId, JSON.stringify(made)); const { candidate: c } = await ask('candidate', { candidateId: made.candidateId });
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(act, { operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion }), { status: 'applied' });
}

before(async () => {
  cpSync(fileURLToPath(new URL('../../../starter/site', import.meta.url)), at, { recursive: true });
  visitors = await serveSite(join(delivery.delivery, 'test'), await freePort()); state = await bare(); on = await run(state, entry, { publishing: installedPublishing(delivery) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201); owner = await on.signIn(ada);
});
after(async () => { await on?.stop(); await visitors?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('a copy of the starter is imported, edited, published and changed later, with every word kept', { timeout: 60_000 }, async () => {
  change('wiblet.json', '"my-site"', '"lighthouse"'); assert.equal((await importSite(state.database, at)).already, false);
  await openPublishing(state.database, delivery, visitors.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
  await save('home', { lead: 'Bring an apron.' }); const { id } = (await on.http('POST', '/api/exhibitions', { cookie: owner, body: { title: 'Glaze day', operationId: 'glaze' } })).json; await save(id, { day: '2027-05-08' });
  await publish(); const first = await page();
  assert.match(first, /<h1>Make something under a tin roof<\/h1><p class="lead">Bring an apron\.<\/p>/); assert.match(first, new RegExp(`<a href="/workshops/${id}">Glaze day</a> <span>8 May 2027</span>`)); assert.doesNotMatch(first, /data-wb|Nothing is planned/);
  assert.match(await page(`/workshops/${id}`), /<h1>Glaze day<\/h1><p class="lead">8 May 2027<\/p><\/article>/); assert.match(await page('/nowhere'), /There is no page here/);

  // A developer adds a field, and an editor's words stay.
  change('template/pages/home.tsx', '{photo}', "{photo}<p>{text('note', 'Coffee is free.')}</p>"); change('template/pages/home.tsx', 'Pottery, chairs', 'Other words, chairs');
  const said = await updateSite(state.database, at, { builds: delivery.builds }); assert.ok('plan' in said); assert.equal((await updateSite(state.database, at, { agreed: said.mark, builds: delivery.builds })).status, 'done');
  assert.doesNotMatch(await page(), /Coffee/, 'nothing changes for visitors until it is published'); await publish();
  const second = await page(); assert.match(second, /<p>Coffee is free\.<\/p>/); assert.match(second, /Bring an apron\./); assert.doesNotMatch(second, /Other words/);
});
