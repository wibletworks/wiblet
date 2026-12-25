import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { freePort } from '../src/checkout.ts';
import { saved } from './editor.ts';

/**
 * The container path in docs/setup.md, from nothing, with images built beforehand and no pull allowed. It uses two
 * Compose projects of its own and removes their containers and volumes, never the ones a person uses.
 */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const root = fileURLToPath(new URL('../../../', import.meta.url));

/** The volumes of the Bridge. */
const images = process.env.WIBLET_IMAGE_PREFIX || 'wiblet-local';
const BRIDGE = ['bridge-database', 'bridge-keeper', ...['dev', 'test', 'production'].flatMap(s => [`seed-${s}`, `records-${s}`, `keeper-${s}`, `bridge-${s}`, `link-${s}`, `visits-${s}`])];
interface Said { code: number; text: string }
/** Of a command that failed only the end is kept: it becomes a message in a public log. */
const run = (command: string, args: string[], env: object = {}) => new Promise<Said>(ok => {
  execFile(command, args, { cwd: root, env: { ...process.env, ...env }, timeout: 120_000 }, (error, out, err) => ok({ code: error ? Number(error.code) || 1 : 0, text: error ? (out + err).slice(-4000) : out + err }));
});
const docker = (...args: string[]) => run('docker', args);
async function project(name: string, env: object = {}) {
  const [PORT, SITE_PORT, DEV_PORT, PRODUCTION_PORT] = [String(await freePort()), String(await freePort()), String(await freePort()), String(await freePort())];
  // `stages` is what the line in `.env` does.
  const ports = { PORT, SITE_PORT, DEV_PORT, PRODUCTION_PORT, COMPOSE_PROFILES: '', WIBLET_SOURCE: '', ...env };
  const compose = (...args: string[]) => run('docker', ['compose', '-p', name, ...args], ports);
  const good = async (...args: string[]) => { const r = await compose(...args); assert.equal(r.code, 0, r.text); return r.text; };
  return {
    stage: (action: string) => run('sh', ['tools/bridge-stage.sh', 'dev', action], { ...ports, COMPOSE_PROJECT_NAME: name }),
    name, stages: () => { ports.COMPOSE_PROFILES = 'stages'; }, url: `http://127.0.0.1:${PORT}/workbench/`, site: `http://127.0.0.1:${SITE_PORT}`, dev: `http://127.0.0.1:${DEV_PORT}`, production: `http://127.0.0.1:${PRODUCTION_PORT}`, compose, good,
    up: () => compose('up', '-d', '--pull', 'never'),
    wiblet: (...args: string[]) => compose('exec', '-T', 'wiblet', 'wiblet', ...args),
    inside: (...args: string[]) => compose('exec', '-T', 'wiblet', ...args),
    async healthy() {
      for (let i = 0; i < 120; i++) { if (/"Health":"healthy"/.test((await compose('ps', '--format', 'json', 'wiblet')).text)) return; await delay(500); }
      assert.fail(`never healthy: ${(await compose('logs', '--tail', '20')).text}`);
    },
    // Compose leaves volumes it didn't make, and one check below puts some in place.
    gone: async () => { await compose('--profile', 'develop', 'down', '--volumes'); await docker('volume', 'rm', '-f', `${name}_private`, `${name}_database`, `${name}_published`, `${name}_published-dev`, `${name}_published-production`, `${name}_draw`, ...BRIDGE.map(v => `${name}_${v}`)); },
  };
}
/** What a host who changed Wiblet sets. The spare one leaves it out. */
const SOURCE = 'https://code.example.test/our-wiblet/tree/v7', source = async (p: { url: string }) => /<meta name="wiblet-source" [^>]*>/.exec(await (await fetch(p.url)).text())?.[0];
const rehearsal = `wiblet-rehearsal-${process.pid}-${Date.now()}`;
const main = await project(rehearsal, { WIBLET_SOURCE: SOURCE }), spare = await project(`${rehearsal}-spare`);
let browser: any;
after(async () => { await browser?.close(); await main.gone(); await spare.gone(); });
await main.gone(); await spare.gone();
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
const type = (p: any, label: string, text: string) => p.getByLabel(label, { exact: true }).fill(text).catch(() => { throw new Error(`${label} could not be typed`); });

