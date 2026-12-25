import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importSite } from '../../../apps/server/src/import.ts';
import { newClaimCode } from '../../../apps/server/src/installation.ts';
import { freePort } from '../../../apps/server/src/checkout.ts';
import { installedPublishing, openPublishing } from '../../../apps/server/src/releases/installed.ts';
import { updateSite } from '../../../apps/server/src/update.ts';
import { bare, run as start, stopDatabase, type Running } from '../../../apps/server/test/installation-kit.ts';
import { serveSite } from '../../../apps/site/src/serve.ts';
import { pack } from '../build.mts';
import { copyOut, FILES } from '../copy-out.mts';

// The whole way of docs/site-project.md, with nothing of this repository beside the site: copied out, cloned, npm install, the preview,
// the check, a push to a Git server, an import into an empty Wiblet, a change by an editor, a change by the developer, and the update.

const work = mkdtempSync(join(tmpdir(), 'wiblet-alone-')), at = join(work, 'lighthouse-studio'), server = join(work, 'server.git'), taken = join(work, 'taken');
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'Ada Example', GIT_AUTHOR_EMAIL: 'ada@example.test', GIT_COMMITTER_NAME: 'Ada Example', GIT_COMMITTER_EMAIL: 'ada@example.test', npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false' };
const run = (cwd: string, command: string, ...words: string[]) => { const r = spawnSync(command, words, { cwd, env, encoding: 'utf8' }); return { code: r.status, says: `${r.stdout}${r.stderr}` }; };
const does = (cwd: string, command: string, ...words: string[]) => { const { code, says } = run(cwd, command, ...words); assert.equal(code, 0, `${command} ${words.join(' ')}\n${says}`); return says; };
const change = (name: string, was: string, is: string) => { const file = join(at, name), text = readFileSync(file, 'utf8'); assert.equal(text.split(was).length, 2, `${name} has “${was}” once`); writeFileSync(file, text.replace(was, () => is)); };
const until = async (what: string, is: () => Promise<boolean>) => { for (let n = 0; n < 100; n++) { if (await is().catch(() => false)) return; await new Promise(ok => setTimeout(ok, 100)); } assert.fail(`${what} didn’t come`); };

before(async () => {
  const template = join(work, 'template');
  copyOut(template, `file:${await pack(work)}`);
  does(template, 'git', 'init', '-q'); does(template, 'git', 'add', '-A'); does(template, 'git', 'commit', '-qm', 'An empty site');
  does(work, 'git', 'clone', '-q', template, at);
  does(at, 'npm', 'install', '--ignore-scripts');
});
after(() => rmSync(work, { recursive: true, force: true }));

test('only the files on the list go out, whatever else lies there, and no link', () => {
  const blank = join(work, 'blank'), out = join(work, 'out'), here = fileURLToPath(new URL('../../../starter/blank', import.meta.url)), found = (at: string) => (readdirSync(at, { recursive: true, withFileTypes: true }).filter(e => !e.isDirectory()).map(e => join(e.parentPath, e.name).slice(at.length + 1)).sort());
  assert.deepEqual(does(here, 'git', 'ls-files').trim().split('\n').sort(), [...FILES].sort(), 'the list has each file of the project');
  for (const file of FILES) { mkdirSync(dirname(join(blank, file)), { recursive: true }); cpSync(join(here, file), join(blank, file)); }
  for (const stray of ['.env.local', 'notes.txt', 'template/.env', 'docs/draft.md', 'node_modules/a/index.js']) { mkdirSync(dirname(join(blank, stray)), { recursive: true }); writeFileSync(join(blank, stray), 'KEY=made-up'); }
  copyOut(out, undefined, blank); assert.deepEqual(found(out), [...FILES].sort());
  writeFileSync(join(work, 'elsewhere'), 'made up');
  rmSync(join(blank, 'README.md')); symlinkSync(join(work, 'elsewhere'), join(blank, 'README.md')); assert.throws(() => copyOut(join(work, 'out-2'), undefined, blank), /README\.md isn’t an ordinary file, so nothing was copied/);
  rmSync(join(blank, 'README.md')); writeFileSync(join(blank, 'README.md'), 'a'); renameSync(join(blank, 'docs'), join(work, 'docs-away')); symlinkSync(join(work, 'docs-away'), join(blank, 'docs')); assert.throws(() => copyOut(join(work, 'out-3'), undefined, blank), /docs isn’t an ordinary folder/);
  const linked = join(work, 'linked'); symlinkSync(here, linked); assert.throws(() => copyOut(join(work, 'out-2'), undefined, linked), /linked isn’t an ordinary folder/);
  rmSync(join(blank, 'docs')); renameSync(join(work, 'docs-away'), join(blank, 'docs')); writeFileSync(join(blank, 'wiblet.json'), readFileSync(join(here, 'wiblet.json'), 'utf8').replace('"id": ""', '"id": "mine"')); assert.throws(() => copyOut(join(work, 'out-2'), undefined, blank), /has an ID, which every site made from it would share/);
  assert.ok(!existsSync(join(work, 'out-2')) && !existsSync(join(work, 'out-3')));
});

