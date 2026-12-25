// A rehearsal, never an upgrade of the operator's installation. See README.md.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { cpSync, mkdtempSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to the folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
const launch = () => chromium.launch(process.env.WIBLET_CHROMIUM_EXECUTABLE ? { executablePath: process.env.WIBLET_CHROMIUM_EXECUTABLE } : {});
// Catch a missing or incompatible browser before it creates any container state.
await (await launch()).close();
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
const revision = ref => git('rev-parse', '--verify', `${ref}^{commit}`);
const before = revision(process.argv[2] ?? 'e678815'), after = revision(process.argv[3] ?? 'HEAD');
assert.notEqual(before, after, 'choose two different revisions');
execFileSync('git', ['-C', repo, 'merge-base', '--is-ancestor', before, after]);
const name = `wiblet-upgrade-${randomBytes(5).toString('hex')}`;
const work = mkdtempSync(join(tmpdir(), `${name}-`));
const backup = join(work, 'backup'); mkdirSync(backup, { mode: 0o700 });
const old = join(work, 'old'), next = join(work, 'next');
const freePort = () => new Promise((ok, fail) => {
  const s = createServer().once('error', fail).listen(0, '127.0.0.1', () => {
    const { port } = s.address(); s.close(() => ok(port));
  });
});
const ports = {};
for (const key of ['PORT', 'SITE_PORT', 'DEV_PORT', 'PRODUCTION_PORT', 'PREVIEW_PORT', 'COPIES_PORT']) {
  do { ports[key] = String(await freePort()); } while (Object.entries(ports).some(([k, v]) => k !== key && v === ports[key]) || Number(ports[key]) < 10000);
}
const origin = `http://127.0.0.1:${ports.PORT}`, url = `${origin}/workbench/`;
const stageUrls = Object.fromEntries([['Development', 'DEV_PORT'], ['Test site', 'SITE_PORT'], ['Production', 'PRODUCTION_PORT']].map(([stage, key]) => [stage, `http://127.0.0.1:${ports[key]}`]));
const env = { ...process.env, ...ports, COMPOSE_PROFILES: 'stages', WIBLET_SOURCE: '' };
for (const key of Object.keys(env)) if (/^COMPOSE_/.test(key) && key !== 'COMPOSE_PROFILES') delete env[key];
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 120_000, env, ...opts });
const docker = (...args) => run('docker', args);
const endpoint = env.DOCKER_HOST || JSON.parse(docker('context', 'inspect', docker('context', 'show').trim()))[0].Endpoints.docker.Host;
assert.ok(endpoint.startsWith('unix://'), 'choose a local Unix-socket Docker context for this rehearsal');
function exportTree(ref, destination) {
  mkdirSync(destination); const tar = join(work, `${ref}.tar`);
  execFileSync('git', ['-C', repo, 'archive', '-o', tar, ref]); run('tar', ['-xf', tar, '-C', destination]);
}
function configuration(dir, version, project = name) {
  const tags = { app: `${name}-app:${version}`, database: `${name}-database:${version}` };
  const base = ['compose', '--env-file', '/dev/null', '-p', project, '-f', join(dir, 'compose.yaml')];
  const config = JSON.parse(docker(...base, '--profile', '*', 'config', '--format', 'json'));
  const services = Object.fromEntries(Object.entries(config.services).map(([service, spec]) => {
    assert.ok(['wiblet-local-app', 'wiblet-local-database'].includes(spec.image), `unexpected image for ${service}`);
    return [service, { image: spec.image.endsWith('-database') ? tags.database : tags.app }];
  }));
  const override = join(work, `${project}-${version}.json`);
  writeFileSync(override, JSON.stringify({ services }), { mode: 0o600 });
  const args = [...base, '-f', override];
  const rendered = JSON.parse(docker(...args, '--profile', '*', 'config', '--format', 'json'));
  assert.equal(rendered.name, project);
  for (const service of Object.values(rendered.services)) {
    assert.ok(Object.values(tags).includes(service.image));
    for (const p of service.ports ?? []) assert.equal(p.host_ip, '127.0.0.1', 'only the host may reach a rehearsal');
    for (const mount of service.volumes ?? []) if (mount.type === 'bind') assert.ok(mount.source.startsWith(`${dir}/`), 'only exported code may be mounted');
  }
  for (const v of Object.values(rendered.volumes)) assert.ok(!v.external && v.name.startsWith(`${project}_`), 'volumes must belong only to this project');
  const compose = (...tail) => docker(...args, ...tail);
  return { dir, tags, project, compose, rendered, wiblet: (...tail) => compose('exec', '-T', 'wiblet', 'wiblet', ...tail),
    async healthy() {
      for (let i = 0; i < 120; i++) {
        if (/"Health":"healthy"/.test(compose('ps', '--format', 'json', 'wiblet'))) return;
        await delay(750);
      }
      throw Error('Server never became healthy. Inspect the rehearsal project only.');
    },
    up: () => compose('up', '-d', '--no-build', '--pull', 'never'),
  };
}
function build(config) {
  for (const [target, tag] of [['wiblet', config.tags.app], ['database', config.tags.database]]) {
    // Never build or retag the image that the documented installation uses.
    const proc = spawnSync('docker', ['build', '--target', target, '-t', tag, config.dir], { cwd: config.dir, env, stdio: 'inherit', timeout: 900_000 });
    assert.equal(proc.status, 0, `build failed: ${tag}`);
  }
}
function saveVolumes(config) {
  const volumes = docker('volume', 'ls', '--filter', `label=com.docker.compose.project=${config.project}`, '--format', '{{.Name}}').trim().split('\n').filter(Boolean);
  assert.ok(volumes.length > 0);
  for (const full of volumes) {
    assert.ok(full.startsWith(`${config.project}_`));
    const suffix = full.slice(config.project.length + 1);
    docker('run', '--rm', '--network', 'none', '--user', '0', '--entrypoint', 'sh', '-v', `${full}:/one:ro`, '-v', `${backup}:/backup`, config.tags.app, '-c', 'tar -cf "$1" -C /one .', 'archive', `/backup/${suffix}.tar`);
  }
  const suffixes = volumes.map(v => v.slice(config.project.length + 1));
  assert.ok(suffixes.includes('private') && suffixes.includes('database'));
  writeFileSync(join(backup, 'volumes.json'), JSON.stringify(suffixes), { mode: 0o600 });
  writeFileSync(join(backup, 'configuration.json'), JSON.stringify({ before, after, ports, tags: config.tags }), { mode: 0o600 });
  cpSync(join(config.dir, 'projects/gallery'), join(backup, 'gallery'), { recursive: true });
  return suffixes;
}
function restoreVolumes(config, suffixes) {
  // Compose creates new volumes belonging to this other project; no existing volume is removed or overwritten.
  config.compose('create', '--no-build', '--pull', 'never');
  for (const suffix of suffixes) {
    const wanted = `${config.project}_${suffix}`;
    assert.ok(Object.values(config.rendered.volumes).some(v => v.name === wanted));
    docker('run', '--rm', '--network', 'none', '--user', '0', '--entrypoint', 'sh', '-v', `${wanted}:/one`, '-v', `${backup}:/backup:ro`, config.tags.app, '-c', 'test -z "$(ls -A /one)" && tar -xf "$1" -C /one', 'restore', `/backup/${suffix}.tar`);
  }
}
const ada = { name: 'Ada Upgrade Example', email: 'ada@example.test', password: 'synthetic words for ada upgrade' };
const bo = { name: 'Bo Upgrade Example', email: 'bo@example.test', password: 'synthetic words for bo upgrade' };
const title = 'Salt paper upgrade', draftText = 'Unpublished after the earlier release.';
async function assertInstallation(config, id) {
  let owner;
  try { owner = config.wiblet('claim'); } catch (e) { owner = `${e.stdout ?? ''}${e.stderr ?? ''}`; }
  assert.match(owner, /^Installation [0-9a-f]{8} has an owner already/);
  assert.equal((await (await fetch(`${origin}/api/setup`)).json()).installation, id);
}
const fill = (p, label, content) => p.getByLabel(label, { exact: true }).fill(content);
const press = (p, label) => p.getByRole('button', { name: label, exact: typeof label === 'string' }).click();
const heading = (p, name) => p.getByRole('heading', { name, exact: typeof name === 'string' }).first().waitFor();
const nav = (p, name) => p.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
async function enter(browser, who) {
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); p.setDefaultTimeout(25_000); await p.goto(url);
  await fill(p, 'Email', who.email); await fill(p, 'Password', who.password); await press(p, 'Sign in'); await nav(p, 'Exhibitions').waitFor(); return p;
}
async function openEntry(p, id) { await p.goto(`${url}#/exhibitions/${id}`); await p.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor(); }
async function saved(p) { await delay(700); await p.locator('.wb-bar .wb-state').getByText('Saved', { exact: true }).waitFor(); }
async function publish(p, stage) {
  await p.getByRole('link', { name: 'Review and publish' }).click();
  await p.getByRole('group', { name: 'Where the changes go' }).getByRole('button', { name: stage, exact: true }).click();
  await press(p, new RegExp(`^Publish \\d+ changes? to ${stage}$`)); await heading(p, 'Published and checked');
}
async function stagePage(browser, stage, id, owner) {
  const page = await owner.context().newPage();
  const key = { 'Development': 'dev', 'Test site': 'test', 'Production': 'production' }[stage];
  await page.goto(`${origin}/open/${key}`);
  const result = await page.request.get(`${stageUrls[stage]}/exhibitions/${id}`);
  assert.equal(result.status(), 200, stage); const text = await result.text(); await page.close(); return text;
}

