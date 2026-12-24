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
const tomorrow = '2027-01-02T10:00:00Z';
type Says = number | 'lost' | 'done, then lost';
let browser: any, url = '', stop = () => {}, who: typeof jo | null, owner: boolean, agents: any[], did: any[], posts: { path: string; body: any }[], says: { [path: string]: Says }, held: Promise<void> | null, made: Set<string>;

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
    const ending = /^\/api\/agents\/([\w-]+)\/end$/.exec(path)?.[1];
    if (ending) { agents.find(a => a.id === ending).ended = true; did.unshift({ id: `9-${did.length}`, at: tomorrow, what: 'ended', person: jo, agent: { id: ending, client: 'Example agent' } }); return reply({ status: 'ended' }); }
    if (path === '/api/agents' && req.method === 'POST') {
      if (made.has(body.operationId)) return reply({}, 409);
      made.add(body.operationId); agents.unshift({ ...one, id: `a-${agents.length + 1}`, client: body.client, lent: [{ draftId: body.draftId, fields: body.fields }] }); return reply({ id: agents[0].id, token: TOKEN, expiresAt: tomorrow }, 201);
    }
    switch (path) {
      case '/api/agents': return send({ owner, agents });
      case '/api/exhibitions': return send({ entries: [{ id: 'tides', title: 'Tides' }, { id: 'banks', title: 'Banks' }] });
      case '/api/exhibitions/tides/draft': return send({ status: 'ok', draft: { draftId: 'tides', revision: 1, body: { title: 'Tides', artist: null, cover: null, opens: null }, readOnly: ['opens'] } });
      case '/api/exhibitions/tides/choices/artist': return send({ status: 'ok', choices: [{ value: 'alex-lee', label: 'Alex Lee' }, { value: 'sam-ray', label: 'Sam Ray' }] });
      case '/api/exhibitions/tides/activity': { const older = did.filter(a => !searchParams.get('before') || a.id < searchParams.get('before')!); return send({ status: 'ok', activity: older.slice(0, 100), more: older.length > 100 }); }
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
const one = { id: 'a-1', client: 'Example agent', yours: true, by: 'Jo Example', lent: [{ draftId: 'tides', fields: ['title', 'artist'] }], choices: ['Sam Ray'], expiresAt: tomorrow, ended: false };
beforeEach(() => { who = jo; owner = true; agents = [{ ...one }]; did = []; posts = []; says = {}; held = null; made = new Set(); });

async function open(size = { width: 1280, height: 900 }, more: object = {}) {
  const context = await browser.newContext({ viewport: size, ...more }), page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on('pageerror', (e: Error) => errors.push(e.message));
  await page.goto(url); await page.getByRole('heading', { name: 'Agents', exact: true }).waitFor();
  const now = page.getByRole('region', { name: 'Agents with access' }), form = page.getByRole('dialog', { name: 'Let an agent in' }), log = page.getByRole('region', { name: 'Who did what' }), token = page.getByRole('dialog', { name: /^The token for/ }), sure = page.getByRole('dialog', { name: /^End / });
  const ask = () => page.getByRole('button', { name: 'Let an agent in', exact: true }).click();
  const fill = async (name = 'Label writer') => { if (!await form.count()) await ask(); await form.getByLabel('Name of the agent').fill(name); await form.getByLabel('Exhibition').selectOption('tides'); await form.getByLabel('Title').check(); };
  const make = () => form.getByRole('button', { name: 'Make its token' }).click();
  return { page, context, now, form, log, token, sure, ask, fill, make, errors, text: (): Promise<string> => page.locator('body').innerText(), close: () => context.close() };
}
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`), fullPage: true }); };

test('an owner lets an agent in by keyboard, and its token is shown once', async () => {
  const { page, context, form, token, now, errors, close } = await open(undefined, { permissions: ['clipboard-read', 'clipboard-write'] }), key = (k: string) => page.keyboard.press(k);
  await page.getByRole('button', { name: 'Let an agent in', exact: true }).focus(); await key('Enter'); await form.waitFor();
  await page.keyboard.type('Label writer'); await key('Tab');
  await page.keyboard.type('Tides'); await form.getByLabel('Title').waitFor(); await key('Tab'); await page.keyboard.type('8');
  assert.deepEqual(await form.locator('fieldset').first().locator('label').allTextContents(), ['Title', 'Artist'], 'not the locked date, and not the picture');
  await key('Tab'); await key('Space'); await key('Tab'); await key('Space');
  await form.getByText('With none ticked, it can only clear Artist.').waitFor();
  await key('Tab'); await key('Tab'); await key('Space');
  assert.equal(await form.getByLabel('Sam Ray').isChecked(), true);
  await key('Tab'); await key('Tab'); await key('Enter');
  await token.waitFor();
  const { operationId } = posts[0]!.body; assert.match(operationId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(posts, [{ path: '/api/agents', body: { operationId, client: 'Label writer', draftId: 'tides', fields: ['title', 'artist'], links: { artist: ['sam-ray'] }, hours: 8 } }]);
  assert.equal(await token.evaluate((e: any) => e.contains(document.activeElement)), true, 'the keyboard is with it');
  await key('Escape'); assert.equal(await token.count(), 1, 'Escape would lose it for good');
  await token.getByText('It is shown once.').waitFor();
  await token.getByText(/can change Title and Artist in Tides/).waitFor();
  assert.equal(await form.count(), 0, 'one at a time, so a second can’t push the first away');
  await token.getByRole('button', { name: 'Copy token' }).focus(); await key('Enter'); await token.getByText('Token copied.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), TOKEN);
  await token.getByRole('button', { name: 'Copy settings' }).click(); await token.getByText('Settings copied.').waitFor();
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

test('the settings are for the way Wiblet runs', async () => {
  const { page, token, fill, make, close } = await open(undefined, { permissions: ['clipboard-read', 'clipboard-write'] });
  await page.goto(`${url}#contained`); await page.reload(); await page.getByRole('heading', { name: 'Agents', exact: true }).waitFor();
  await fill(); await make(); await token.getByText('with the path of your own copy of Wiblet').waitFor();
  await token.getByRole('button', { name: 'Copy settings' }).click(); await token.getByText('Settings copied.').waitFor();
  assert.deepEqual(JSON.parse(await page.evaluate(() => navigator.clipboard.readText())), { mcpServers: { wiblet: { command: 'sh', args: ['/path/to/wiblet/apps/server/docker/agent.sh'] } } });
  await close();
});