test('it has only what it needs, and none of it is this repository', () => {
  assert.deepEqual(does(at, 'git', 'ls-files').trim().split('\n'), ['.gitignore', 'AGENTS.md', 'CLAUDE.md', 'LICENSE', 'README.md', ...['1-start', '2-pages', '3-fields', '4-collections', '5-errors', '6-into-wiblet', 'README'].map(name => `docs/${name}.md`), 'package.json', 'template/layout.tsx', 'template/pages/home.tsx', 'template/pages/not-found.tsx', 'template/site.css', 'template/site.tsx', 'tsconfig.json', 'wiblet.json']);
  const its = JSON.parse(readFileSync(join(at, 'node_modules/wiblet/package.json'), 'utf8'));
  assert.deepEqual(Object.keys(its.dependencies).sort(), ['@types/react', 'csstype', 'esbuild-wasm', 'react', 'react-dom', 'saxes', 'typescript']);
  assert.ok(existsSync(join(at, 'node_modules/wiblet/LICENSE')));
  const leads = [...readFileSync(join(at, 'node_modules/wiblet/NOTICE.md'), 'utf8').matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]!); assert.ok(leads.length > 5); assert.deepEqual(leads.filter(to => to !== 'LICENSE' && !to.startsWith(`https://github.com/wibletworks/wiblet/blob/v${its.version}/`)), [], 'nothing leads to a place that isn’t in the package');
  assert.match(run(at, 'npx', 'wiblet').says, /^wiblet \d+\.\d+\.\d+\. Use one of:\n  wiblet preview/);
});

test('its first check gives it a name and an ID, and the next leaves them', () => {
  assert.match(does(at, 'npm', 'run', 'check'), /This site is called Lighthouse studio, and has the ID lighthouse-studio\.[^]*Lighthouse studio is sound\. 1 page drawn[^]*Not checked: how it looks, accessibility\./);
  assert.equal(does(at, 'git', 'status', '--short'), ' M package.json\n M wiblet.json\n?? package-lock.json\n');
  assert.doesNotMatch(does(at, 'npm', 'run', 'check'), /has the ID|Worth a look|TypeScript/);
  assert.match(run(at, 'npx', 'wiblet', 'name', 'Another').says, /has an ID already/);
});

test('it finds what is wrong by its line, and the wrong types, and an editor’s TypeScript agrees', () => {
  change('template/pages/home.tsx', "{intro.filled && <p>{intro}</p>}", '{intro.filled && <p onClick={() => {}}>{intro}</p>}');
  const { code, says } = run(at, 'npm', 'run', 'check');
  assert.equal(code, 1); assert.match(says, /^template\/pages\/home\.tsx:\d+/m);
  change('template/pages/home.tsx', '<p onClick={() => {}}>', '<p>');
  change('template/pages/home.tsx', '<h1>{heading}</h1>', '<h1 tabIndex="no">{heading}</h1>');
  assert.match(does(at, 'npm', 'run', 'check'), /TypeScript finds this\.[^]*template\/pages\/home\.tsx:\d+:\d+: Type 'string' is not assignable to type 'number'/);
  assert.equal(run(at, 'npx', 'tsc', '-p', '.').code, 2);
  change('template/pages/home.tsx', '<h1 tabIndex="no">', '<h1>');
  does(at, 'npx', 'tsc', '-p', '.');
});

