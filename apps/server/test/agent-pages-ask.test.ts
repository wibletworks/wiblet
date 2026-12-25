import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AT_A_TIME, codePages, type PageProducer } from '../src/agent-pages.ts';

// The list of code pages with a made-up database: what it asks, and what it makes of each answer. test/agent-pages.test.ts has it with a real one.
type Ask = Parameters<PageProducer>[0];
const REFUSED = { status: 'denied', next: 'Words of the database.' } as const;
const kinds = { shows: { main: true, part: false, name: 'title', entries: { dusk: { title: 'Dusk' }, tide: { title: 'Tide' } } }, site_pages: { main: false, part: true, name: 'page_title', entries: {} }, artists: { main: false, part: false, name: 'name', entries: {} } };
/** Answers the questions in turn, and keeps them. */
function made(...answers: object[]) {
  const asked: [boolean, string, string[]][] = [];
  const ask = (async (ok: boolean, statement: string, values: string[]) => { asked.push([ok, statement, values]); return ok ? answers[asked.length - 1] : { status: 'invalid', next: 'Words of the database.' }; }) as Ask;
  return { asked, ask };
}
const site = (pages: string) => [{ status: 'ok', installed: true, kinds }, { status: 'ok', parts: null, template: `const pages = records => { ${pages} };\nexport { pages };\nexport const render = () => ({ html: '' });` }];
const list = async (pages: string, sent: unknown = {}) => codePages(made(...site(pages)).ask, 'example', 'agent-1', sent);

test('only addresses and names come out, in order', async () => {
  const { ask, asked } = made(...site("return [{ path: '/z', label: 'Last', source: '/srv/secret.ts', password: 'x' }, { path: '/shows/dusk', label: 'Dusk' }, { path: '/', label: 'Front' }];"));
  assert.deepEqual(await codePages(ask, 'example', 'agent-1', {}), { status: 'ok', pages: [{ path: '/', name: 'Front' }, { path: '/z', name: 'Last' }], more: false });
  assert.deepEqual(asked.map(([ok, , values]) => [ok, values]), [[true, ['example', 'agent-1']], [true, ['example']]]);
});

test('a refusal passes as it came, and then nothing more is asked', async () => {
  const no = made(REFUSED); assert.deepEqual(await codePages(no.ask, 'example', 'agent-1', {}), REFUSED); assert.equal(no.asked.length, 1);
  for (const sent of [null, [], 'text', { stage: 'production' }, { after: 7 }]) { const { ask, asked } = made(); assert.equal((await codePages(ask, 'example', 'agent-1', sent)).status, 'invalid'); assert.equal(asked.length, 1); assert.equal(asked[0]![0], false); }
  const none = made({ status: 'ok', installed: false, kinds: {} }); assert.equal((await codePages(none.ask, 'example', 'agent-1', {})).status, 'stopped'); assert.equal(none.asked.length, 1);
  await assert.rejects(codePages((async () => { throw new Error('gone'); }) as Ask, 'example', 'agent-1', {}), /gone/);
});

test('what goes wrong in the code is never told, and never passes for an empty list', async () => {
  const said = await Promise.resolve(list("throw new Error('Private words in /srv/secret/site.ts');")); assert.equal(said.status, 'stopped'); assert.doesNotMatch(JSON.stringify(said), /Private|secret|\.ts/);
  for (const pages of ['return null;', 'return 7;', "return [{ path: '/ok', label: 'x' }, { path: 'C:/site.ts', label: 'x' }];", "return [{ path: '//example.test', label: 'x' }];"]) assert.deepEqual(await list(pages), said, pages);
  assert.deepEqual(await list('return [];'), { status: 'ok', pages: [], more: false });
});

test('a long list goes on from the last address, and has no total', async () => {
  const pages = "return Array.from({ length: 250 }, (_, i) => ({ path: '/p/' + String(i).padStart(3, '0'), label: 'Page ' + i }));", seen: string[] = []; let after: string | undefined, rounds = 0;
  do { const said = await list(pages, after === undefined ? {} : { after }); assert.ok(said.status === 'ok'); assert.ok(said.pages.length <= AT_A_TIME); assert.doesNotMatch(Object.keys(said).join(), /total|count/); seen.push(...said.pages.map(p => p.path)); after = said.after; assert.equal(said.more, after !== undefined); rounds++; } while (after !== undefined);
  assert.deepEqual([rounds, seen.length, new Set(seen).size], [3, 250, 250]);
});