test('everything is called what the site calls it', async () => {
  const { page, form, log, token, now, make, close } = await open(), says: string[] = [], look = async () => { says.push(await page.locator('body').innerText()); };
  agents = [{ ...one, lent: [{ draftId: 'elsewhere', fields: ['title'] }] }];
  await page.goto(`${url}#shows`); await page.reload(); await now.getByText('Title in a show you can’t open').waitFor(); await look();
  await page.getByRole('button', { name: 'Let an agent in', exact: true }).click(); await form.getByLabel('Name of the agent').fill('Label writer'); await make(); await form.getByText('Choose the show it may work on.').waitFor();
  await form.getByLabel('Show').selectOption('tides'); await form.getByLabel('Title').check(); await look(); await make();
  await token.getByText(/needs the ID of the show,/).waitFor(); await look(); await token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click();
  await log.getByLabel('Show for').selectOption('banks'); await log.getByText('You can’t see who did what in this show now.').waitFor(); await look();
  for (const words of says) assert.doesNotMatch(words, /exhibition/i);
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
  await now.getByText('Title and Artist in Tides. May choose Sam Ray').waitFor();
  const yes = async (press = () => end.click()) => { await press(); await sure.getByRole('button', { name: 'End it' }).click(); };
  await end.click(); await sure.getByRole('button', { name: 'Cancel' }).click(); await sure.waitFor({ state: 'detached' }); assert.equal(posts.length, 0);
  says = { '/api/agents/a-1/end': 503 }; await yes();
  const unsure = page.getByText('The server didn’t give a clear answer, so Example agent may still be able to save. End it again to be sure.');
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
  const at = '2027-01-01T09:30:00Z', agent = { id: 'a-1', client: 'Example agent' }, pat = { id: 'u-pat', name: 'Pat' };
  did = [{ what: 'refused', reason: 'stale', person: jo, agent, operation: 'edit-86' }, { what: 'repeated', revision: 5, person: jo, agent }, { what: 'saved', revision: 5, person: jo, agent }, { what: 'issued', person: jo, agent }, { what: 'refused', reason: 'denied', person: pat }, { what: 'saved', revision: 4, person: { id: 'gone' } },
    ...Array.from({ length: 120 }, (_, n) => ({ what: 'refused', reason: 'invalid', person: pat, operation: `p-${n}` })), { what: 'saved', revision: 1, person: jo, at: undefined }].map((a, n, all) => ({ id: String(all.length - n).padStart(4, '0'), at, ...a }));
  const { page, log, close } = await open(), rows = log.locator('ol > li');
  await rows.nth(99).waitFor(); assert.equal(await rows.count(), 100);
  assert.deepEqual((await rows.locator('div').allTextContents()).slice(0, 6), ['Example agent, an agent let in by Jo Example, sent a change to an older draft, so it wasn’t saved edit-86', 'Example agent, an agent let in by Jo Example, asked again about revision 5. Nothing was added',
    'Example agent, an agent let in by Jo Example, saved revision 5', 'Jo Example let in Example agent', 'Pat wasn’t allowed to save that', 'Someone no longer here saved revision 4']);
  await log.getByRole('button', { name: 'Show older' }).click(); await rows.nth(126).waitFor();
  assert.equal(await rows.count(), 127); await rows.last().getByText('Time not recorded').waitFor();
  // Something new keeps the older ones that are open.
  did.unshift({ id: '0128', at, what: 'saved', revision: 6, person: pat });
  await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await rows.first().getByText('Pat saved revision 6').waitFor(); assert.equal(await rows.count(), 128);
  says = { '/api/exhibitions/tides/activity': 503 }; await page.evaluate(() => { dispatchEvent(new Event('focus')); });
  await log.getByText('Can’t read who did what. What you see may be out of date.').waitFor(); assert.equal(await rows.count(), 128);
  await log.getByLabel('Show for').selectOption('banks'); await log.getByText('You can’t see who did what in this exhibition now.').waitFor(); assert.equal(await rows.count(), 0);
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
  assert.deepEqual(await moved(page, async () => { await form.getByLabel('Exhibition').selectOption('tides'); await form.getByLabel('Title').waitFor(); }), [], 'what can be lent arrives in its own room');
  assert.equal(await form.getByLabel('Sam Ray').isDisabled(), true);
  assert.deepEqual(await moved(page, async () => { await form.getByLabel('Artist').check(); await form.getByLabel('Sam Ray').check(); }), []);
  await form.getByLabel('Name of the agent').fill('Label writer'); says = { 'POST /api/agents': 503 };
  assert.deepEqual(await moved(page, async () => { await make(); await form.getByText(/may have been let in/).waitFor(); }), []);
  says = {}; await make(); await token.waitFor(); await now.getByText('Label writer').waitFor();
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); });
  assert.deepEqual(await moved(page, async () => { await token.getByRole('button', { name: 'Copy token' }).click(); await token.getByText(/copy it yourself/).waitFor(); }), []);
  await token.getByRole('button', { name: 'I’ve kept it, hide it now' }).click();
  says = { '/api/agents/a-1/end': 503 }; await now.getByRole('button', { name: 'End Example agent' }).click();
  assert.deepEqual(await moved(page, async () => { await sure.getByRole('button', { name: 'End it' }).click(); await page.getByText(/may still be able to save/).waitFor(); }), []);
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
  agents[0].client = 'A program with quite a long name, as people do give them';
  const { page, form, token, fill, make, close } = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  const fits = async (what: string) => {
    assert.ok(await page.locator('.wb-agents').evaluate((e: any) => e.scrollWidth <= e.clientWidth && document.documentElement.scrollWidth <= 390), `${what} is no wider than the screen`);
    const small = await page.locator('.wb-app').evaluate((e: any) => [...e.querySelectorAll('button,select,summary,.wb-tick,input:not([type=checkbox])')].filter((x: any) => x.getBoundingClientRect().height < 44).map((x: any) => x.outerHTML.slice(0, 80)));
    assert.deepEqual(small, [], what);
  };
  await page.getByText('A program with quite a long name').waitFor(); await fill(); await form.getByLabel('Artist').check(); await fits('the form'); await shot(page, 'agents-phone');
  assert.ok((await page.getByRole('button', { name: /^End/ }).first().boundingBox()).width < 160, 'a button in a card is as wide as its word');
  await make(); await token.waitFor(); await fits('the token'); await shot(page, 'agents-phone-token');
  await close();
});