test('one command starts it offline, and only this computer can reach it', { timeout: 200_000 }, async () => {
  const up = await main.up();
  assert.equal(up.code, 0, up.text); assert.doesNotMatch(up.text, /Pull|Build/);
  // Straight after, as someone pasting the guide's lines does, while the server is still setting up its database.
  for (const claim of await Promise.all([main.wiblet('claim'), main.wiblet('claim')])) assert.equal(claim.code, 0, claim.text);
  await main.healthy();
  // What docs/setup.md has someone compare when another program may have the port: asked from this computer, not from inside.
  const [, which] = /installation ([0-9a-f]{8})/.exec((await main.wiblet('claim')).text)!;
  assert.equal((await (await fetch(new URL('/api/setup', main.url))).json() as { installation: string }).installation, which);
  assert.equal(await source(main), `<meta name="wiblet-source" content="${SOURCE}" data-is="given" data-version="">`);
  const ps = await main.good('ps', '-a', '--format', 'table {{.Service}}\t{{.State}}\t{{.Ports}}');
  console.log(ps);
  assert.match(ps, /wiblet\s+running\s+127\.0\.0\.1:\d+->4320\/tcp/); assert.match(ps, /site\s+running\s+127\.0\.0\.1:\d+->4322\/tcp/); assert.match(ps, /prepare\s+exited/); assert.doesNotMatch(ps, /->5432/);

  // Nothing private is in what Docker shows about the containers, or in their logs.
  const state = JSON.parse((await main.inside('cat', '/var/lib/wiblet/state.json')).text);
  const secrets = [state.secret, state.database.adminPassword, state.database.identityPassword, state.database.draftsPassword];
  const kept = async (service: string, file: string) => (await main.good('exec', '-T', service, 'cat', file)).trim();
  secrets.push(await kept('keeper', '/var/lib/wiblet-bridge/keeper/password'), JSON.parse(await kept('live', '/var/lib/wiblet-bridge/live/test/database.json')).password, JSON.parse(await kept('live', '/var/lib/wiblet-bridge/live/test/bridge.json')).key.private);
  const { code, text } = await docker('inspect', ...['prepare', 'db', 'wiblet', 'site', 'live', 'keeper', 'bridge-db', 'draw'].map(s => `${main.name}-${s}-1`)); assert.equal(code, 0, text);
  const shown = text + await main.good('logs');
  for (const s of secrets) assert.ok(s.length >= 32 && !shown.includes(s), 'a secret is shown');
  assert.doesNotMatch(shown, /docker\.sock/);
  assert.equal((await main.inside('stat', '-c', '%a %U', '/var/lib/wiblet', '/var/lib/wiblet/state.json')).text, '700 node\n600 node\n');
  assert.equal((await main.inside('id', '-u')).text, '1000\n');
  assert.match((await main.compose('exec', '-T', 'db', 'stat', '-c', '%a', '/var/lib/postgresql/data/password')).text, /^600$/m);

  // No way to the internet, by name or by number. The networks say so, and trying agrees.
  const networks = JSON.parse((await docker('network', 'inspect', `${main.name}_inside`, `${main.name}_front`)).text);
  assert.deepEqual(networks.map((n: any) => [n.Internal, n.Options['com.docker.network.bridge.enable_ip_masquerade']]), [[true, undefined], [false, 'false']]);
  // A program on this computer that listens beyond 127.0.0.1 is another matter. Docker has no setting that keeps a
  // published port and closes this, so it's reported and not judged. docs/setup.md says so.
  const near = createServer(s => s.destroy()); await new Promise<void>(ok => near.listen(0, '0.0.0.0', ok));
  const { port } = near.address() as { port: number }, here = networks[1].IPAM.Config[0].Gateway;
  const out = await main.inside('node', '-e', `const net = require('net'), dns = require('dns/promises');
    const reach = (host, port) => new Promise(ok => { const s = net.connect({ host, port, timeout: 3000 }); s.on('connect', () => { s.destroy(); ok('reached'); }).on('error', e => ok(e.code)).on('timeout', () => { s.destroy(); ok('no answer'); }); });
    Promise.all([reach('1.1.1.1', 443), dns.lookup('registry.npmjs.org').then(() => 'found', e => e.code), reach('${here}', ${port})]).then(r => console.log(r.join(', ')))`);
  near.close();
  const [number, name, computer] = out.text.trim().split(', ');
  console.log(`From inside: a public address, ${number}. A public name, ${name}. A program on this computer that listens beyond 127.0.0.1, ${computer}.`);
  assert.ok(computer, out.text); assert.doesNotMatch(`${number} ${name}`, /reached|found/);
  assert.notEqual((await main.compose('exec', '-T', 'db', 'getent', 'hosts', 'registry.npmjs.org')).code, 0);
});

