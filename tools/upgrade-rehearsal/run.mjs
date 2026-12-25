// A rehearsal, never an upgrade of the operator's installation. See README.md.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { assertFreshProject, assertLocalBuilder, dockerEndpoint, dockerEnvironment, validateConfiguration } from './guards.mjs';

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
const inherited = { ...process.env, ...ports, COMPOSE_PROFILES: 'stages', WIBLET_SOURCE: '' };
const env = dockerEnvironment(inherited);
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 120_000, env, ...opts });
const endpoint = dockerEndpoint(inherited, context => {
  const chosen = context || run('docker', ['context', 'show']).trim();
  return JSON.parse(run('docker', ['context', 'inspect', chosen]))[0].Endpoints.docker.Host;
});
const dockerArgs = (...args) => ['--host', endpoint, ...args];
const docker = (...args) => run('docker', dockerArgs(...args));
const ownedProjects = new Set();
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
  const validate = model => validateConfiguration(model, { project, dir, images: Object.values(tags), ports });
  validate(rendered);
  // Operate on one private, fully rendered Compose file, not the changing source checkout.
  const frozen = join(work, `${project}-${version}-rendered.json`);
  writeFileSync(frozen, JSON.stringify(rendered), { mode: 0o600 });
  const pinned = ['compose', '--env-file', '/dev/null', '-p', project, '-f', frozen];
  const effective = JSON.parse(docker(...pinned, '--profile', '*', 'config', '--format', 'json'));
  validate(effective);
  assert.deepEqual(effective, rendered, 'the private Compose model must survive re-reading without changes');
  const compose = (...tail) => docker(...pinned, ...tail);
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
    const proc = spawnSync('docker', dockerArgs('build', '--builder', 'default', '--target', target, '-t', tag, config.dir), { cwd: config.dir, env, stdio: 'inherit', timeout: 900_000 });
    assert.equal(proc.status, 0, `build failed: ${tag}`);
  }
}
function saveVolumes(config) {
  const volumes = docker('volume', 'ls', '--filter', `label=com.docker.compose.project=${config.project}`, '--format', '{{.Name}}').trim().split('\n').filter(Boolean);
  assert.deepEqual([...volumes].sort(), Object.values(config.rendered.volumes).map(v => v.name).sort(), 'every declared old rehearsal volume must exist, and no other one may be archived');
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
  assertFreshProject(config.project, [], docker);
  ownedProjects.add(config.project);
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
async function stagePage(stage, path, owner) {
  const page = await owner.context().newPage();
  const key = { 'Development': 'dev', 'Test site': 'test', 'Production': 'production' }[stage];
  await page.goto(`${origin}/open/${key}`);
  const result = await page.request.get(`${stageUrls[stage]}${path}`);
  assert.equal(result.status(), 200, stage); const text = await result.text(); await page.close(); return text;
}


// Exactly the Gallery example in docs/editable-pages.md, applied to the old source so missing or changed lines stop the trial.
function convertGallery(config) {
  config.wiblet('build', 'projects/gallery', '/tmp/gallery-before');
  const template = join(config.dir, 'projects/gallery/template');
  const helper = join(config.dir, 'projects/quarry-steps/template');
  for (const file of ['wiblet.ts', 'contract.ts']) cpSync(join(helper, file), join(template, file));
  writeFileSync(join(template, 'pages.ts'), [
    "import { declare, html, longText, page, text } from './wiblet.ts';",
    "export const home = page('home', '/', 'Ninefold Yard', html`<h1>${text('lead', 'Three rooms round a yard.')}</h1><p>${longText('body', 'Open Thursday to Sunday, ten until five. No booking, no shop, one kettle.')}</p>`);",
    'export const site = declare(home);', '',
  ].join('\n'));
  const file = join(template, 'site.ts'); let source = readFileSync(file, 'utf8');
  function replace(was, now) { assert.equal(source.split(was).length, 2, `original gallery code differs: ${was}`); source = source.replace(was, now); }
  replace("import type { Page, Records, Rendered, Request } from './contract.ts';", "import type { Page, Records, Rendered, Request } from './contract.ts';\nimport { site } from './pages.ts';\n\nexport const { parts } = site;");
  replace("{ path: '/exhibitions', label: 'Exhibitions' }, { path: '/', label: 'Visit' },", "{ path: '/exhibitions', label: 'Exhibitions' },");
  replace('const { path, records } = request, m = marks(request);', 'const { path, records, page: kept } = request, m = marks(request), show = site.show(request, m.occurrences);');
  replace("} else if (path === '/') {", '} else if (kept) {');
  replace("    title = 'Ninefold Yard';\n    main = `<h1>Three rooms round a yard.</h1><p>Open Thursday to Sunday, ten until five. No booking, no shop, one kettle.</p>`\n      + (next ?", "    title = kept.title || 'Page';\n    main = show(kept)\n      + (kept.id === 'home' && next ?");
  writeFileSync(file, source);
  assert.match(config.wiblet('check', 'projects/gallery'), /Ninefold Yard is sound/);
  config.wiblet('build', 'projects/gallery', '/tmp/gallery-after');
  // The fixture manifest necessarily changes with source identity; compare the actual output's page set and HTML checksums.
  config.compose('exec', '-T', 'wiblet', 'node', '-e', `const a=require('node:assert/strict'),f=require('node:fs');
    const get=d=>JSON.parse(f.readFileSync(d+'/wiblet-build.json','utf8')).files;
    a.deepEqual(get('/tmp/gallery-after'),get('/tmp/gallery-before'),'fixture paths and HTML must not change');`);
  const plan = config.wiblet('update', 'projects/gallery'); assert.match(plan, /Nothing has changed yet/);
  assert.match(plan, /Every page looks the same as before/);
  const code = /wiblet update projects\/gallery ([0-9a-f]{8})/.exec(plan)?.[1]; assert.ok(code, 'update plan needs an explicit confirmation code');
  return code;
}
async function reviewConvertedPage(config, owner, editor, id, pages, fronts) {
  const code = convertGallery(config);
  // The plan has not changed either the original entry or the public front page.
  for (const stage of Object.keys(stageUrls)) assert.equal(await stagePage(stage, '/', owner), fronts[stage]);
  assert.match(config.wiblet('update', 'projects/gallery', code), /everything people made here is kept/);
  const frontChanged = 'New words for the same yard.', frontDraft = 'Newer words not on any site.';
  const openHome = async () => {
    await owner.goto(`${url}#/pages`);
    const row = owner.getByRole('list', { name: /^On the site/ }).getByRole('link', { name: /^Ninefold Yard/ });
    await row.waitFor(); assert.match(await row.getAttribute('href'), /\/home$/);
    await row.click();
    const field = owner.locator('[data-field=lead] input'); await field.waitFor(); return field;
  };
  let lead = await openHome(); assert.equal(await lead.inputValue(), 'Three rooms round a yard.');
  await lead.fill(frontChanged); await saved(owner);
  for (const stage of ['Development', 'Test site', 'Production']) {
    await owner.getByRole('link', { name: 'Review and publish' }).click();
    await owner.getByRole('group', { name: 'Where the changes go' }).getByRole('button', { name: stage, exact: true }).click();
    const all = owner.getByRole('checkbox', { name: 'Everything listed' }); await all.waitFor(); if (await all.isChecked()) await all.uncheck();
    const home = owner.getByRole('checkbox', { name: 'Everything in Ninefold Yard' }); if (!await home.isChecked()) await home.check();
    await owner.getByRole('checkbox', { name: 'Use the new page design' }).check();
    await owner.getByText('1 change, staying in the draft', { exact: true }).waitFor();
    await press(owner, new RegExp(`^Publish \\d+ changes? to ${stage}$`)); await heading(owner, 'Published and checked');
    console.log(`Converted page and its design: ${stage} published and checked with the other draft left out.`);
    assert.match(await stagePage(stage, '/', owner), /New words for the same yard/);
    const entry = await stagePage(stage, `/exhibitions/${id}`, owner);
    assert.equal(entry, pages[stage], 'the unrelated unpublished entry and its design must stay out');
    await openHome();
  }
  lead = await openHome(); await lead.fill(frontDraft); await saved(owner);
  // An old release is brought back as a reviewed new copy. Reverting it does not restore the database or the draft.
  await owner.goto(`${url}#/releases/at/test`); await heading(owner, /^Test site serves t-2$/);
  await press(owner, /^Bring back t-1(?: on Test site)?$/);
  const dialog = owner.getByRole('dialog', { name: 'Bring back t-1' });
  await dialog.getByRole('button', { name: /^(Make a copy for Test site|Make a fixed copy for approval)$/ }).click();
  await heading(owner, 'Waiting for approval'); await press(owner, 'Approve this copy for Test site'); await heading(owner, 'Approved, not published');
  await press(owner, 'Publish to Test site'); await heading(owner, 'Published and checked');
  assert.equal(await stagePage('Test site', '/', owner), fronts['Test site'], 'earlier page is back byte for byte');
  for (const stage of ['Development', 'Production']) {
    const html = await stagePage(stage, '/', owner); assert.match(html, /New words for the same yard/); assert.doesNotMatch(html, /Newer words not on any site/);
  }
  assert.equal(await (await openHome()).inputValue(), frontDraft, 'release undo never rewrites the newer page draft');
  await openEntry(editor, id); assert.equal(await editor.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), draftText);
  console.log('Guided page conversion preserved fixture output, then an edited front page went to three stages. Test site release undo preserved both newer drafts and the other stages.');
}

