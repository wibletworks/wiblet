import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { project, remove } from './parts-project.ts';

// A site whose project keeps pages, menus and settings, from its import on, in a real installation.
const work = mkdtempSync(join(tmpdir(), 'wiblet-site-')), entry = join(work, 'main.ts'), folders: string[] = [];
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const version = (given: Parameters<typeof project>[0] = {}) => { const at = project(given); folders.push(at); return at; };
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
let state: Installation, on: Running, owner: string;
const read = async (cookie: string, id: string) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie })).json.draft;

before(async () => {
  state = await bare(); on = await run(state, entry);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada);
});
after(async () => { await on?.stop(); stopDatabase(); for (const at of folders) remove(at); rmSync(work, { recursive: true, force: true }); });

test('an import stores what the project starts its pages, menus and settings with, once', async () => {
  const at = version();
  const both = await Promise.all([importSite(state.database, at), importSite(state.database, at)]);
  assert.deepEqual(both.map(r => r.already).sort(), [false, true]);
  const { kept } = both[0]!.project;
  const { rows } = await on.admin.query('SELECT m.name, d.revision::int, d.body FROM drafts.site_drafts m CROSS JOIN LATERAL drafts.read_draft(m.draft) d ORDER BY 1');
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.name, r.body])), kept, 'as the check drew them');
  assert.ok(rows.every(r => r.revision === 1));
  assert.deepEqual((await read(owner, 'home')).body, kept.home);
});