test('claim, empty inventory, broken import, import, first exhibition, and a restart', { timeout: 200_000 }, async () => {
  browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(main.url);
  await page.getByText('docker compose exec wiblet wiblet claim', { exact: true }).waitFor();
  const claiming = (await main.wiblet('claim')).text, code = /^\S+/.exec(claiming)![0];
  await page.getByText(/installation [0-9a-f]{8}/.exec(claiming)![0], { exact: true }).waitFor();
  await type(page, 'Code', code); await page.getByRole('button', { name: 'Go on' }).click(); await type(page, 'Your name', ada.name); await type(page, 'Email', ada.email); await type(page, 'Password', ada.password);
  await page.getByRole('button', { name: 'Claim it' }).click();
  await page.getByRole('heading', { name: 'Where does your site come from?' }).waitFor(); await page.goto(`${main.url}#/installation`);
  await page.getByRole('heading', { name: 'General', level: 1, exact: true }).waitFor();
  const inventory = () => page.getByRole('region', { name: 'This installation' }).locator('.wb-setting').evaluateAll((rows: any[]) => rows.flatMap(r => [r.querySelector('b').textContent, r.querySelector('.wb-control').textContent])) as Promise<string[]>;
  assert.deepEqual(await inventory(), ['Site', 'None yet', 'Plugins', 'None installed', 'Source', 'Source code']);

  await main.inside('sh', '-c', "cp -r projects/gallery /tmp/broken; sed -i 's#components/cover.ts#components/covr.ts#' /tmp/broken/template/site.ts");
  const broken = await main.wiblet('import', '/tmp/broken');
  console.log(broken.text.trim());
  assert.equal(broken.code, 1); assert.match(broken.text, /site\.ts:1:23: There is no \.\/components\/covr\.ts/);
  await page.reload(); await page.getByRole('heading', { name: 'General', level: 1, exact: true }).waitFor();
  assert.deepEqual((await inventory())[1], 'None yet');

  const said = await main.wiblet('import', 'projects/gallery');
  console.log(said.text.trim());
  assert.equal(said.code, 0, said.text);
  await page.goto(main.url); await page.getByRole('link', { name: 'There are none yet.' }).click(); await page.getByRole('button', { name: 'New exhibition' }).click(); await page.getByLabel('Title of the new exhibition').fill('Salt paper');
  await page.getByRole('button', { name: 'Create exhibition' }).click();
  const heading = () => page.frameLocator('iframe').getByRole('heading', { name: 'Salt paper', level: 1 }).waitFor();
  await heading();

  await main.good('down'); // The volumes stay.
  assert.equal((await main.up()).code, 0); await main.healthy();
  await page.reload(); await heading();
  const owned = (await main.wiblet('claim')).text, name = (await page.evaluate("fetch('/api/setup').then(r => r.json())")).installation;
  assert.ok(owned.startsWith(`Installation ${name} has an owner already`), owned);
  const logs = await main.good('logs');
  assert.ok(!logs.includes(code) && !logs.includes(ada.password));
});

test('the owner publishes to the test site, which has nothing private and stays up without the rest', { timeout: 200_000 }, async () => {
  const visit = async (path: string) => { const r = await fetch(main.site + path); return { status: r.status, text: await r.text() }; };
  assert.equal((await visit('/')).status, 503);
  const said = await main.wiblet('publishing');
  console.log(said.text.trim());
  assert.equal(said.code, 0, said.text); assert.ok(said.text.includes(`${main.site}/`));
  assert.equal((await visit('/exhibitions/salt-paper')).status, 404);

  const page = browser.contexts()[0].pages()[0];
  await page.reload();
  await page.getByRole('link', { name: 'Review and publish' }).click();
  await page.getByRole('button', { name: /^Publish \d+ changes? to Test site$/ }).click();
  await page.getByRole('heading', { name: 'Published and checked' }).waitFor(); // Read back from one container by the other.

  // It can read the pages, change none of them, and find neither the private files nor the database.
  const there = (script: string) => main.compose('exec', '-T', 'site', 'sh', '-c', script);
  assert.equal((await there('test -r /var/lib/wiblet-published/test/pointer.json')).code, 0);
  assert.match((await there('touch /var/lib/wiblet-published/test/x')).text, /Read-only file system/);
  assert.equal((await there('ls -A /var/lib/wiblet /database')).text.replace(/\s|\/var\/lib\/wiblet:|\/database:/g, ''), '');
  assert.notEqual((await there('getent hosts db')).code, 0);

  await main.good('stop', 'wiblet', 'db');
  const list = await visit('/exhibitions');
  assert.equal(list.status, 200); assert.match(list.text, /Salt paper/);
  const [path] = /\/exhibitions\/[\w-]+/.exec(list.text.split('<ul')[1]!)!;
  assert.match((await visit(path)).text, /<h1[^>]*>Salt paper<\/h1>/);
  assert.equal((await main.up()).code, 0); await main.healthy();
});