let browser;
console.log(`Rehearsal ${name}\nScratch: ${work}\nFrom ${before}\nTo ${after}`);
try {
  exportTree(before, old); exportTree(after, next);
  const older = configuration(old, 'before'), newer = configuration(next, 'after');
  assertFreshProject(name, [...Object.values(older.tags), ...Object.values(newer.tags)], docker);
  assertFreshProject(`${name}-restore`, [], docker);
  ownedProjects.add(name);
  assertLocalBuilder(docker('buildx', 'inspect', 'default'), endpoint);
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
  const pages = {}, fronts = {}; for (const stage of Object.keys(stageUrls)) { pages[stage] = await stagePage(stage, `/exhibitions/${id}`, p); fronts[stage] = await stagePage(stage, '/', p); assert.ok(pages[stage].includes('Earlier room')); }
  // Invite a second, distinct editor through the same UI an operator uses.
  await nav(p, 'Settings').click(); await nav(p, 'People').click(); await press(p, 'Invite someone'); await fill(p, 'Their name', bo.name); await fill(p, 'Their email address', bo.email); await p.getByRole('dialog').getByRole('checkbox', { name: /^Editor/ }).check(); await press(p, 'Make the invitation link');
  const link = await p.getByRole('textbox', { name: 'Link', exact: true }).inputValue(); await press(p, 'I’ve kept it, close this');
  const editor = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); editor.setDefaultTimeout(25_000); await editor.goto(`${url}${new URL(link).hash}`); await fill(editor, 'Password', bo.password); await press(editor, 'Join'); await nav(editor, 'Exhibitions').waitFor();
  await openEntry(editor, id); await editor.getByRole('textbox', { name: 'Description', exact: true }).fill(draftText); await saved(editor);
  for (const stage of Object.keys(stageUrls)) assert.equal(await stagePage(stage, `/exhibitions/${id}`, p), pages[stage], 'a draft must not change a served entry');
  await browser.close(); browser = undefined;
  older.compose('stop'); const suffixes = saveVolumes(older); console.log(`Backed up ${suffixes.length} stopped volumes; old release HTML and a newer draft recorded.`);
  // Keep the older source project; a platform upgrade should not silently change its site design.
  renameSync(join(next, 'projects/gallery'), join(work, 'target-gallery'));
  cpSync(join(backup, 'gallery'), join(next, 'projects/gallery'), { recursive: true });
  newer.up(); await newer.healthy(); browser = await launch(); await assertInstallation(newer, installation);
  const ownerAfter = await enter(browser, ada), editorAfter = await enter(browser, bo);
  await openEntry(editorAfter, id); assert.equal(await editorAfter.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), draftText);
  for (const stage of Object.keys(stageUrls)) {
    assert.equal(await stagePage(stage, `/exhibitions/${id}`, ownerAfter), pages[stage], `${stage} entry changed on upgrade`);
    assert.equal(await stagePage(stage, '/', ownerAfter), fronts[stage], `${stage} front page changed on upgrade`);
  }
  console.log('Same installation, owner and editor; newer draft and all three published pages survived.');
  await reviewConvertedPage(newer, ownerAfter, editorAfter, id, pages, fronts);
  // Restore the independent old backup under a second project and run the old binaries, not new binaries against old files.
  await browser.close(); browser = undefined; newer.compose('stop');
  const restored = configuration(old, 'before', `${name}-restore`); restoreVolumes(restored, suffixes); restored.up(); await restored.healthy(); browser = await launch(); await assertInstallation(restored, installation);
  const originalOwner = await enter(browser, ada), originalEditor = await enter(browser, bo);
  await openEntry(originalEditor, id); assert.equal(await originalEditor.getByRole('textbox', { name: 'Description', exact: true }).inputValue(), draftText);
  for (const stage of Object.keys(stageUrls)) {
    assert.equal(await stagePage(stage, `/exhibitions/${id}`, originalOwner), pages[stage], `${stage} entry changed on backup restore`);
    assert.equal(await stagePage(stage, '/', originalOwner), fronts[stage], `${stage} front page changed on backup restore`);
  }
  console.log('Backup recovery passed in a new Compose project, preserving old release HTML and the newer draft.');
  restored.compose('stop');
} finally {
  await browser?.close();
  // Keep the exact scratch tree, images, volume archives and private logs. Remove only these stopped containers/networks
  // so repeated attempts cannot exhaust OrbStack's address pools or interfere with other worktrees. No volumes are removed.
  for (const project of ownedProjects) {
    try {
      const filter = `label=com.docker.compose.project=${project}`;
      const get = (...args) => docker(...args, '--filter', filter, '--format', args[0] === 'ps' ? '{{.Names}}' : '{{.Name}}').trim().split('\n').filter(Boolean);
      const running = get('ps'), containers = get('ps', '-a'), networks = get('network', 'ls');
      assert.ok([...running, ...containers].every(c => c.startsWith(`${project}-`)) && networks.every(n => n.startsWith(`${project}_`)));
      if (running.length) docker('stop', ...running);
      for (const c of containers) {
        const logs = spawnSync('docker', dockerArgs('logs', c), { encoding: 'utf8', env, timeout: 30_000 });
        writeFileSync(join(work, `${c}.log`), `${logs.stdout ?? ''}${logs.stderr ?? ''}`, { mode: 0o600 });
      }
      if (containers.length) docker('rm', ...containers);
      if (networks.length) docker('network', 'rm', ...networks);
    } catch { console.error(`Could not clean up ${project}; inspect only that rehearsal project.`); }
  }
  console.log(`Rehearsal retained: ${work}. Do not use the default Compose project or delete any operator volumes.`);
}
