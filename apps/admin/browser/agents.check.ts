import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { moved } from './still.ts';

/**
 * TRANSPORT DOUBLE. These checks cover what the agents screen asks, says and forgets. Its server is a stand-in in this file, so
 * nothing below is evidence about who may issue, end or read. apps/server/browser/agents.check.ts uses the real one.
 */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const jo = { id: 'u-jo', name: 'Jo Example', email: 'jo@example.test' }, TOKEN = `wiblet_agent_${'Ab3_-'.repeat(9).slice(0, 43)}`;
const tomorrow = '2027-01-02T10:00:00Z', later = '2027-01-31T10:00:00Z';
type Says = number | 'lost' | 'done, then lost';
let browser: any, url = '', stop = () => {}, putAway = '', who: typeof jo | null, owner: boolean, agents: any[], did: any[], collections: any[], many: any[], posts: { path: string; body: any }[], says: { [path: string]: Says }, held: Promise<void> | null, made: Set<string>, capabilities: object | undefined;

before(async () => {
  const out = await build({ entryPoints: [fileURLToPath(new URL('agents-page.tsx', import.meta.url))], bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const send = (value: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value)); };
    const ext = /\.(js|css)$/.exec(req.url!)?.[0];
    if (ext) return void res.writeHead(200, { 'content-type': ext === '.js' ? 'text/javascript' : 'text/css' }).end(out.outputFiles.find(f => f.path.endsWith(ext))!.contents);
    if (req.url === '/') return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><html lang="en"><title>Agents</title><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/connected.css"><link rel="stylesheet" href="/a.css"><link rel="icon" href="data:,"><div id="root"></div><script type="module" src="/a.js"></script></html>');
    let text = ''; for await (const c of req) text += c;
    const { pathname: path, searchParams } = new URL(req.url!, 'http://stand-in'), body = text ? JSON.parse(text) : undefined;
    if (path === '/api/auth/get-session') return send(who && { session: {}, user: who });
    if (!who) return send({}, 401);
    if (req.method === 'POST') { posts.push({ path, body }); await held; }
    const now = says[`${req.method} ${path}`] ?? says[path];
    if (typeof now === 'number') return send({}, now);
    if (now === 'lost') return void res.destroy();
    const reply = (value: unknown, status?: number) => now ? void res.destroy() : send(value, status);
    const longer = /^\/api\/agents\/([\w-]+)\/renew$/.exec(path)?.[1];
    if (longer) { agents.find(a => a.id === longer).expiresAt = later; return reply({ status: 'renewed', expiresAt: later }); }
    const ending = /^\/api\/agents\/([\w-]+)\/end$/.exec(path)?.[1];
    if (ending) { agents.find(a => a.id === ending).ended = true; did.unshift({ id: `9-${did.length}`, at: tomorrow, what: 'ended', person: jo, agent: { id: ending, client: 'Example agent' } }); return reply({ status: 'ended' }); }
    if (path === '/api/agents' && req.method === 'POST') {
      if (made.has(body.operationId)) return reply({}, 409);
      made.add(body.operationId); if (body.preset ? 'reach' in body || !capabilities : !body.reach || body.hours === 'never' && !capabilities) return reply({}, 422);
      const expiresAt = body.hours === 'never' ? 'never' : tomorrow;
      if (body.preset) { agents.unshift({ ...one, id: `a-${agents.length + 1}`, client: body.client, preset: body.preset, expiresAt, reach: { ...NONE, whole: true, saves: true, adds: true, private: true, activity: true } }); return reply({ id: agents[0].id, token: TOKEN, expiresAt }, 201); }
      agents.unshift({ ...one, expiresAt, id: `a-${agents.length + 1}`, client: body.client, reach: { ...body.reach, entries: body.reach.entries.map((id: string) => ({ id, title: 'Tides' })) }, lent: [], choices: [] }); return reply({ id: agents[0].id, token: TOKEN, expiresAt }, 201);
    }
    switch (path) {
      case '/api/agents': return send({ owner, agents, ...(capabilities && { site: 'example', capabilities }) });
      case '/api/exhibitions': return send({ entries: [{ id: 'tides', title: 'Tides' }, { id: 'banks', title: 'Banks' }, ...many] });
      case '/api/schema': return send({ mayChange: true, mark: 'm', collections: collections.filter((c: any) => c.id !== putAway), ...(putAway ? { away: collections.filter((c: any) => c.id === putAway).map((c: any) => ({ ...c, at: '2027-01-04T09:30:00Z', entries: 2 })) } : {}) });
      case '/api/collections/artists/entries': return send({ entries: [{ id: 'iris', title: 'Iris Calloway' }, { id: 'nameless', title: '' }] });
      case '/api/collections/lenders/entries': return send({ entries: [{ id: 'ulla', title: 'Ulla Private' }] });
      case '/api/agents/activity': if (!owner) return send({ status: 'denied' }); { const by = searchParams.get('by')!, older = did.filter(a => (!by || (by === 'agents' ? a.agent : a.agent?.id === by)) && (!searchParams.get('before') || a.id < searchParams.get('before')!)); return send({ status: 'ok', activity: older.slice(0, 100), more: older.length > 100 }); }
      default: return send({ status: 'denied' });
    }
  };
  const server = createServer((req, res) => { answer(req, res).catch(() => res.destroy()); });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  stop = () => { server.closeAllConnections(); server.close(); };
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); stop(); });
const NONE = { whole: false, collections: [], entries: [], saves: false, adds: false, private: false };
const one = { id: 'a-1', client: 'Example agent', yours: true, by: 'Jo Example', reach: { ...NONE, whole: true, saves: true } as any, lent: [] as any[], choices: [] as string[], expiresAt: tomorrow, ended: false };
/** From before an owner could say how far one goes. */
const lent = { ...one, id: 'a-0', client: 'Old agent', reach: undefined, lent: [{ draftId: 'tides', fields: ['title', 'artist'] }], choices: ['Sam Ray'] };
const field = (id: string, label: string, more = {}) => ({ id, label, type: 'text', owner: 'project', shared: true, ...more });
const COLLECTIONS = [{ id: 'exhibition', label: 'Exhibition', plural: 'Exhibitions', main: true, mayAdd: true, nameField: 'title', seenBy: 'everyone', fields: [field('title', 'Title'), field('artist', 'Artist', { type: 'choice', target: 'artists' }), field('fee', 'Fee', { shared: false })] },
  { id: 'artists', label: 'Artist', plural: 'Artists', mayAdd: true, nameField: 'name', seenBy: 'everyone', fields: [field('name', 'Name')] },
  { id: 'lenders', label: 'Lender', plural: 'Lenders', mayAdd: true, nameField: 'who', seenBy: 'owners', fields: [field('who', 'Who')] }];
beforeEach(() => { putAway = ''; who = jo; owner = true; agents = [{ ...one }]; did = []; collections = COLLECTIONS; many = []; posts = []; says = {}; held = null; made = new Set(); capabilities = undefined; });

async function open(size = { width: 1280, height: 900 }, more: object = {}) {
  const context = await browser.newContext({ viewport: size, ...more }), page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url); await page.getByRole('heading', { name: 'Agents', exact: true }).waitFor();
  const now = page.getByRole('region', { name: 'Agents with access' }), form = page.getByRole('dialog', { name: 'Let an agent in' }), log = page.getByRole('region', { name: 'Who did what' }), token = page.getByRole('dialog', { name: /^The token for/ }), sure = page.getByRole('dialog', { name: /^End / }), longer = page.getByRole('dialog', { name: /^More time/ });
  const ask = () => page.getByRole('button', { name: 'Let an agent in', exact: true }).click();
  const fill = async (name = 'Label writer') => { if (!await form.count()) await ask(); await form.getByLabel('Name of the agent').fill(name); };
  const make = () => form.getByRole('button', { name: 'Make its token' }).click();
  return { page, context, now, form, log, token, sure, longer, ask, fill, make, errors, text: (): Promise<string> => page.locator('body').innerText(), close: () => context.close() };
}
/** What it can do, from the words at the foot. They all go on with where the token works and for how long. */
const said = async (sum: any) => { const [can, ...rest] = (await sum.innerText()).split(` Its token works at ${new URL(url).host} for 24 hours.`); assert.deepEqual(rest, ['']); return can; };
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };

test('an owner lets an agent in by keyboard, and its token is shown once', async () => {
  const { page, context, form, token, now, errors, close } = await open(undefined, { permissions: ['clipboard-read', 'clipboard-write'] }), key = (k: string) => page.keyboard.press(k);
  await page.getByRole('button', { name: 'Let an agent in', exact: true }).focus(); await key('Enter'); await form.waitFor();
  await page.keyboard.type('Label writer'); await key('Tab');
  await form.getByText('It can read and change everything on this site except what only owners see, as drafts. It can’t publish.').waitFor();
  await key('ArrowDown'); await form.getByText('Tick what it may work on.').waitFor(); // Only some of it.
  await key('Tab'); await page.keyboard.type('tid'); await form.getByLabel('Tides').waitFor(); assert.equal(await form.getByLabel('Banks').count(), 0);
  await key('Tab'); await key('Space'); assert.equal(await form.getByLabel('Tides').isChecked(), true);
  await form.getByText('It can read and change “Tides” except what only owners see, as drafts. It also sees what artists are called, to link to them. It can’t publish.').waitFor();
  await key('Tab'); await key('Tab'); await key('Space'); assert.equal(await form.getByLabel('Also what only owners see').isChecked(), true, 'past adding, which one entry can’t have');
  await key('Tab'); await page.keyboard.type('8'); await key('Tab'); await key('Tab'); await key('Enter');
  await token.waitFor();
  const { operationId } = posts[0]!.body; assert.match(operationId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(posts, [{ path: '/api/agents', body: { operationId, client: 'Label writer', reach: { whole: false, collections: [], entries: ['tides'], saves: true, adds: false, private: true }, hours: 8 } }]);
  assert.equal(await token.evaluate((e: any) => e.contains(document.activeElement)), true, 'the keyboard is with it');
  await key('Escape'); assert.equal(await token.count(), 1, 'Escape would lose it for good');
  await token.getByText('It is shown once.').waitFor();
  await token.getByText(/any program that has it can read and change “Tides” and what only owners see, as drafts/).waitFor();
  assert.equal(await form.count(), 0, 'one at a time, so a second can’t push the first away');
  await token.getByRole('button', { name: 'Copy token' }).focus(); await key('Enter'); await token.getByText('Token copied.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), TOKEN);
  await token.getByRole('button', { name: 'Copy for Claude Code' }).click(); await token.getByText('Command for Claude Code copied.').waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^claude mcp add --scope user wiblet --env WIBLET_AGENT_PORT=\d+ /);
  await token.getByRole('button', { name: 'Copy request' }).click(); await token.getByText('Request copied.').waitFor();
  await token.getByText('For another program').click(); await token.getByRole('button', { name: 'Copy settings' }).click(); await token.getByText('Settings copied.').waitFor();
  const settings = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(!settings.includes(TOKEN)); assert.equal(JSON.parse(settings).mcpServers.wiblet.env.WIBLET_AGENT_PORT, new URL(url).port);
  await shot(page, 'agents-token');
  await now.getByText('Label writer').waitFor();
  await token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click(); await token.waitFor({ state: 'detached' });
  const left = await page.evaluate(() => document.documentElement.outerHTML + JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, history.state]));
  assert.ok(!left.includes(TOKEN), 'nowhere on the page, in storage or in the address');
  await page.reload(); await now.getByText('Label writer').waitFor();
  assert.ok(!(await page.content()).includes(TOKEN));
  assert.deepEqual([posts.length, errors, (await context.cookies()).length], [1, [], 0]);
  await close();
});

test('the steps say when the agent has connected, and only once the server has seen it', async () => {
  const { page, token, fill, make, close } = await open(), look = () => page.evaluate(() => { dispatchEvent(new Event('focus')); }), joined = token.locator('.wb-joined');
  await fill(); await make(); await joined.getByText('Label writer hasn’t connected yet. This changes by itself once it has used Wiblet.').waitFor();
  assert.deepEqual(await moved(page, async () => { says = { '/api/agents': 503 }; await look(); await joined.getByText('Can’t tell now whether Label writer has connected.').waitFor(); }), []);
  says = {}; agents[0].lastUsed = new Date().toISOString(); assert.deepEqual(await moved(page, async () => { await look(); await joined.getByText('Label writer has connected. Last used just now.').waitFor(); }), []);
  await shot(page, 'agents-connected');
  agents[0].ended = true; await look(); await joined.getByText('Label writer has ended, so it can’t connect.').waitFor();
  await token.getByText('If it doesn’t connect').click(); await token.getByText('It reads the token only when it starts.').waitFor(); await close();
});

test('the steps can be read again for one that is there, without its token', async () => {
  owner = false; // Also for someone who only let it in.
  const { page, now, close } = await open(), again = page.getByRole('dialog', { name: 'Connect Example agent' }), more = now.getByRole('button', { name: 'More for Example agent' });
  await more.click(); await now.getByRole('button', { name: 'How to connect it' }).click(); await again.getByText('If it is lost, an owner can give this agent a new one.').waitFor();
  assert.equal(await again.getByLabel('Token', { exact: true }).count(), 0); await again.getByRole('button', { name: 'Copy for Claude Code' }).waitFor(); await again.getByText('Example agent hasn’t connected yet.').waitFor();
  await shot(page, 'agents-connect'); await page.keyboard.press('Escape'); await again.waitFor({ state: 'detached' }); assert.equal(await more.evaluate((e: any) => e === document.activeElement), true);
  assert.equal(posts.length, 0); await close();
});

test('a new token takes the place of a lost one, with what the agent has, and then the old one ends', async () => {
  agents = [{ ...one, client: 'Label writer', reach: { ...NONE, collections: ['artists', 'long-gone'], entries: [{ id: 'tides', title: 'Tides' }], saves: true, adds: true } }];
  const { page, now, token, close } = await open(), form = page.getByRole('dialog', { name: 'A new token for Label writer' });
  const ask = async () => { await now.getByRole('button', { name: 'More for Label writer' }).last().click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); await form.getByLabel('Tides').waitFor(); }, make = () => form.getByRole('button', { name: 'Make its token' }).click();
  await ask(); assert.deepEqual([await form.getByLabel('Name of the agent').inputValue(), await form.getByLabel('Artists').isChecked(), await form.getByLabel('Tides').isChecked(), await form.getByLabel('Also add new entries and pages').isChecked()], ['Label writer', true, true, true]);
  assert.match(await form.locator('.wb-sum').innerText(), /One thing it had can’t be given now\. Its token works at /); await shot(page, 'agents-new-token');
  says = { 'POST /api/agents': 503 }; await make(); await form.getByText('there may be a second Label writer now. This didn’t end the old one.').waitFor(); assert.ok(!posts.some(p => p.path.endsWith('/end')), 'nothing ends before there is a new one');
  posts = []; says = { '/api/agents/a-1/end': 503 }; await make(); await token.getByText('The old token may still work. You can end it after this.').waitFor();
  assert.deepEqual(posts.map(p => p.path), ['/api/agents', '/api/agents/a-1/end']); assert.deepEqual(posts[0]!.body.reach, { whole: false, collections: ['artists'], entries: ['tides'], saves: true, adds: true, private: false });
  await token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click(); says = {}; await page.getByRole('button', { name: 'End the old one' }).click();
  await page.getByText('The old token of Label writer has ended.').waitFor(); assert.deepEqual(agents.map(a => [a.id, a.ended]), [['a-2', false], ['a-1', true]]); assert.equal(await page.getByRole('button', { name: 'End the old one' }).count(), 0);
  await close();
});