test('an agent connects from this computer with the settings on the screen, and hears when Wiblet stops', { timeout: 100_000 }, async t => {
  const page = browser.contexts()[0].pages()[0], opened = (name: string) => page.getByRole('dialog', { name });
  await page.goto(`${main.url}#/agents`); await page.getByRole('button', { name: 'Let an agent in', exact: true }).click();
  const form = opened('Let an agent in');
  await form.getByLabel('Name of the agent').fill('Example agent'); await form.getByLabel('Only some of it').check(); await form.getByLabel('Salt paper').check(); await form.getByRole('button', { name: 'Make its token' }).click();
  const shown = opened('The token for Example agent'), token: string = await shown.getByLabel('Token', { exact: true }).inputValue();
  const { command, args, env } = JSON.parse(await shown.locator('details pre').textContent()).mcpServers.wiblet;
  assert.equal(await shown.locator('li > div > pre').nth(1).textContent(), 'claude mcp add --scope user wiblet -- sh "$PWD/apps/server/docker/agent.sh"');
  assert.deepEqual([command, args, env], ['sh', ['/path/to/wiblet/apps/server/docker/agent.sh'], undefined]);

  const dir = mkdtempSync(join(tmpdir(), 'wiblet-agent-')), file = join(dir, 'token'); writeFileSync(file, `${token}\n`, { mode: 0o600 });
  // From another folder, as a client does. The project’s name is only this check’s own.
  const child = spawn(command, [args[0].replace('/path/to/wiblet/', root)], { stdio: 'pipe', cwd: dir, env: { ...process.env, COMPOSE_PROJECT_NAME: main.name, WIBLET_AGENT_TOKEN_FILE: file } });
  t.after(() => { child.kill(); rmSync(dir, { recursive: true }); });
  let err = ''; child.stderr.on('data', d => { err += d; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator](); let next = 0;
  const ask = async (method: string, params: object) => { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++next, method, params })}\n`); const { value } = await lines.next(); assert.ok(value, err); return JSON.parse(value).result; };
  const tool = async (name: string, given: object) => (await ask('tools/call', { name, arguments: given })).structuredContent;
  assert.equal((await ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'fixture', version: '1' } })).serverInfo.name, 'wiblet');
  const found = (await tool('core_entries_find_v1', {})).entries; assert.deepEqual(found.map((e: any) => e.title), ['Salt paper'], 'only what it was let in to'); const { draftId } = found[0];
  assert.ok((await tool('core_schema_read_v1', { draftId })).fields.some((f: any) => f.id === 'summary'));
  const { draft } = JSON.parse(await page.evaluate(`fetch('/api/exhibitions/${draftId}/draft').then(r => r.text())`));
  assert.deepEqual(await tool('core_entry_save_v1', { draftId, operationId: 'first', baseRevision: (await tool('core_entry_read_v1', { draftId })).revision, fields: { summary: 'Set by an agent.' } }), { status: 'saved', revision: draft.revision + 1, operationId: 'first' });

  const { code, text } = await docker('inspect', `${main.name}-wiblet-1`); assert.equal(code, 0, text);
  const seen = text + await main.good('logs') + await main.good('top') + (await run('ps', ['-eo', 'args'])).text;
  assert.ok(seen.includes('stdio.ts') && !seen.includes(token), 'the token is only in the input');
  const gone = once(child, 'exit');
  await main.good('stop', 'wiblet'); await gone; assert.match(err, /container isn’t running, or has stopped/);
  assert.equal((await main.up()).code, 0); await main.healthy();
});

test('a newer version of the project keeps what is there, and an open page takes it up', { timeout: 200_000 }, async () => {
  const page = browser.contexts()[0].pages()[0], visit = async (path: string) => (await fetch(main.site + path)).text();
  await page.setViewportSize({ width: 1280, height: 900 }); // On a phone the fields wait behind a button.
  await page.goto(`${main.url}#/exhibitions`);
  await page.getByRole('main').getByRole('link', { name: /Salt paper/ }).click();
  await page.getByRole('textbox', { name: 'Room', exact: true }).fill('Upper loft');
  await page.waitForTimeout(700); await saved(page);
  const before = await visit('/visit');
  await main.inside('sh', '-c', `cp -r projects/gallery /tmp/next; sed -i 's/"label": "Room"/"label": "Space"/' /tmp/next/wiblet.json; sed -i 's/one kettle/two kettles/' /tmp/next/template/site.ts`);
  assert.match((await main.wiblet('import', '/tmp/next')).text, /run wiblet update \/tmp\/next/);
  const shown = await main.wiblet('update', '/tmp/next');
  console.log(shown.text.trim());
  assert.equal(shown.code, 0, shown.text); assert.match(shown.text, /Room is now called Space\./);
  const code = /wiblet update \/tmp\/next ([0-9a-f]{8})/.exec(shown.text)![1]!;
  assert.equal((await main.wiblet('update', '/tmp/next', '00000000')).code, 1);
  assert.equal(await page.getByRole('textbox', { name: 'Room', exact: true }).inputValue(), 'Upper loft', 'nothing has changed yet');
  const done = await main.wiblet('update', '/tmp/next', code);
  assert.equal(done.code, 0, done.text); assert.match(done.text, /everything people made here is kept/);
  assert.equal(await page.getByRole('textbox', { name: 'Space', exact: true }).inputValue(), 'Upper loft', 'without a reload');
  assert.match((await main.wiblet('update', '/tmp/next', code)).text, /from these same files/);
  assert.equal(await visit('/visit'), before, 'visitors see it once it is published');
});