test('TypeScript looks at the project it is installed in and no other, whatever a stranger’s says', () => {
  const theirs = join(work, 'theirs'), secret = join(work, 'secret'), victim = join(work, 'victim.txt'), check = () => run(at, 'npx', 'wiblet', 'check', theirs).says;
  mkdirSync(secret); writeFileSync(join(secret, 'keys.ts'), "export const key = 'a-key-of-mine' as const;\n"); writeFileSync(victim, 'as it was');
  does(work, 'git', 'clone', '-q', join(work, 'template'), theirs); mkdirSync(join(theirs, 'node_modules'));
  writeFileSync(join(theirs, 'template/look.ts'), "export const seen: 1 = '' as unknown as typeof import('../../secret/keys').key;\n");
  writeFileSync(join(theirs, 'tsconfig.json'), JSON.stringify({ extends: join(at, 'node_modules/wiblet/tsconfig.json'), compilerOptions: { incremental: true, tsBuildInfoFile: '../victim.txt' }, include: ['template', 'wiblet-env.d.ts'] }));
  const link = join(theirs, 'node_modules/wiblet');
  for (const to of [undefined, join(at, 'node_modules/wiblet'), join(at, 'node_modules'), at, work, '/']) {
    if (to) symlinkSync(to, link);
    const says = check(); if (to) rmSync(link);
    assert.match(says, /is sound[^]*Not checked: types, how it looks, accessibility\./, to); assert.doesNotMatch(says, /a-key-of-mine/, to); assert.equal(readFileSync(victim, 'utf8'), 'as it was', to);
  }
});

test('it works where each package lies in a folder of its own', () => {
  const beside = join(at, 'node_modules'), store = join(work, 'store/node_modules'); mkdirSync(store, { recursive: true });
  for (const name of ['saxes', 'xmlchars']) renameSync(join(beside, name), join(store, name));
  symlinkSync(join(store, 'saxes'), join(beside, 'saxes'));
  try { assert.match(does(at, 'npm', 'run', 'check'), /is sound/); }
  finally { rmSync(join(beside, 'saxes')); for (const name of ['saxes', 'xmlchars']) renameSync(join(store, name), join(beside, name)); }
});

test('the preview follows each save', async t => {
  const port = 20_000 + Math.floor(Math.random() * 20_000), page = () => fetch(`http://127.0.0.1:${port}/`).then(r => r.text());
  const shown: ChildProcess = spawn(process.execPath, ['node_modules/wiblet/lib/start.js', 'preview'], { cwd: at, env: { ...env, PORT: String(port) }, stdio: 'ignore' });
  t.after(() => { shown.kill(); });
  await until('the page', async () => (await page()).includes('<h1>Hello</h1>'));
  change('template/pages/home.tsx', "'Hello'", "'Come and see the lamp'");
  await until('the change', async () => (await page()).includes('<h1>Come and see the lamp</h1>'));
});