let browser;
console.log(`Rehearsal ${name}\nScratch: ${work}\nFrom ${before}\nTo ${after}`);
try {
  exportTree(before, old); exportTree(after, next);
  const older = configuration(old, 'before'), newer = configuration(next, 'after');
  build(older); build(newer);
  older.up(); await older.healthy(); browser = await launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); p.setDefaultTimeout(25_000);
  const claim = older.wiblet('claim'), code = /^\S+/.exec(claim)[0], installation = /installation ([0-9a-f]{8})/.exec(claim)[1];
  assert.equal((await (await fetch(`${origin}/api/setup`)).json()).installation, installation, 'the right isolated installation answers');
  await p.goto(url); await fill(p, 'Code', code); await fill(p, 'Your name', ada.name); await fill(p, 'Email', ada.email); await fill(p, 'Password', ada.password); await press(p, 'Claim it'); await heading(p, 'General');
  older.wiblet('import', 'projects/gallery'); await p.reload(); await nav(p, 'Exhibitions').click(); await press(p, 'New exhibition'); await fill(p, 'Title of the new exhibition', title); await press(p, 'Create exhibition'); await p.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
  const id = new URL(p.url()).hash.split('/').at(-1); assert.ok(id);
  await p.getByRole('textbox', { name: 'Room', exact: true }).fill('Earlier room'); await saved(p); older.wiblet('stages'); await p.reload(); await openEntry(p, id);
  for (const stage of ['Development', 'Test site', 'Production']) { await publish(p, stage); console.log(`Earlier release: ${stage} published and checked.`); await openEntry(p, id); }
  const pages = {}; for (const stage of Object.keys(stageUrls)) { pages[stage] = await stagePage(browser, stage, id, p); assert.ok(pages[stage].includes('Earlier room')); }
  // Invite a second, distinct editor through the same UI an operator uses.
  await nav(p, 'Settings').click(); await nav(p, 'People').click(); await press(p, 'Invite someone'); await fill(p, 'Their name', bo.name); await fill(p, 'Their email address', bo.email); await p.getByRole('dialog').getByRole('checkbox', { name: /^Editor/ }).check(); await press(p, 'Make the invitation link');
  const link = await p.getByRole('textbox', { name: 'Link', exact: true }).inputValue(); await press(p, 'I’ve kept it, close this');
  const editor = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); editor.setDefaultTimeout(25_000); await editor.goto(`${url}${new URL(link).hash}`); await fill(editor, 'Password', bo.password); await press(editor, 'Join'); await nav(editor, 'Exhibitions').waitFor();
  await openEntry(editor, id); await editor.getByRole('textbox', { name: 'Description', exact: true }).fill(draftText); await saved(editor);
  assert.ok(Object.values(pages).every(html => !html.includes(draftText)));
  await browser.close(); browser = undefined;
  older.compose('stop'); const suffixes = saveVolumes(older); console.log(`Backed up ${suffixes.length} stopped volumes; old release HTML and a newer draft recorded.`);
  // Keep the older source project; a platform upgrade should not silently change its site design.
  renameSync(join(next, 'projects/gallery'), join(work, 'target-gallery'));
  cpSync(join(backup, 'gallery'), join(next, 'projects/gallery'), { recursive: true });
  newer.up(); await newer.healthy(); browser = await launch(); await assertInstallation(newer, installation);
  const ownerAfter = await enter(browser, ada), editorAfter = await enter(browser, bo);
  await openEntry(editorAfter, id); assert.equal(await editorAfter.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), draftText);
  for (const stage of Object.keys(stageUrls)) assert.equal(await stagePage(browser, stage, id, ownerAfter), pages[stage], `${stage} changed on upgrade`);
  console.log('Same installation, owner and editor; newer draft and all three published pages survived.');
  // Restore the independent old backup under a second project and run the old binaries, not new binaries against old files.
  await browser.close(); browser = undefined; newer.compose('stop');
  const restored = configuration(old, 'before', `${name}-restore`); restoreVolumes(restored, suffixes); restored.up(); await restored.healthy(); browser = await launch(); await assertInstallation(restored, installation);
  const originalOwner = await enter(browser, ada), originalEditor = await enter(browser, bo);
  await openEntry(originalEditor, id); assert.equal(await originalEditor.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), draftText);
  for (const stage of Object.keys(stageUrls)) assert.equal(await stagePage(browser, stage, id, originalOwner), pages[stage], `${stage} changed on backup restore`);
  console.log('Backup recovery passed in a new Compose project, preserving old release HTML and the newer draft.');
  restored.compose('stop');
} finally {
  await browser?.close();
  // Keep the exact scratch tree, images, volume archives and private logs. Remove only these stopped containers/networks
  // so repeated attempts cannot exhaust OrbStack's address pools or interfere with other worktrees. No volumes are removed.
  for (const project of [name, `${name}-restore`]) {
    try {
      const filter = `label=com.docker.compose.project=${project}`;
      const get = (...args) => docker(...args, '--filter', filter, '--format', args[0] === 'ps' ? '{{.Names}}' : '{{.Name}}').trim().split('\n').filter(Boolean);
      const running = get('ps'), containers = get('ps', '-a'), networks = get('network', 'ls');
      assert.ok([...running, ...containers].every(c => c.startsWith(`${project}-`)) && networks.every(n => n.startsWith(`${project}_`)));
      if (running.length) docker('stop', ...running);
      for (const c of containers) {
        const logs = spawnSync('docker', ['logs', c], { encoding: 'utf8', env, timeout: 30_000 });
        writeFileSync(join(work, `${c}.log`), `${logs.stdout ?? ''}${logs.stderr ?? ''}`, { mode: 0o600 });
      }
      if (containers.length) docker('rm', ...containers);
      if (networks.length) docker('network', 'rm', ...networks);
    } catch { console.error(`Could not clean up ${project}; inspect only that rehearsal project.`); }
  }
  console.log(`Rehearsal retained: ${work}. Do not use the default Compose project or delete any operator volumes.`);
}