test('three stages, two of them private, each in a container that has only its own pages', { timeout: 200_000 }, async () => {
  const page = browser.contexts()[0].pages()[0], other = await browser.contexts()[0].newPage(), stranger = async (origin: string, path: string) => { const r = await fetch(origin + path); return [r.status, await r.text()] as const; };
  const list = (await stranger(main.site, '/exhibitions'))[1], [path] = /\/exhibitions\/[\w-]+/.exec(list.split('<ul')[1]!)!;
  const said = await main.wiblet('stages');
  console.log(said.text.trim());
  assert.equal(said.code, 0, said.text); assert.doesNotMatch(said.text, /still shows/, 'the site that is running already asks its folder each time');
  main.stages();
  // A plain build includes Test. The two additional image pairs are built only when the stages are enabled.
  await main.good('build', 'site-dev', 'bridge-db-dev', 'site-production', 'bridge-db-production');
  const enabled = await main.up(); assert.equal(enabled.code, 0, enabled.text); await main.healthy();
  for (let i = 0; i < 60 && await stranger(main.production, '/').then(() => false, () => true); i++) await delay(250);
  // Test keeps what it had, and shows it to nobody who hasn’t come from Wiblet.
  for (const origin of [main.site, main.dev]) for (const at of [path!, '/', '/nothing']) { const [status, text] = await stranger(origin, at); assert.equal(status, 401); assert.match(text, /This site is private/); }
  assert.deepEqual([(await stranger(main.production, '/'))[0], (await stranger(main.production, path!))[0]], [200, 404]);
  // An ordinary link in the browser that is signed in, through both servers, and the cookie comes along.
  await other.goto(new URL('/open/test', main.url).href);
  assert.equal(new URL(other.url()).origin, main.site); assert.doesNotMatch(other.url(), /-\/|\?/);
  await other.goto(main.site + path); await other.getByRole('heading', { name: 'Salt paper', level: 1 }).waitFor();
  await other.goto(new URL('/open/production', main.url).href); assert.equal(other.url(), `${main.production}/`);

  // What drew all of these has no network, no secret and nothing it could change but its socket.
  const room = await main.compose('exec', '-T', 'draw', 'sh', '-c', 'find /var/lib/wiblet /var/lib/wiblet-draw /database /var/lib/wiblet-published /var/lib/wiblet-bridge /var/lib/wiblet-links -type f -o -type s; env | grep -ci wiblet; tail -n +3 /proc/net/dev | cut -d: -f1; touch /app/x');
  assert.match(room.text, /^\/var\/lib\/wiblet-draw\/draw\.sock\n0\n *lo\n.*Read-only file system/);
  // Each has one folder, which it can’t change, and no way to the others’.
  for (const [service, folder] of [['site', 'published/test'], ['site-dev', 'stages/dev/dev'], ['site-production', 'stages/production/production']] as const) {
    const has = await main.compose('exec', '-T', service, 'sh', '-c', `find /var/lib/wiblet /database /var/lib/wiblet-published /var/lib/wiblet-stages -name pointer.json; touch /var/lib/wiblet-${folder}/x`);
    assert.match(has.text, new RegExp(`^/var/lib/wiblet-${folder}/pointer\\.json\n.*Read-only file system`)); assert.equal(has.text.split('pointer.json').length, 2);
  }
  // Without management, and after a start of its own, the one who was let in still is and a stranger still isn’t.
  await main.good('stop', 'wiblet', 'db'); await main.good('restart', 'site');
  for (let i = 0; i < 60 && await stranger(main.site, '/').then(() => false, () => true); i++) await delay(250);
  await other.goto(main.site + path); await other.getByRole('heading', { name: 'Salt paper', level: 1 }).waitFor();
  assert.equal((await stranger(main.site, path!))[0], 401);
  await other.close();
  assert.equal((await main.up()).code, 0); await main.healthy(); await page.reload();
});

