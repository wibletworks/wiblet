import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keepInstallation, newClaimCode } from '../src/installation.ts';
import { bare, run, stopDatabase } from './installation-kit.ts';

const work = mkdtempSync(join(tmpdir(), 'wiblet-words-')), site = join(work, 'site');
after(() => { stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('the commands call a site’s entries what the site calls them', { timeout: 60_000 }, async () => {
  const state = await bare(), entry = join(work, 'main.ts'); writeFileSync(entry, '');
  const on = await run(state, entry);
  try { assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' } })).status, 201); } finally { await on.stop(); }
  keepInstallation(work, state);
  const wiblet = (...args: string[]) => new Promise<string>((ok, no) => {
    execFile(process.execPath, [fileURLToPath(new URL('../src/wiblet.ts', import.meta.url)), ...args], { env: { ...process.env, WIBLET_PRIVATE: work } }, (error, out, err) => error ? no(new Error(err)) : ok(out));
  });
  cpSync(fileURLToPath(new URL('../../../projects/gallery', import.meta.url)), site, { recursive: true });
  const at = join(site, 'wiblet.json'), manifest = JSON.parse(readFileSync(at, 'utf8'));
  writeFileSync(at, JSON.stringify({ ...manifest, schema: { ...manifest.schema, label: 'Opera', plural: 'Operas' } }));

  const said = [await wiblet('import', site), await wiblet('publishing'), await wiblet('add-colleague')];
  assert.match(said[0]!, /^Ninefold Yard is imported: 7 fields, 3 pictures and what its fields can choose from: artists \(3\)\.\nIt has no operas yet, because fixtures aren’t imported\. The owner can create the first opera at /);
  assert.match(said[1]!, /What people edit, such as operas, is only there once it is published/); assert.match(said[2]!, /can create operas\./);
  assert.doesNotMatch(said.join(), /exhibition/i);
});