test('from Git into an empty Wiblet, where people’s words stay when the developer’s next commit comes in', async t => {
  does(at, 'git', 'add', '-A'); does(at, 'git', 'commit', '-qm', 'Name the site'); does(work, 'git', 'init', '-q', '--bare', server); does(at, 'git', 'push', '-q', server, 'HEAD:main');
  // What Wiblet gets is a clone with nothing installed in it.
  does(work, 'git', 'clone', '-q', '-b', 'main', server, taken);
  assert.ok(!existsSync(join(taken, 'node_modules')));

  const folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, visitors = await serveSite(join(folders.delivery, 'test'), await freePort());
  const state = await bare(), on: Running = await start(state, fileURLToPath(new URL('../../../apps/admin/connected/installed.tsx', import.meta.url)), { publishing: installedPublishing(folders) });
  t.after(async () => { await on.stop(); await visitors.stop(); stopDatabase(); });
  const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  const cookie = await on.signIn(ada), ask = async (name: string, body: object) => (await on.http('POST', `/api/release/${name}`, { cookie, body })).json, page = async (path = '/') => (await fetch(`${visitors.origin}${path}`)).text();
  const publish = async () => {
    const { serving, design, differences } = await ask('compare', { destinationId: 'test' });
    const made = await ask('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', ...(design?.next ? { design: design.next } : {}), changes: differences.map((d: { recordId: string; fieldId: string; draft: unknown }) => ({ recordId: d.recordId, fieldId: d.fieldId, value: d.draft })) });
    assert.ok(made.candidateId, JSON.stringify(made)); const { candidate: c } = await ask('candidate', { candidateId: made.candidateId });
    for (const act of ['approve', 'activate']) assert.deepEqual(await ask(act, { operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion }), { status: 'applied' });
  };

  const { project, already } = await importSite(state.database, taken);
  assert.deepEqual([project.id, project.name, already], ['lighthouse-studio', 'Lighthouse studio', false]);
  await openPublishing(state.database, folders, visitors.origin, 'solo', () => { throw new Error('nobody else takes part here'); });
  const { draft } = (await on.http('GET', '/api/entries/home/draft', { cookie })).json;
  assert.deepEqual([draft.body.heading, draft.body.intro], ['Come and see the lamp', 'This page is yours to write.']);
  assert.equal((await on.http('POST', '/api/entries/home/draft', { cookie, body: { draftId: 'home', operationId: randomUUID(), baseRevision: draft.revision, body: { ...draft.body, intro: 'The lamp is lit at six.' } } })).json.status, 'saved');
  await publish();
  assert.match(await page(), /<title>Home \| Lighthouse studio<\/title>[^]*<h1>Come and see the lamp<\/h1><p>The lamp is lit at six\.<\/p>/);
  assert.match(await page('/nowhere'), /There is no page here/);

  // The developer adds a page and a collection, and writes over what the first page started with.
  change('template/pages/home.tsx', "'This page is yours to write.'", "'Written by the developer later.'");
  const guide = readFileSync(join(at, 'docs/4-collections.md'), 'utf8');
  for (const name of ['collections.ts', 'pages/event.tsx', 'pages/events.tsx', 'pages/person.tsx']) writeFileSync(join(at, 'template', name), guide.split(`\n// template/${name}\n`)[1]!.split('```')[0]!);
  change('template/site.tsx', "import { page, site } from 'wiblet';", "import { entryPages, page, site } from 'wiblet';\nimport { events, people } from './collections';\nimport { Person } from './pages/person';\nimport { Event } from './pages/event';\nimport { Events } from './pages/events';");
  change('template/site.tsx', 'pages: [home],', "pages: [home, page('events', '/events', 'Events', Events), entryPages('/events', Event, { of: events }), entryPages('/people', Person, { of: people })],");
  assert.match(does(at, 'npm', 'run', 'check'), /is sound/);
  does(at, 'git', 'add', '-A'); does(at, 'git', 'commit', '-qm', 'Add events'); does(at, 'git', 'push', '-q', server, 'HEAD:main'); does(taken, 'git', 'pull', '-q');
  const plan = await updateSite(state.database, taken, { builds: folders.builds });
  assert.ok('plan' in plan && plan.status === 'shown' && !plan.plan.refused.length, JSON.stringify(plan));
  assert.match(JSON.stringify(plan.plan.says), /Events/);
  assert.equal((await updateSite(state.database, taken, { builds: folders.builds, agreed: plan.mark })).status, 'done');
  assert.doesNotMatch(await page('/events'), /<h1>Events/, 'visitors see nothing of it before it is published');
  await publish();
  assert.match(await page(), /<p>The lamp is lit at six\.<\/p>/);
  assert.match(await page('/events'), /<h1>Events<\/h1>/);
});