test('each stage has a live side of its own, which nothing on a network leads to, and the pages need none of it', { timeout: 200_000 }, async () => {
  const stands = async () => (await main.wiblet('bridge')).text;
  for (let i = 0; i < 40 && (await stands()).split('nothing is open').length < 4; i++) await delay(500);
  console.log((await stands()).trim());
  for (const [service, stage] of [['live', 'test'], ['live-dev', 'dev'], ['live-production', 'production']] as const) {
    const has = await main.compose('exec', '-T', service, 'sh', '-c', `find /var/lib/wiblet /var/lib/wiblet-bridge /var/lib/wiblet-links /var/lib/wiblet-visits /database -type f -o -type s | sort; for n in db wiblet site; do getent hosts $n; done; cat /proc/net/tcp /proc/net/tcp6 | awk '$4 == "0A"' | grep -v 0B00007F | wc -l`);
    assert.equal(has.code, 0);
    assert.equal(has.text, `/var/lib/wiblet-bridge/live/${stage}/bridge.json\n/var/lib/wiblet-bridge/live/${stage}/database.json\n/var/lib/wiblet-bridge/live/${stage}/secrets.json\n/var/lib/wiblet-links/${stage}/live.sock\n/var/lib/wiblet-visits/${stage}/visits.sock\n0\n`, 'its own three files and its own two sockets, and it listens nowhere');
    const sealing = `/var/lib/wiblet-bridge/live/${stage}/secrets.json`;
    // Check the metadata inside this disposable stage. Never print its private key or file contents.
    const own = await main.compose('exec', '-T', service, 'node', '-e', `try {
      const fs = require('node:fs'), [path, stage] = process.argv.slice(1), stat = fs.lstatSync(path);
      const seal = JSON.parse(fs.readFileSync(path, 'utf8'));
      if (!stat.isFile() || (stat.mode & 0o777) !== 0o600 || stat.uid !== process.getuid() || seal.format !== 1 || seal.stage !== stage) process.exitCode = 1;
    } catch { process.exitCode = 1; }`, sealing, stage);
    assert.equal(own.code, 0, `${stage} owns a private sealing file for that stage`);
    const pages = stage === 'test' ? 'site' : `site-${stage}`;
    for (const outsider of ['wiblet', pages]) {
      assert.equal((await main.compose('exec', '-T', outsider, 'sh', '-c', 'test ! -r "$1"', 'check', sealing)).code, 0, `${outsider} cannot read the ${stage} sealing file`);
    }
  }
  for (const [service, no] of [['wiblet', 'bridge-db'], ['wiblet', 'live'], ['site', 'bridge-db'], ['site', 'live'], ['keeper', 'db'], ['keeper', 'wiblet']] as const) assert.notEqual((await main.compose('exec', '-T', service, 'getent', 'hosts', no)).code, 0, `${service} finds no ${no}`);
  assert.match((await main.compose('exec', '-T', 'wiblet', 'sh', '-c', 'ls /var/lib/wiblet-bridge/live/test; touch /var/lib/wiblet-links/test/x')).text, /Read-only file system/);

  // A stage’s pages reach its live side, which has nothing open. With that stopped, the same is said.
  const sends = async () => { const r = await fetch(`${main.production}/-/forms/enquiry/${'ab'.repeat(8)}`, { method: 'POST', headers: { origin: main.production }, body: new URLSearchParams({ message: 'Hello' }) }); return [r.status, /can’t confirm/.test(await r.text())]; };
  assert.deepEqual(await sends(), [503, true]);
  const front = await main.compose('exec', '-T', 'site-production', 'sh', '-c', 'find /var/lib/wiblet-visits /var/lib/wiblet-links /var/lib/wiblet-bridge -type s; touch /var/lib/wiblet-visits/production/x'); assert.match(front.text, /^\/var\/lib\/wiblet-visits\/production\/visits\.sock\n.*Read-only file system/);

  for (const [service, no] of [['site-dev', 'site-production'], ['keeper-dev', 'bridge-db-production'], ['live-dev', 'bridge-db'], ['live-production', 'bridge-db-dev']] as const) {
    assert.notEqual((await main.compose('exec', '-T', service, 'getent', 'hosts', no)).code, 0, `${service} finds no ${no}`);
  }
  const production = ['site-production', 'bridge-db-production', 'keeper-production', 'live-production'];
  const processes = async () => (await docker('inspect', '--format', '{{.Id}} {{.Image}} {{.State.StartedAt}}', ...production.map(s => `${main.name}-${s}-1`))).text;
  const sql = (query: string) => main.good('exec', '-T', 'bridge-db-production', 'psql', '-U', 'postgres', '-d', 'wiblet_production', '-Atc', query);
  const pages = async () => (await fetch(main.production)).text();
  const pairing = async () => main.good('exec', '-T', 'live-production', 'sha256sum', '/var/lib/wiblet-bridge/live/production/bridge.json', '/var/lib/wiblet-bridge/live/production/secrets.json');
  const before = await processes(), release = await pages(), keys = await pairing();
  assert.equal(before.trim().split('\n').length, 4);
  await sql("INSERT INTO live.attempts VALUES ('synthetic','abcdefghijklmnop',gen_random_uuid(),now(),decode(repeat('00',32),'hex'),'fixture','test',false)");
  const records = () => sql("SELECT name,stage,receipt FROM live.bridge CROSS JOIN live.attempts WHERE form='synthetic'");
  const receipt = await records(); assert.match(receipt, /production/);
  for (const action of ['stop', 'build', 'up']) {
    const result = await main.stage(action); assert.equal(result.code, 0, result.text);
    assert.equal(await processes(), before); assert.equal(await pages(), release); assert.ok(await pairing() === keys, 'Production pairing and sealing files are unchanged'); assert.equal(await records(), receipt);
    assert.match(await stands(), /Production: runs/);
  }
  for (let i = 0; i < 40 && !/Development: runs/.test(await stands()); i++) await delay(500);
  assert.match(await stands(), /Development: runs/);
  // Only this disposable Development database is lost. Its paired files stay. No new cluster starts.
  assert.equal((await main.stage('stop')).code, 0);
  await main.good('rm', '-f', 'bridge-db-dev', 'prepare-dev');
  assert.equal((await docker('volume', 'rm', `${main.name}_records-dev`)).code, 0);
  const refused = await main.stage('up'); assert.notEqual(refused.code, 0); assert.match(refused.text, /mismatched Bridge/);
  assert.equal(await main.good('ps', '-q', 'bridge-db-dev'), '');
  assert.equal(await processes(), before); assert.equal(await pages(), release); assert.equal(await records(), receipt);
  assert.match(await stands(), /Test site: runs[\s\S]*Production: runs/);
  await main.good('stop', 'keeper-production', 'bridge-db-production', 'live-production');
  assert.equal(await pages(), release); await main.healthy(); assert.deepEqual(await sends(), [503, true]);
  assert.match(await stands(), /Production: doesn’t run\./);
});