test('an old token that may still work is never forgotten, whatever else is done meanwhile', async () => {
  agents = [{ ...one, client: 'Old hand' }, { ...one, id: 'a-5', client: 'Bystander' }]; let go = () => {};
  const { page, now, sure, token, close } = await open(), warned = page.getByText('The old token of Old hand may still work.'), finish = () => token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click();
  // Another is being ended all the while, and is answered last.
  held = new Promise(ok => { go = ok; }); await now.getByRole('button', { name: 'End Bystander' }).click(); await sure.getByRole('button', { name: 'End it' }).click(); await page.waitForTimeout(100);
  held = null; says = { '/api/agents/a-1/end': 503 };
  await now.getByRole('button', { name: 'More for Old hand' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); await page.getByRole('button', { name: 'Make its token' }).click();
  await token.getByText('The old token may still work. You can end it after this.').waitFor(); go(); await now.getByText('Bystander').waitFor({ state: 'detached' }).catch(() => {}); await page.waitForTimeout(100);
  await token.getByText('The old token may still work. You can end it after this.').waitFor(); await finish(); await warned.waitFor();
  await now.getByRole('button', { name: 'More time for Old hand' }).first().click(); await page.getByRole('button', { name: 'Change when it ends' }).click(); await page.getByText('It keeps its token.').last().waitFor(); assert.equal(await warned.count(), 1);
  says = {}; await page.getByRole('button', { name: 'End the old one' }).focus(); await page.keyboard.press('Enter'); await page.getByText('The old token of Old hand has ended.').waitFor(); await warned.waitFor({ state: 'detached' });
  await now.locator('h2:focus').waitFor();
  // And when all goes well, the keyboard has a place too.
  await now.getByRole('button', { name: 'More for Old hand' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); await page.getByRole('button', { name: 'Make its token' }).click(); await token.getByText('The old token has ended.').waitFor(); await finish(); await now.locator('h2:focus').waitFor();
  await close();
});

test('a new token is only made with all that the agent had in sight, and only where that can be said', async () => {
  agents = [{ ...one, reach: { ...NONE, entries: [{ id: 'tides', title: 'Tides' }], saves: true } }, lent, { ...one, id: 'a-9', client: 'Site keeper', preset: 'owner-v1' }]; says = { '/api/collections/artists/entries': 503 };
  const { page, now, close } = await open(), form = page.getByRole('dialog', { name: 'A new token for Example agent' });
  for (const [name, has] of [['Old agent', 0], ['Site keeper', 0], ['Example agent', 1]] as const) { await now.getByRole('button', { name: `More for ${name}` }).click(); assert.equal(await now.getByRole('button', { name: 'Give it a new token' }).count(), has, name); if (!has) await page.keyboard.press('Escape'); }
  await now.getByRole('button', { name: 'Give it a new token' }).click(); await form.getByText('Can’t read the single entries.').waitFor(); await form.getByRole('button', { name: 'Make its token' }).click();
  await form.getByText('so what it had can’t be given again yet').waitFor(); assert.equal(posts.length, 0);
  owner = false; await page.keyboard.press('Escape'); await page.evaluate(() => { dispatchEvent(new Event('focus')); }); await page.getByText('Only an owner of this site can let an agent in').waitFor();
  await now.getByRole('button', { name: 'More for Example agent' }).click(); assert.equal(await now.getByRole('button', { name: 'Give it a new token' }).count(), 0); await close();
});

test('a server that doesn’t say it can is never asked for a Full Owner or a token that never ends', async () => {
  for (const says of [undefined, { ownerV1: false, neverExpires: false }]) {
    capabilities = says; const { page, form, ask, close } = await open(); await ask();
    assert.deepEqual([await form.getByLabel('Full Owner').count(), await form.getByRole('option', { name: 'Never expires' }).count()], [0, 0]); await page.getByText('and only people approve, publish and change').waitFor(); await close();
  }
});

test('a Full Owner is one choice, is never chosen by itself, and says all that it means', async () => {
  capabilities = { ownerV1: true, neverExpires: true };
  const { page, form, token, now, ask, make, close } = await open(), sum = form.locator('.wb-sum');
  await ask(); assert.deepEqual([await form.getByLabel('What you choose here').isChecked(), await form.getByLabel('For how long').inputValue()], [true, '24']);
  await form.getByLabel('Name of the agent').fill('Site keeper'); await form.getByLabel('Only some of it').check(); await form.getByRole('group', { name: 'How much it may do' }).getByLabel('Full Owner').check();
  assert.deepEqual([await form.getByText('Where it may work').count(), await form.getByText('What it may do there').count()], [0, 0]);
  const all = `It can do everything you can as an owner of this site, now and as Wiblet gains more: publish, let people and other agents in, and change the site’s structure. It needs another person’s yes only where you would. It ends if you stop being an owner.`;
  assert.equal(await sum.innerText(), `${all} Its token works at ${new URL(url).host} for 24 hours.`); await form.getByLabel('For how long').selectOption({ label: 'Never expires' }); assert.equal(await sum.innerText(), `${all} Its token works at ${new URL(url).host}. It has no last day, so it works until it is ended.`); await shot(page, 'agents-full-owner');
  await make(); await token.getByText('Until it is ended, any program that has it can do everything an owner of this site can, publishing and letting others in too.').waitFor();
  const { operationId, ...body } = posts[0]!.body; assert.match(operationId, /^[0-9a-f-]{36}$/); assert.deepEqual(body, { client: 'Site keeper', preset: 'owner-v1', hours: 'never' }, 'and nothing that says how far');
  await token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click(); await now.getByText('Ends when someone ends it, or when you stop being an owner').waitFor(); await shot(page, 'agents-full-owner-list');
  await now.getByRole('button', { name: 'More for Site keeper' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click();
  const again = page.getByRole('dialog', { name: 'A new token for Site keeper' }); assert.deepEqual([await again.getByLabel('Full Owner').isChecked(), await again.getByLabel('For how long').inputValue()], [true, 'never'], 'as it was'); await again.getByText('Agents that it let in end with it, and the new one doesn’t bring them back.').waitFor(); await again.getByText('Wiblet tries to end the old one, and says whether it did.').waitFor();
  posts = []; await again.getByRole('button', { name: 'Make its token' }).click(); await token.getByText('The old token has ended.').waitFor(); assert.deepEqual([posts[0]!.body.preset, posts[1]!.path], ['owner-v1', '/api/agents/a-2/end']); await close();
});

test('nothing moves by itself when an offer goes, on a small phone too', async () => {
  for (const width of [390, 320]) {
    capabilities = { ownerV1: true, neverExpires: true }; says = { 'POST /api/agents': 503 }; const { page, form, fill, make, close } = await open({ width, height: 844 });
    await fill(); await form.getByLabel('Full Owner').check(); await make(); await form.getByText('No clear answer came back').waitFor();
    const at = () => form.getByRole('button', { name: 'Make its token' }).evaluate((e: any) => e.getBoundingClientRect().top + e.closest('dialog').scrollTop), before = await at();
    capabilities = undefined; await page.evaluate(() => { dispatchEvent(new Event('focus')); }); await form.getByText('The server doesn’t offer what you chose now').waitFor(); assert.equal(await at(), before, `at ${width}`); await form.getByText('No clear answer came back').waitFor(); await close();
  }
});

test('a choice that the server stops offering stays as it is, and nothing is made with it, or with less', async () => {
  const both = capabilities = { ownerV1: true, neverExpires: true }, look = (page: any) => page.evaluate(() => { dispatchEvent(new Event('focus')); }), GONE = 'The server doesn’t offer what you chose now, so its token can’t be made.';
  const { page, form, token, now, fill, make, close } = await open(), chosen = async () => [await form.getByLabel('Full Owner').isChecked(), await form.getByLabel('For how long').inputValue()];
  await fill(); await form.getByLabel('For how long').selectOption('never'); await form.getByLabel('Full Owner').check();
  // The first words of the page behind it say less then, in their own room.
  assert.deepEqual((await moved(page, async () => { capabilities = undefined; await look(page); await form.getByText(GONE).waitFor(); })).filter(m => !m.includes('An agent is a program')), []);
  assert.deepEqual([...await chosen(), await form.getByLabel('Full Owner').evaluate((e: any) => e === document.activeElement)], [true, 'never', true], 'and the keyboard is where it was');
  await make(); await page.waitForTimeout(100); assert.equal(posts.length, 0);
  capabilities = both; await look(page); await form.getByText(GONE).waitFor({ state: 'detached' }); assert.deepEqual(await chosen(), [true, 'never']);
  // An answer is lost and then the offer goes: neither hides the other, and the next press sends nothing less.
  says = { 'POST /api/agents': 503 }; await make(); await form.getByText('No clear answer came back, so Label writer may have been let in.').waitFor(); capabilities = undefined; await look(page); await form.getByText(GONE).waitFor();
  assert.equal(posts.length, 1); assert.equal(posts[0]!.body.preset, 'owner-v1'); says = {}; await make(); await page.waitForTimeout(100); assert.equal(posts.length, 1); await form.getByText('may have been let in').waitFor();
  // Something else can be chosen, and is what is made.
  await form.getByLabel('What you choose here').check(); await form.getByText(GONE).waitFor(); await form.getByLabel('For how long').selectOption('24'); await form.getByText(GONE).waitFor({ state: 'detached' }); await form.getByLabel('Only read').check();
  await make(); await token.waitFor(); const { operationId: _, ...body } = posts[1]!.body; assert.deepEqual(body, { client: 'Label writer', hours: 24, reach: { ...NONE, whole: true } }); await token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click();
  // Nor does a Full Owner turn into one with less because its new token was asked for just then.
  capabilities = both; agents = [{ ...one, client: 'Site keeper', preset: 'owner-v1', expiresAt: 'never', reach: { ...NONE, whole: true, saves: true, adds: true, private: true, activity: true } }]; posts = []; await look(page);
  await now.getByRole('button', { name: 'More for Site keeper' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); const again = page.getByRole('dialog', { name: 'A new token for Site keeper' }); await again.waitFor();
  capabilities = undefined; await look(page); await again.getByText(`${GONE} Try again later.`).waitFor(); await again.getByLabel('What you choose here').check(); await again.getByLabel('For how long').selectOption('24'); await again.getByRole('button', { name: 'Make its token' }).click();
  await again.getByText('Site keeper is a Full Owner, and its new token has to be one too.').waitFor(); await again.getByText('Nothing was sent just now. The words above say why.').waitFor(); assert.equal(posts.length, 0);
  await again.getByLabel('Full Owner').check(); assert.equal(await again.getByText('has to be one too').count(), 0, 'one reason at a time'); await close();
});

test('a server that refuses one of the new choices isn’t said to dislike the name', async () => {
  capabilities = { ownerV1: true, neverExpires: true }; says = { 'POST /api/agents': 422 }; const { form, fill, make, close } = await open();
  await fill(); await make(); await form.getByText('nothing was made. The name needs a letter or a number').waitFor(); await form.getByLabel('Full Owner').check(); await make(); await form.getByText('The server may not offer what you chose now, or the name needs a letter').waitFor(); await close();
});

test('a new token has neither less nor more than can be known of the old one', async () => {
  collections = [{ ...COLLECTIONS[1]! }]; const whole = { ...NONE, whole: true, saves: true };
  agents = [{ ...one, reach: { ...whole, private: true, activity: false, except: [] } }, { ...one, id: 'a-5', client: 'From later', reach: { ...whole, except: ['lenders'] } }];
  const { page, now, token, close } = await open(), offered = now.getByRole('button', { name: 'Give it a new token' });
  await now.getByText('Can read and change drafts. This page doesn’t know all that was chosen for it').waitFor();
  await now.getByRole('button', { name: 'More for From later' }).click(); assert.equal(await offered.count(), 0); await page.keyboard.press('Escape');
  await now.getByRole('button', { name: 'More for Example agent' }).click(); await offered.click(); const again = page.getByRole('dialog', { name: 'A new token for Example agent' });
  assert.equal(await again.getByLabel('Also what only owners see').isChecked(), true, 'though there is nothing of the kind now'); await again.getByRole('button', { name: 'Make its token' }).click(); await token.waitFor();
  assert.deepEqual(posts[0]!.body.reach, { ...whole, private: true }); await close();
});

test('one that can’t have a new token here isn’t promised one', async () => {
  const row = { ...one, reach: { ...NONE, whole: true, saves: true } };
  agents = [row, { ...row, id: 'a-5', client: 'From later', reach: { ...row.reach, except: ['lenders'] } }, { ...row, id: 'a-6', client: 'Site keeper', preset: 'owner-v1', expiresAt: 'never' }];
  const { page, now, close } = await open();
  for (const [name, says] of [['Example agent', 'an owner can give this agent a new one'], ['From later', 'end this agent and let in another'], ['Site keeper', 'end this agent and let in another']]) {
    await now.getByRole('button', { name: `More for ${name}` }).click(); await now.getByRole('button', { name: 'How to connect it' }).click(); const steps = page.getByRole('dialog', { name: `Connect ${name}` });
    await steps.getByText(`If it is lost, ${says}.`).waitFor(); await steps.getByRole('button', { name: 'Close', exact: true }).click();
  }
  await close();
});

test('one for the whole site gets a new token though the parts can’t be read', async () => {
  says = { '/api/schema': 503 }; agents = [{ ...one, reach: { ...NONE, whole: true, saves: true, private: true } }]; const { page, now, token, close } = await open();
  await now.getByRole('button', { name: 'More for Example agent' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); await page.getByRole('dialog', { name: 'A new token for Example agent' }).getByRole('button', { name: 'Make its token' }).click();
  await token.waitFor(); assert.deepEqual(posts[0]!.body.reach, { ...NONE, whole: true, saves: true, private: true }); await close();
});

test('the keyboard isn’t lost when only the list says that an old token has ended', async () => {
  says = { '/api/agents/a-1/end': 503 }; agents = [{ ...one, reach: { ...NONE, whole: true, saves: true } }]; const { page, now, token, close } = await open(), old = page.getByRole('button', { name: 'End the old one' });
  await now.getByRole('button', { name: 'More for Example agent' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); await page.getByRole('dialog', { name: 'A new token for Example agent' }).getByRole('button', { name: 'Make its token' }).click();
  await token.getByText('The old token may still work.').waitFor(); await token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click();
  says = { '/api/agents/a-1/end': 'done, then lost' }; await old.focus(); await page.keyboard.press('Enter'); await old.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.id === 'wb-agents-now'); await close();
});

test('one that someone else ended meanwhile isn’t let in again by a new token', async () => {
  agents = [{ ...one, reach: { ...NONE, whole: true, saves: true } }]; const { page, now, close } = await open(), again = page.getByRole('dialog', { name: 'A new token for Example agent' });
  await now.getByRole('button', { name: 'More for Example agent' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); await again.waitFor();
  agents[0].ended = true; await page.evaluate(() => { dispatchEvent(new Event('focus')); }); await again.getByText('Example agent has ended since you opened this, so it gets no new token.').waitFor();
  await again.getByRole('button', { name: 'Make its token' }).click(); await again.getByText('Nothing was sent just now').waitFor(); assert.equal(posts.length, 0); await close();
});

test('a new token that can’t add any more says so', async () => {
  collections = COLLECTIONS.map(c => c.id === 'artists' ? { ...c, mayAdd: false } : c); agents = [{ ...one, reach: { ...NONE, collections: ['artists'], saves: true, adds: true } }];
  const { page, now, close } = await open(), again = page.getByRole('dialog', { name: 'A new token for Example agent' });
  await now.getByRole('button', { name: 'More for Example agent' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click();
  await again.getByText('One thing it had can’t be given now.').waitFor(); await close();
});

test('what a new token can’t have is counted when nothing is left, and not when the owner chose less', async () => {
  const ask = async (page: any, now: any) => { await now.getByRole('button', { name: 'More for Example agent' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); return page.getByRole('dialog', { name: 'A new token for Example agent' }); };
  putAway = 'artists'; agents = [{ ...one, reach: { ...NONE, collections: ['artists'], saves: true } }]; const { page, now, close } = await open(); await (await ask(page, now)).getByText('Tick what it may work on. One thing it had can’t be given now.').waitFor(); await close();
  putAway = ''; agents = [{ ...one, reach: { ...NONE, whole: true, saves: true, adds: true } }]; const other = await open(), again = await ask(other.page, other.now);
  await again.getByLabel('Only some of it').check(); await again.getByLabel('Artists').check(); await again.getByText('and add new artists. It can’t publish.').waitFor(); assert.equal(await again.getByText('can’t be given now').count(), 0); await other.close();
});

test('just before a new token is made, it looks whether the old one has ended', async () => {
  agents = [{ ...one, reach: { ...NONE, whole: true, saves: true } }]; const { page, now, close } = await open(), again = page.getByRole('dialog', { name: 'A new token for Example agent' }), make = again.getByRole('button', { name: 'Make its token' });
  await now.getByRole('button', { name: 'More for Example agent' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); await again.waitFor();
  // A token that may have been made is not forgotten, whatever is said after it.
  const unsure = again.getByText('No clear answer came back, so there may be a second Example agent now.'); says = { 'POST /api/agents': 'done, then lost' }; await make.click(); await unsure.waitFor(); const sent = posts.length;
  says = { 'GET /api/agents': 503 }; await make.click(); await again.getByText('Nothing was sent just now, because the list of agents can’t be read now. Try again.').waitFor(); await unsure.waitFor();
  says = {}; await again.getByLabel('Name of the agent').fill(''); await make.click(); await again.getByText('Give the agent a name').waitFor(); await unsure.waitFor(); await again.getByLabel('Name of the agent').fill('Example agent');
  agents.find(a => a.id === 'a-1').ended = true; await make.click(); await again.getByText('Nothing was sent just now, because Example agent has ended.').waitFor(); await again.getByText('Example agent has ended since you opened this').waitFor(); await unsure.waitFor(); assert.equal(posts.length, sent); await close();
});

test('each token that may have been made is said, not only the last', async () => {
  const { form, fill, make, close } = await open(); await fill(); says = { 'POST /api/agents': 'done, then lost' }; await make(); await form.getByText('so Label writer may have been let in.').waitFor();
  await form.getByLabel('Name of the agent').fill('Second name'); await make(); await form.getByText('No clear answer came back 2 times, so there may be up to 2 new agents without a token, called Label writer and Second name.').waitFor();
  await make(); await form.getByText('up to 3 new agents without a token, called Label writer and Second name.').waitFor();
  says = { 'POST /api/agents': 403 }; await make(); await form.getByText('up to 3 new agents').waitFor(); await form.getByText('That was refused, and nothing was made this time.').waitFor(); await close();
});

test('an offer that went since the last look is seen before anything is sent', async () => {
  capabilities = { ownerV1: true, neverExpires: true }; const { form, fill, make, close } = await open(); await fill(); await form.getByLabel('Full Owner').check();
  const why = form.getByText('Nothing was sent just now, because the server doesn’t offer what you chose now.');
  capabilities = undefined; await make(); await why.waitFor(); assert.equal(posts.length, 0);
  await form.getByLabel('What you choose here').check(); await why.waitFor({ state: 'detached' }); await close();
});

test('no longer an owner, or the old one gone from the list, is seen before anything is sent', async () => {
  const { page, now, close } = await open(), again = page.getByRole('dialog', { name: 'A new token for Example agent' }), begin = async () => { await now.getByRole('button', { name: 'More for Example agent' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); await again.waitFor(); };
  await begin(); agents = []; await again.getByRole('button', { name: 'Make its token' }).click(); await again.getByText('Nothing was sent just now, because Example agent isn’t in the list now.').waitFor(); assert.equal(posts.length, 0);
  await again.getByRole('button', { name: 'Cancel' }).click(); agents = [{ ...one }]; await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await begin(); owner = false; await again.getByRole('button', { name: 'Make its token' }).click(); await again.getByText('Nothing was sent just now, because you aren’t an owner of this site now.').waitFor(); assert.equal(posts.length, 0); await close();
});

test('of two looks at the list that cross, the newer one decides', async () => {
  capabilities = { ownerV1: true, neverExpires: true }; const { page, form, fill, make, token, close } = await open(); await fill(); await form.getByLabel('For how long').selectOption('never');
  let go = () => {}, asked = 0; const wait = new Promise<void>(ok => { go = ok; });
  await page.route('**/api/agents', async (route: any) => { if (route.request().method() !== 'GET' || asked++) return route.continue(); const answer = await route.fetch(); await wait; await route.fulfill({ response: answer }); });
  await make(); while (!asked) await page.waitForTimeout(10); await page.waitForTimeout(100);
  capabilities = { ownerV1: true }; await page.evaluate(() => { dispatchEvent(new Event('focus')); }); await form.getByText('The server doesn’t offer what you chose now, so its token can’t be made.').waitFor();
  go(); await form.getByText('Nothing was sent just now, because the server doesn’t offer what you chose now.').waitFor(); assert.equal(posts.length, 0);
  await form.getByLabel('For how long').selectOption('24'); await make(); await token.waitFor(); assert.equal(posts.length, 1); await close();
});

test('a slow look at the list isn’t overtaken by the next in turn, so nobody waits for good', async () => {
  capabilities = { ownerV1: true, neverExpires: true }; const { page, form, fill, make, token, close } = await open(); await page.clock.install(); await page.reload();
  await fill(); await form.getByLabel('For how long').selectOption('never');
  let go = () => {}, asked = 0; const wait = new Promise<void>(ok => { go = ok; });
  await page.route('**/api/agents', async (route: any) => { if (route.request().method() === 'GET') { asked++; await wait; } await route.continue(); });
  // A request is given up after eight seconds, so the turn at ten comes while this one is still on its way.
  await page.clock.runFor(6_000); await make(); while (!asked) await page.waitForTimeout(10);
  await page.clock.runFor(5_000); await page.waitForTimeout(100); assert.equal(asked, 1, 'it waits its turn');
  go(); await token.waitFor(); await page.clock.runFor(10_000); await page.waitForTimeout(100); assert.ok(asked > 1, 'and looks again after'); await close();
});

test('what is changed while it looks is never overtaken by what was chosen before', async () => {
  capabilities = { ownerV1: true, neverExpires: true }; const { page, form, fill, make, token, close } = await open(); await fill(); await form.getByLabel('Full Owner').check();
  let go = () => {}; const wait = new Promise<void>(ok => { go = ok; }); await page.route('**/api/agents', async (route: any) => { if (route.request().method() === 'GET') await wait; await route.continue(); });
  await make(); await form.getByLabel('What you choose here').check(); go(); await form.getByText('Nothing was sent just now, because the form was changed meanwhile. Look at it, then try again.').waitFor(); assert.equal(posts.length, 0);
  await make(); await token.waitFor(); assert.equal(posts[0]!.body.preset, undefined); await close();
});

test('why nothing was sent goes when it is no longer so', async () => {
  capabilities = { ownerV1: true, neverExpires: false }; agents = [{ ...one, client: 'Site keeper', preset: 'owner-v1', expiresAt: 'never', reach: { ...NONE, whole: true, saves: true, adds: true, private: true, activity: true } }];
  const { page, now, token, close } = await open(), again = page.getByRole('dialog', { name: 'A new token for Site keeper' }), make = again.getByRole('button', { name: 'Make its token' });
  await now.getByRole('button', { name: 'More for Site keeper' }).click(); await now.getByRole('button', { name: 'Give it a new token' }).click(); await again.getByText('its token can’t be made. Choose something else, or try again later.').waitFor();
  await make.click(); await again.getByText('Nothing was sent just now').waitFor(); await again.getByLabel('For how long').selectOption('24'); await again.getByText('Nothing was sent just now').waitFor({ state: 'detached' }); await make.click(); await token.waitFor(); assert.equal(posts[0]!.body.preset, 'owner-v1'); await close();
});

test('one with less can also never expire, and gets no more by that', async () => {
  capabilities = { ownerV1: false, neverExpires: true };
  const { form, token, now, fill, make, close } = await open();
  await fill(); assert.equal(await form.getByLabel('Full Owner').count(), 0); await form.getByLabel('For how long').selectOption('never');
  assert.equal(await form.locator('.wb-sum').innerText(), `It can read and change everything on this site except what only owners see, as drafts. It can’t publish. Its token works at ${new URL(url).host}. It has no last day, so it works until it is ended.`);
  await make(); await token.waitFor(); const { operationId: _, ...body } = posts[0]!.body; assert.deepEqual(body, { client: 'Label writer', hours: 'never', reach: { ...NONE, whole: true, saves: true } });
  await now.getByText('Has no last day. Not used yet').waitFor(); await now.getByText('Can read and change drafts').first().waitFor(); await close();
});

test('the settings are for the way Wiblet runs', async () => {
  const { page, token, fill, make, close } = await open(undefined, { permissions: ['clipboard-read', 'clipboard-write'] });
  await page.goto(`${url}#contained`); await page.reload(); await page.getByRole('heading', { name: 'Agents', exact: true }).waitFor();
  await fill(); await make(); await token.getByText('For another program').click(); await token.getByText('with the path of your own copy of Wiblet').waitFor();
  assert.equal(await token.locator('pre').nth(1).innerText(), 'claude mcp add --scope user wiblet -- sh "$PWD/apps/server/docker/agent.sh"');
  await token.getByRole('button', { name: 'Copy settings' }).click(); await token.getByText('Settings copied.').waitFor();
  assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), { mcpServers: { wiblet: { command: 'sh', args: ['/path/to/wiblet/apps/server/docker/agent.sh'] } } });
  await close();
});

test('everything is called what the site calls it', async () => {
  const { page, form, token, now, make, close } = await open(), says: string[] = [], look = async () => { says.push(await page.locator('body').innerText()); };
  agents = [{ ...lent, lent: [{ draftId: 'elsewhere', fields: ['title'] }] }]; collections = [{ ...COLLECTIONS[0]!, label: 'Show', plural: 'Shows' }, ...COLLECTIONS.slice(1)];
  await page.goto(`${url}#shows`); await page.reload(); await now.getByText('Title in a show you can’t open').waitFor(); await look();
  await page.getByRole('button', { name: 'Let an agent in', exact: true }).click(); await form.getByLabel('Name of the agent').fill('Label writer'); await form.getByLabel('Only some of it').check(); await form.getByLabel('Tides').waitFor(); await look();
  await form.getByLabel('Shows').check(); await look(); await make(); await token.waitFor(); await look(); await token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click(); await now.getByText('Shows', { exact: true }).waitFor(); await look();
  for (const words of says) assert.doesNotMatch(words, /exhibition/i);
  await close();
});

test('what it may do follows from where it may work, and says so in words', async () => {
  const { form, token, now, ask, fill, make, close } = await open(), sum = form.locator('.wb-sum'), adds = form.getByLabel('Also add new entries and pages'), secret = form.getByLabel('Also what only owners see');
  await ask(); await adds.check(); assert.equal(await said(sum), 'It can read and change everything on this site except what only owners see, as drafts, and add new entries. It can’t publish.');
  await form.getByText('Fee in exhibitions and Lenders').waitFor(); assert.equal(await secret.isChecked(), false, 'never by itself');
  await secret.check(); assert.equal(await said(sum), 'It can read and change everything on this site and what only owners see, as drafts, and add new entries. It can’t publish.'); await secret.uncheck();
  await form.getByLabel('Only read').check(); assert.deepEqual([await adds.isDisabled(), await adds.isChecked(), await said(sum)], [true, false, 'It can read everything on this site except what only owners see. It can’t publish.']);
  await form.getByLabel('Read and change drafts').check(); assert.equal(await adds.isChecked(), true, 'what was ticked is still there');
  await form.getByLabel('Only some of it').check(); assert.equal(await adds.isDisabled(), true); await form.getByLabel('Artists').check(); assert.equal(await adds.isChecked(), true);
  await secret.waitFor(); assert.equal(await secret.isDisabled(), true, 'nothing there is kept to them');
  await form.getByLabel('Tides').check(); assert.equal(await form.getByLabel('Iris Calloway').count(), 0, 'in a part that is ticked already');
  assert.equal(await said(sum), 'It can read and change artists and “Tides” except what only owners see, as drafts, and add new artists. It can’t publish.');
  await form.getByLabel('Artists').uncheck(); await form.getByLabel('Untitled artist').waitFor(); await form.getByLabel('Find a single entry').fill('zzz'); await form.getByText('Nothing else is called “zzz”.').waitFor(); assert.equal(await form.getByLabel('Tides').isChecked(), true, 'what is ticked stays in sight');
  await form.getByLabel('Find a single entry').fill(''); await form.getByLabel('Artists').check(); await fill('Label writer'); await make(); await token.waitFor();
  assert.deepEqual(posts[0]!.body.reach, { whole: false, collections: ['artists'], entries: ['tides'], saves: true, adds: true, private: false });
  await now.getByText('Artists and “Tides”').waitFor(); await now.getByText('Can read, change drafts and add new ones').waitFor();
  await close();
});

test('what only owners see takes the word for it, and is never promised without it', async () => {
  const { form, token, ask, make, close } = await open(), sum = form.locator('.wb-sum');
  await ask(); await form.getByLabel('Name of the agent').fill('Bookkeeper'); await form.getByLabel('Only some of it').check(); await form.getByLabel('Lenders').check();
  assert.equal(await sum.innerText(), 'Only owners see Lenders. For that, also tick “Also what only owners see”.'); await make(); await form.getByText('or leave that out.').waitFor(); assert.equal(posts.length, 0);
  await form.getByLabel('Also what only owners see').check(); assert.equal(await said(sum), 'It can read and change lenders and what only owners see, as drafts. It can’t publish.');
  await make(); await token.waitFor(); assert.deepEqual(posts[0]!.body.reach, { whole: false, collections: ['lenders'], entries: [], saves: true, adds: false, private: true }); await close();
});

test('a link to what only owners see takes the word for it too', async () => {
  collections = [{ ...COLLECTIONS[0]!, fields: [field('title', 'Title'), field('lent_by', 'Lent by', { type: 'choice', target: 'lenders' })] }, ...COLLECTIONS.slice(1)];
  const { form, ask, close } = await open(), sum = form.locator('.wb-sum'), secret = form.getByLabel('Also what only owners see');
  await ask(); await form.getByLabel('Only some of it').check(); await form.getByLabel('Exhibitions').check(); await form.getByText('Lent by in exhibitions').waitFor();
  assert.equal(await said(sum), 'It can read and change exhibitions except what only owners see, as drafts. It can’t publish.');
  await secret.check(); assert.equal(await said(sum), 'It can read and change exhibitions and what only owners see, as drafts. It also sees what lenders are called, to link to them. It can’t publish.'); await close();
});

test('a menu’s names are those of the pages and of the site’s own entries', async () => {
  collections = [...COLLECTIONS, { id: 'pages', label: 'Page', plural: 'Pages', part: 'pages', templates: [], mayAdd: true, seenBy: 'everyone', fields: [field('page_title', 'Title')] }, { id: 'menus', label: 'Menu', plural: 'Menus', part: 'menus', mayAdd: false, seenBy: 'everyone', fields: [field('items', 'Items', { type: 'menu' })] }];
  const { form, ask, close } = await open(), sum = form.locator('.wb-sum');
  await ask(); await form.getByLabel('Only some of it').check(); await form.getByLabel('Menus').check(); assert.match(await said(sum), /It also sees what exhibitions and pages are called, to link to them\./);
  await form.getByLabel('Pages', { exact: true }).check(); assert.match(await said(sum), /It also sees what exhibitions are called/); await close();
});

test('changing one’s mind loses nothing that was ticked, and of very many entries the ticked ones stay in sight', async () => {
  many = Array.from({ length: 130 }, (_, n) => ({ id: `s-${n}`, title: `Step ${String(n).padStart(3, '0')}` }));
  const { page, form, ask, make, close } = await open();
  await ask(); await form.getByLabel('Only some of it').check(); await form.getByText('35 more. Find one by its name.').waitFor();
  await form.getByLabel('Find a single entry').fill('step 129'); await form.getByLabel('Step 129').check(); await form.getByLabel('Find a single entry').fill(''); assert.equal(await form.getByLabel('Step 129').isChecked(), true);
  says = { '/api/exhibitions': 503 }; await form.getByLabel('The whole site').check(); await form.getByLabel('Only some of it').check(); await form.getByText('Can’t read the single entries.').waitFor();
  assert.equal(await form.getByLabel('Step 129').isChecked(), true); assert.match(await form.locator('.wb-sum').innerText(), /“Step 129”/); assert.equal(await page.getByRole('alert').filter({ hasText: 'on the site' }).count(), 0);
  await form.getByLabel('Name of the agent').fill('Counter'); await make(); await page.getByRole('dialog', { name: 'The token for Counter' }).waitFor(); assert.deepEqual(posts[0]!.body.reach.entries, ['s-129']); await close();
});

test('an agent never looks as if it reached less than it does', async () => {
  agents = [{ ...one, reach: { ...NONE, collections: ['artists', 'made-later'], entries: [{ id: 'tides', title: 'Tides' }] } }];
  const { now, close } = await open(); await now.getByText('1 part whose name can’t be read now, Artists and “Tides”').waitFor(); await now.getByText('Can only read').waitFor(); await close();
  says = { '/api/schema': 503 }; const next = await open(); await next.now.getByText('2 parts whose name can’t be read now and “Tides”').waitFor();
  says = {}; await next.page.evaluate(() => dispatchEvent(new Event('focus'))); await next.now.getByText('1 part whose name can’t be read now, Artists and “Tides”').waitFor(); await next.close();
});

test('one that was let in to what is put away now says so by name, and nobody can be let in to it', async () => {
  putAway = 'artists'; agents = [{ ...one, reach: { ...NONE, collections: ['artists'] } }];
  const { now, form, ask, close } = await open(); await now.getByText('Artists (put away)').waitFor();
  await ask(); await form.getByLabel('Only some of it').check(); await form.getByText('Whole parts').first().waitFor(); assert.equal(await form.getByLabel('Artists', { exact: true }).count(), 0); await close();
});

test('one that was let in to the entries of a site that has none now says so, and nobody can be let in to them', async () => {
  collections = COLLECTIONS.map((c: any) => c.id === 'artists' ? { ...c, unused: true } : c); agents = [{ ...one, reach: { ...NONE, collections: ['artists'] } }];
  const { now, form, ask, close } = await open(); await now.getByText('Artists (not on the site now)').waitFor();
  await ask(); await form.getByLabel('Only some of it').check(); await form.getByText('Whole parts').first().waitFor(); assert.equal(await form.getByLabel('Artists', { exact: true }).count(), 0); await close();
});

test('when what is on the site can’t be read, one can still be let in to all of it', async () => {
  says = { '/api/collections/artists/entries': 503 };
  const { form, ask, close } = await open();
  await ask(); await form.getByLabel('Only some of it').check(); await form.getByText('Can’t read the single entries.').waitFor(); await form.getByLabel('Artists').waitFor();
  says = {}; await form.getByRole('button', { name: 'Try again' }).click(); await form.getByLabel('Tides').waitFor(); await close();
  says = { '/api/schema': 503 }; const next = await open(); await next.now.getByText('The whole site').waitFor(); await next.fill(); await next.make(); await next.token.waitFor(); await next.close();
});

test('an owner gives one more time, and it keeps its token', async () => {
  const { page, now, longer: more, close } = await open(); await now.getByText('Not used yet').waitFor(); agents[0].lastUsed = new Date(Date.now() - 300_000).toISOString();
  await now.getByRole('button', { name: 'More time for Example agent' }).click(); await more.getByLabel('From now, for').selectOption('720');
  says = { '/api/agents/a-1/renew': 503 }; const give = more.getByRole('button', { name: 'Change when it ends' }); assert.deepEqual(await moved(page, async () => { await give.click(); await more.getByText('Trying again is safe.').waitFor(); }), []);
  says = { '/api/agents/a-1/renew': 409 }; await give.click(); await more.getByText('Example agent has ended already.').waitFor();
  says = {}; await give.click(); await more.waitFor({ state: 'detached' }); await page.getByText(/Example agent now ends 31 Jan 2027.* It keeps its token\./).waitFor();
  assert.deepEqual(posts.at(-1), { path: '/api/agents/a-1/renew', body: { hours: 720 } }); await now.getByText(/Ends 31 Jan 2027.*Last used 5 minutes ago/).waitFor();
  await close();
});

test('one that never ends, and one with a kind of access that is newer than the page, are never shown as less', async () => {
  const preset = { ...one, reach: undefined, lent: [], choices: [] };
  agents = [{ ...preset, id: 'a-9', client: 'Site keeper', preset: 'owner-v1', expiresAt: 'never' }, { ...preset, id: 'a-8', client: 'From later', preset: 'owner-v7' }, { ...one, id: 'a-7', client: 'Reader', expiresAt: 'never' }, { ...preset, id: 'a-6', client: 'Site keeper', preset: 'owner-v1', expiresAt: 'never', ended: true }];
  did = [{ id: '2', at: tomorrow, what: 'published', person: jo, agent: { id: 'a-9', client: 'Site keeper' } }, { id: '1', at: tomorrow, what: 'issued', person: jo, agent: { id: 'a-9', client: 'Site keeper' } }];
  const { page, now, log, sure, close } = await open(), row = (name: string) => now.locator('.wb-card').first().getByRole('listitem').filter({ hasText: name });
  await row('Site keeper').getByText('Full Owner. Can do everything an owner can, publishing too').waitFor(); await row('Site keeper').getByText(/^Let in by you\. Ends when someone ends it, or when you stop being an owner\. Not used yet$/).waitFor();
  await row('From later').getByText('Has a kind of access that this page doesn’t know.').waitFor(); assert.equal(await now.getByText('Nothing you can see').count(), 0);
  assert.deepEqual([await now.getByRole('button', { name: 'More time for Site keeper' }).count(), await now.getByRole('button', { name: 'More time for Reader' }).count(), await now.getByRole('button', { name: 'More time for From later' }).count()], [0, 0, 1], 'nothing to give more of');
  await page.getByText('and only people, and an agent that an owner makes a Full Owner, approve').waitFor(); // Though the server offers no more of them.
  await now.getByRole('button', { name: 'End Site keeper' }).click(); await sure.getByText('Agents that it let in end with it. What it published stays on the site, and people it let in keep their access.').waitFor(); await sure.getByRole('button', { name: 'Cancel' }).click();
  await log.getByText('Site keeper, an agent let in by Jo Example, did something that this page doesn’t know. Load the page again to see it').waitFor(); await log.getByText('Jo Example let in Site keeper').waitFor();
  assert.deepEqual((await log.locator('option').allTextContents()).filter((t: string) => t.startsWith('Site keeper')), ['Site keeper, has no last day', 'Site keeper, ended']);
  await close();
});

test('without a clear answer it says so, sends nothing again, and shows no token', async () => {
  for (const how of ['done, then lost', 'lost', 503, 201] as Says[]) {
    posts = []; agents = []; says = { 'POST /api/agents': how };
    const { page, form, token, now, fill, make, text, close } = await open();
    await fill(); await make();
    await form.getByText('No clear answer came back, so Label writer may have been let in.').waitFor();
    await page.waitForTimeout(300);
    // When a connection drops, Chromium may send the same request again by itself. It is never a new one.
    assert.equal(new Set(posts.map(p => p.body.operationId)).size, 1); if (typeof how === 'number') assert.equal(posts.length, 1);
    assert.ok(agents.length <= 1); assert.equal(await token.count(), 0);
    assert.doesNotMatch(await text(), /was made|has been let in/);
    if (how === 'done, then lost') await now.getByText('Label writer').waitFor(); // There to be ended.
    assert.equal(await form.getByLabel('Name of the agent').inputValue(), 'Label writer');
    await close();
  }
});

test('a refusal says that nothing was made', async () => {
  for (const [status, words] of [[403, 'That was refused, and nothing was made.'], [422, 'That wasn’t accepted, and nothing was made.']] as const) {
    says = { 'POST /api/agents': status };
    const { form, ask, fill, make, close } = await open();
    await ask(); await make(); await form.getByText('Give the agent a name').waitFor(); assert.equal(posts.length, 0);
    await fill(); await make(); await form.getByText(words).waitFor(); posts = [];
    await close();
  }
});

test('pressed twice while the server is slow, it asks once', async () => {
  let go = () => {}; held = new Promise(ok => { go = ok; });
  const { form, token, fill, close } = await open();
  await fill(); await form.getByRole('button', { name: 'Make its token' }).click();
  await form.getByRole('button', { name: 'Making its token…' }).click({ force: true });
  go(); await token.waitFor(); assert.equal(posts.length, 1);
  await close();
});

test('ending asks first, and says ended only when the server has', async () => {
  const { page, now, log, sure, close } = await open(), end = now.getByRole('button', { name: 'End Example agent' });
  agents.push({ ...lent }); await page.evaluate(() => { dispatchEvent(new Event('focus')); }); await now.getByText('Title and Artist in Tides').waitFor(); await now.getByText('Can change only that. May choose Sam Ray').waitFor(); agents.pop();
  const yes = async (press = () => end.click()) => { await press(); await sure.getByRole('button', { name: 'End it' }).click(); };
  await end.click(); await sure.getByRole('button', { name: 'Cancel' }).click(); await sure.waitFor({ state: 'detached' }); assert.equal(posts.length, 0);
  says = { '/api/agents/a-1/end': 503 }; await yes();
  const unsure = page.getByText('The server didn’t give a clear answer, so Example agent may still have access. End it again to be sure.');
  await unsure.waitFor(); assert.equal(await page.getByText('has ended').count(), 0);
  says = { '/api/agents/a-1/end': 403 }; await yes(); await page.getByText('You can’t end Example agent. It still has access.').waitFor();
  // It was ended although its answer was lost, and the list then says so.
  says = { '/api/agents/a-1/end': 'done, then lost' }; await yes(async () => { await end.focus(); await page.keyboard.press('Enter'); });
  await page.getByText('Example agent has ended. Nothing it sends from now on is saved.').waitFor();
  assert.equal(await unsure.count(), 0); await end.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.id === 'wb-agents-now');
  await now.getByText('No agent has access now.').waitFor(); await now.getByText('Ended (1)').click(); await now.getByText(/Ended 2 Jan 2027/).waitFor();
  await log.getByText('Jo Example ended Example agent').first().waitFor();
  await close();
});

test('the keyboard goes to the heading when the button goes, even if the list comes later', async () => {
  const { page, now, sure, close } = await open(), end = now.getByRole('button', { name: 'End Example agent' });
  await end.focus(); says = { '/api/agents': 503 }; await page.keyboard.press('Enter'); await sure.getByRole('button', { name: 'End it' }).click();
  await page.getByText('Example agent has ended.').waitFor(); assert.equal(await end.count(), 1);
  says = {}; await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await end.waitFor({ state: 'detached' }); await now.locator('h2:focus').waitFor();
  await close();
});

test('who did what reads in plain words, in order, and older ones on request', async () => {
  const at = '2027-01-01T09:30:00Z', agent = { id: 'a-1', client: 'Example agent' }, entry = { id: 'iris', collection: 'artists', title: 'Iris Calloway' }, pat = { id: 'u-pat', name: 'Pat' };
  did = [{ what: 'refused', reason: 'stale', person: jo, agent, operation: 'edit-86' }, { what: 'repeated', revision: 5, person: jo, agent }, { what: 'saved', revision: 5, person: jo, agent, entry }, { what: 'added', person: jo, agent, entry: { id: 'moss', collection: 'exhibition', title: 'Moss' } }, { what: 'renewed', until: later, person: jo, agent }, { what: 'issued', person: jo, agent }, { what: 'refused', reason: 'denied', person: pat }, { what: 'saved', revision: 4, person: { id: 'gone' } },
    ...Array.from({ length: 120 }, (_, n) => ({ what: 'refused', reason: 'invalid', person: pat, operation: `p-${n}` })), { what: 'saved', revision: 1, person: jo, at: undefined }].map((a, n, all) => ({ id: String(all.length - n).padStart(4, '0'), at, ...a }));
  const { page, log, close } = await open(), rows = log.locator('ol > li');
  await rows.nth(5).waitFor(); assert.equal(await rows.count(), 6, 'agents at first'); await log.getByLabel('Show').selectOption('Everyone, people too');
  await rows.nth(99).waitFor(); assert.equal(await rows.count(), 100);
  assert.deepEqual((await rows.locator('div').allTextContents()).slice(0, 8), ['Example agent, an agent let in by Jo Example, sent a change to an older draft, so it wasn’t saved edit-86', 'Example agent, an agent let in by Jo Example, asked again about revision 5. Nothing was added',
    'Example agent, an agent let in by Jo Example, saved revision 5 of Iris Calloway', 'Example agent, an agent let in by Jo Example, added Moss', `Jo Example gave Example agent until ${await page.evaluate((t: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(t)), later)}`, 'Jo Example let in Example agent', 'Pat wasn’t allowed to do that', 'Someone no longer here saved revision 4']);
  assert.deepEqual([await log.getByRole('link', { name: 'Iris Calloway' }).getAttribute('href'), await log.getByRole('link', { name: 'Moss' }).getAttribute('href')], ['#/in/artists/iris', '#/exhibitions/moss']);
  await log.getByRole('button', { name: 'Show older' }).click(); await rows.nth(128).waitFor();
  assert.equal(await rows.count(), 129); await rows.last().getByText('Time not recorded').waitFor();
  // Something new keeps the older ones that are open.
  did.unshift({ id: '0130', at, what: 'saved', revision: 6, person: pat });
  await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await rows.first().getByText('Pat saved revision 6').waitFor(); assert.equal(await rows.count(), 130);
  says = { '/api/agents/activity': 503 }; await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await log.getByText('Can’t read who did what. What you see may be out of date.').waitFor(); assert.equal(await rows.count(), 130);
  says = {}; await log.getByLabel('Show').selectOption('a-1'); await rows.nth(6).waitFor({ state: 'detached' }); await rows.nth(5).waitFor(); assert.equal(await rows.count(), 6, 'one agent alone');
  owner = false; await log.getByLabel('Show').selectOption('agents'); await log.getByText('You can’t see who did what now.').waitFor(); assert.equal(await rows.count(), 0, 'nor once someone no longer owns the site');
  await close();
});

test('someone who isn’t an owner sees only what they lent, and an ended session takes all of it away', async () => {
  owner = false;
  const { page, now, form, log, fill, make, token, text, close } = await open();
  await now.getByText('Let in by you.').waitFor(); await page.getByText('Only an owner of this site can let an agent in').waitFor();
  assert.deepEqual([await page.getByRole('button', { name: 'Let an agent in', exact: true }).count(), await log.count()], [0, 0]);
  owner = true; await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await fill(); await make(); await token.waitFor();
  who = { ...jo, id: 'u-kit' }; await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await page.getByRole('heading', { name: 'Connection changed' }).waitFor();
  assert.ok(!(await page.content()).includes(TOKEN)); assert.doesNotMatch(await text(), /Example agent/);
  await close();
  who = jo; const next = await open(); who = null; await next.page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await next.page.getByRole('heading', { name: 'Connection expired' }).waitFor(); await next.close();
});

test('nothing on the screen or in its windows moves by itself', async () => {
  const { page, now, sure, form, token, ask, make, close } = await open();
  await now.getByText('Example agent').waitFor();
  assert.deepEqual(await moved(page, async () => { says = { '/api/agents': 503 }; await page.evaluate(() => { dispatchEvent(new Event('focus')); }); await page.getByText('Can’t read the list of agents. What you see may be out of date.').waitFor(); }), []);
  says = {}; await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await ask(); await form.waitFor();
  assert.deepEqual(await moved(page, make), [], 'a form sent too soon');
  await form.getByLabel('Only some of it').check(); await form.getByLabel('Tides').waitFor(); const parts = form.locator('.wb-parts'), stood = await parts.boundingBox(), foot = () => form.getByLabel('For how long').boundingBox(), low = await foot();
  await form.getByLabel('Find a single entry').fill('zzz'); assert.deepEqual([await parts.boundingBox(), await foot()], [stood, low], 'what there is to choose from has its own room');
  await form.getByLabel('Find a single entry').fill(''); await form.getByLabel('Tides').check(); await form.getByLabel('Also what only owners see').check(); await form.getByLabel('Artists').check(); assert.deepEqual(await foot(), low);
  await form.getByLabel('Name of the agent').fill('Label writer'); says = { 'POST /api/agents': 503 };
  assert.deepEqual(await moved(page, async () => { await make(); await form.getByText(/may have been let in/).waitFor(); }), []);
  says = {}; await make(); await token.waitFor(); await now.getByText('Label writer').waitFor();
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); });
  assert.deepEqual(await moved(page, async () => { await token.getByRole('button', { name: 'Copy token' }).click(); await token.getByText(/copy it yourself/).waitFor(); }), []);
  await token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click();
  says = { '/api/agents/a-1/end': 503 }; await now.getByRole('button', { name: 'End Example agent' }).click();
  assert.deepEqual(await moved(page, async () => { await sure.getByRole('button', { name: 'End it' }).click(); await page.getByText(/may still have access/).waitFor(); }), []);
  await close();
});

test('when the browser won’t copy, the token is selected instead', async () => {
  const { page, token, fill, make, close } = await open();
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); });
  await fill(); await make(); await token.getByRole('button', { name: 'Copy token' }).click();
  await token.getByText('Couldn’t copy. It is selected, so copy it yourself.').waitFor();
  assert.equal(await token.getByLabel('Token', { exact: true }).evaluate((e: any) => e.value.slice(e.selectionStart, e.selectionEnd)), TOKEN);
  await close();
});

test('it fits a phone, with targets big enough to touch', async () => {
  did = [{ id: '1', at: tomorrow, what: 'saved', revision: 5, person: jo, agent: { id: 'a-1', client: 'Example agent' }, operation: 'edit-with-a-rather-long-identifier-0123456789-0123456789' }];
  capabilities = { ownerV1: true, neverExpires: true };
  agents[0].client = 'A program with quite a long name, as people do give them';
  const { page, now, form, token, fill, make, close } = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  const fits = async (what: string) => {
    assert.ok(await page.locator('.wb-agents').evaluate((e: any) => e.scrollWidth <= e.clientWidth && document.documentElement.scrollWidth <= 390), `${what} is no wider than the screen`);
    const small = await page.locator('.wb-app').evaluate((e: any) => [...e.querySelectorAll('button,select,summary,.wb-tick,.wb-pick,input:not([type=checkbox],[type=radio])')].filter((x: any) => x.getBoundingClientRect().height < 44).map((x: any) => x.outerHTML.slice(0, 80)));
    assert.deepEqual(small, [], what);
  };
  await now.getByText('A program with quite a long name').waitFor(); await fill(); await form.getByLabel('Full Owner').check(); await form.getByLabel('For how long').selectOption('never'); await fits('a Full Owner'); await shot(page, 'agents-phone-owner'); await form.getByLabel('What you choose here').check(); await form.getByLabel('Only some of it').check(); await form.getByLabel('Tides').check(); await fits('the form'); await shot(page, 'agents-phone');
  assert.ok((await page.getByRole('button', { name: /^End/ }).first().boundingBox()).width < 160, 'a button in a card is as wide as its word');
  await make(); await token.waitFor(); await fits('the token'); await shot(page, 'agents-phone-token');
  await close();
});

test('what a Full Owner can do has its room before it is said, on a small phone too', async () => {
  for (const width of [1280, 390, 360]) {
    capabilities = undefined; const plain = await open({ width, height: 844 }), about = (page: any) => page.locator('.wb-agents > p').first().evaluate((e: any) => e.getBoundingClientRect().height);
    const before = await about(plain.page); await plain.close();
    capabilities = { ownerV1: true, neverExpires: true }; const { page, form, close } = await open({ width, height: 844 });
    assert.equal(await about(page), before, `the first words at ${width}`);
    await page.getByRole('button', { name: 'Let an agent in' }).click();
    const sum = form.locator('.wb-sum'), tall = () => sum.evaluate((e: any) => e.getBoundingClientRect().height), small = await tall();
    await form.getByText('Full Owner').first().click(); await sum.getByText('everything you can as an owner').waitFor();
    assert.equal(await tall(), small, `the sentence at ${width}`);
    await form.getByLabel('For how long').selectOption('never'); assert.equal(await tall(), small, `and without an end at ${width}`);
    await sum.evaluate((e: any) => { const at = [...e.childNodes].find((n: any) => n.data.includes(location.host)); at.data = at.data.replace(location.host, 'studio.example-gallery.test'); }); assert.equal(await tall(), small, `and at a longer address at ${width}`);
    await close();
  }
});
