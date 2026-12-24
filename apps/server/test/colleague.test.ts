import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addColleague } from '../src/colleague.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { COLLEAGUE, colleagueLogin } from '../src/local.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

const work = mkdtempSync(join(tmpdir(), 'wiblet-colleague-')), entry = join(work, 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = colleagueLogin(work), SITE = 'ninefold-yard';
let state: Installation, on: Running, owner: string, cookie: string;
before(async () => {
  state = await bare(); on = await run(state, entry);
  await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } });
  await importSite(state.database, fileURLToPath(new URL('../../../projects/gallery', import.meta.url)));
  owner = await on.signIn(ada);
});
after(async () => { await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });
const create = async (who: string, title: string): Promise<string> => (await on.http('POST', '/api/exhibitions', { cookie: who, body: { title, operationId: title } })).json.id;
const titles = async (who: string) => (await on.http('GET', '/api/exhibitions', { cookie: who })).json.entries.map((e: any) => e.title);

test('a second person can edit what the owner has made, with everything it can name', async () => {
  const id = await create(owner, 'Salt paper');
  assert.equal(await addColleague(state.database, state.secret, SITE, kit), 1);
  cookie = await on.signIn(kit);
  const at = `/api/exhibitions/${id}`, { draft } = (await on.http('GET', `${at}/draft`, { cookie })).json;
  assert.deepEqual([draft.readOnly, draft.body.title], [[], 'Salt paper']);
  const choices = await on.http('GET', `${at}/choices/cover`, { cookie });
  assert.equal(choices.json.choices.length, 3);
  assert.equal((await on.http('POST', `${at}/draft`, { cookie, body: { draftId: id, operationId: 'a', baseRevision: 1, body: { ...draft.body, artist: 'tomas-reve', room: 'Rope room' } } })).json.status, 'saved');
  assert.equal((await on.http('GET', `${at}/draft`, { cookie: owner })).json.draft.body.room, 'Rope room', 'the owner sees it');
});

test('they own nothing, and get newer exhibitions only when asked again', async () => {
  const mine = (await on.http('GET', '/api/installation', { cookie })).json;
  assert.deepEqual([mine.owner, mine.exhibitions], [false, undefined]);
  await create(owner, 'Rope and tar'); await create(cookie, 'Kit’s own');
  assert.deepEqual(await titles(cookie), ['Kit’s own', 'Salt paper']); assert.deepEqual(await titles(owner), ['Rope and tar', 'Salt paper']);
  assert.equal(await addColleague(state.database, state.secret, SITE, kit), 3);
  assert.deepEqual(await titles(cookie), ['Kit’s own', 'Rope and tar', 'Salt paper']);
  assert.equal((await on.admin.query('SELECT count(*)::int AS n FROM identity."user"')).rows[0].n, 2);
});

test('their sign-in is in a private file', () => {
  assert.equal(statSync(join(work, COLLEAGUE)).mode & 0o777, 0o600);
  assert.deepEqual(colleagueLogin(work), kit);
});