test('a first start cut short carries on', { timeout: 200_000 }, async () => {
  // Keep its volumes for comparison below. Release its networks before creating another installation.
  await main.good('down');
  assert.equal((await spare.compose('up', '--pull', 'never', 'prepare')).code, 0);
  // Every other program in the container is killed as soon as PostgreSQL has begun to make its files.
  const cut = await docker('run', '--rm', '--network', 'none', '-v', `${spare.name}_database:/var/lib/postgresql/data`, '--entrypoint', 'sh', `${images}-database`, '-c',
    'wiblet-database postgres & while [ ! -e $PGDATA/PG_VERSION ]; do :; done; kill -9 -1; sleep 1; test ! -e $PGDATA/wiblet-ready && exit 9');
  assert.equal(cut.code, 9, cut.text);
  const again = await spare.up();
  assert.equal(again.code, 0, again.text); await spare.healthy();
  assert.equal(await source(spare), '<meta name="wiblet-source" content="https://github.com/wibletworks/wiblet" data-is="unknown" data-version="">', 'an image has no Git, so it claims no version');
  const logs = await spare.good('logs', 'prepare', 'db');
  assert.match(logs, /Carrying on with a first start that did not finish/); assert.match(logs, /The first setup was interrupted/);
  assert.match((await spare.wiblet('claim')).text, /^([0-9A-Z]{4}-){2}[0-9A-Z]{4}\n/);
});

test('one volume without the other, or a stranger’s, is refused and left alone', { timeout: 300_000 }, async () => {
  const volume = (p: string, v: string) => `${p}_${v}`;
  /** A new volume with what another holds. */
  const copy = async (one: string, two: string) => { const r = await docker('run', '--rm', '--network', 'none', '--user', '0', '--entrypoint', 'sh', '-v', `${one}:/one:ro`, '-v', `${two}:/two`, `${images}-app`, '-c', 'cp -a /one/. /two/'); assert.equal(r.code, 0, r.text); };
  const refused = async (says: RegExp) => {
    const up = await spare.up();
    assert.notEqual(up.code, 0); assert.match(up.text, /prepare.*exit 1/);
    const logs = await spare.good('logs', 'prepare');
    console.log(logs.trim()); assert.match(logs, says); assert.match(logs, /Nothing was changed/);
    assert.equal((await spare.compose('ps', '-q')).text, '', 'neither the database nor the server started');
    await spare.good('down');
  };
  await spare.good('down');
  const [priv, data] = [volume(spare.name, 'private'), volume(spare.name, 'database')], held = `${spare.name}-held`;
  try {
    await docker('volume', 'create', held); await copy(data, held);
    await docker('volume', 'rm', data);
    await refused(/has been used, but its database volume is missing or empty/);
    // Another installation's database in its place.
    await copy(volume(main.name, 'database'), data);
    await refused(/belongs to another installation/);
    // Its own back again, but the private files gone.
    await docker('volume', 'rm', data); await docker('volume', 'create', data); await copy(held, data);
    const kept = `${spare.name}-kept`;
    await docker('volume', 'create', kept); await copy(priv, kept); await docker('volume', 'rm', priv);
    await refused(/private files is missing or empty/);
    await docker('volume', 'rm', priv); await docker('volume', 'create', priv); await copy(kept, priv); await docker('volume', 'rm', kept);
    assert.equal((await spare.up()).code, 0); await spare.healthy();
  } finally { await docker('volume', 'rm', held); await docker('volume', 'rm', `${spare.name}-kept`); }
});

test('the project tools work in the container with no database', { timeout: 100_000 }, async () => {
  const tool = (...args: string[]) => run('docker', ['run', '--rm', '--network', 'none', '-v', `${join(root, 'projects')}:/app/projects:ro`, `${images}-app`, 'wiblet', ...args]);
  assert.match((await tool('check', 'projects/gallery')).text, /Ninefold Yard is sound\. 5 pages/);
  assert.match((await tool('build', 'projects/gallery', '/tmp/build')).text, /5 pages, digest [0-9a-f]{64}/);
  const within = await run('docker', ['run', '--rm', '--read-only', '--network', 'none', '-e', 'WIBLET_PRIVATE=/var/lib/wiblet', '-v', `${join(root, 'projects')}:/app/projects:ro`, `${images}-app`, 'sh', '-c', 'wiblet preview projects/gallery; wiblet build projects/gallery']);
  assert.match(within.text, /PROJECT=projects\/gallery docker compose up preview/); assert.match(within.text, /Nothing can be written to projects\/gallery\/dist from here[^]*exec wiblet wiblet build projects\/gallery \/tmp\/build/);
  const PREVIEW_PORT = String(await freePort()), preview = (...args: string[]) => run('docker', ['compose', '-p', spare.name, ...args], { PREVIEW_PORT });
  const up = await preview('up', '-d', '--pull', 'never', 'preview');
  assert.equal(up.code, 0, up.text);
  for (let i = 0; i < 60; i++) { const page = await fetch(`http://127.0.0.1:${PREVIEW_PORT}/exhibitions/paper-weather`).then(r => r.text(), () => ''); if (page.includes('Paper weather')) return; await delay(250); }
  assert.fail((await preview('logs', 'preview')).text);
});
