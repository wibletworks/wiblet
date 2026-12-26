import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Field } from '../../admin/src/contracts.ts';
import { PORTS } from '../src/checkout.ts';
import { credentialHost } from '../src/agent-credentials.ts';
import { unifiedDrafts } from '../src/mcp/unified-drafts.ts';
import { listPath } from '../src/mcp/installed-paths.ts';
import { mcpHandler } from '../src/mcp/handler.ts';
import { load, sound } from '../src/project.ts';
import { unfit } from '../src/shapes.ts';

// The references in docs/reference are written by hand. This holds them to the code, so that neither changes alone.

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const guide = (file: string) => readFileSync(ROOT + file, 'utf8');
/** What people and their agents build with. Plans, decisions and evidence keep the words of their day. */
const READERS = ['README.md', ...globSync(['docs/*.md', 'docs/reference/*.md', 'projects/{gallery,quarry-steps}/*.md', 'starter/**/*.md', 'tools/phone-controls/*.md', 'apps/server/src/mcp/README.md'], { cwd: ROOT })]
  .filter(file => !/(roadmap|specification|architecture)\.md$/.test(file));

test('the list of commands has each one that Wiblet has, with every word it takes, and no guide names another', () => {
  const said = spawnSync(process.execPath, [`${ROOT}apps/server/src/wiblet.ts`], { encoding: 'utf8' }).stderr;
  const takes = new Map([...said.matchAll(/^ {2}wiblet ([\w-]+)(.*)$/gm)].map(([, name, rest]) => [name!, rest!]));
  assert.ok(takes.size > 15, said);
  const sections = guide('docs/reference/commands.md').split(/^### /m).slice(1), written = new Map(sections.map(s => [/^`wiblet ([\w-]+)/.exec(s)?.[1] ?? s.split('\n')[0]!, s]));
  assert.equal(written.size, sections.length, 'one section for each');
  assert.deepEqual([...written.keys()].sort(), [...takes.keys()].sort());
  // The words to type, not the ones that describe what goes there.
  const DESCRIBES = /^(a|an|and|or|the|its|it|you|gave|code|with|of|new|name|folder|project|email|stage|stages|check|version|address|which|only|runs)$/;
  for (const [name, rest] of takes) for (const word of rest.match(/[\w.-]+/g) ?? []) if (!DESCRIBES.test(word)) assert.ok(written.get(name)!.includes(word), `${name} takes ${word}, and its section doesn't say so`);
  for (const file of READERS) for (const [, word] of guide(file).matchAll(/(?:`|^|pnpm |wiblet )wiblet ([a-z][\w-]*)/gm)) assert.ok(takes.has(word!), `${file} has a command wiblet ${word}, and there is none`);
});

test('the ports in the list of commands are the ones Wiblet uses', () => {
  const code = guide('apps/server/src/wiblet.ts') + guide('apps/server/src/checkout.ts'), rows = [...guide('docs/reference/commands.md').matchAll(/^\| `(\w*PORT)` \| (\d+) \|/gm)].map(([, name, number]) => [name!, number!]);
  assert.deepEqual(rows.map(([name]) => name).sort(), [...new Set(code.match(/(?<=port\(')\w*PORT(?=')/g))].sort());
  for (const [name, number] of rows) { const usual = new RegExp(`port\\('${name}', (?:PORTS\\.)?(\\w+)\\)`).exec(code)![1]!; assert.equal(Number(number), Number(usual) || PORTS[usual as keyof typeof PORTS], name); }
});

/** The rows of the first table after a heading, as cells. */
const table = (text: string, heading: string) => { const from = text.indexOf(`\n${heading}\n`); assert.ok(from >= 0, `there is no ${heading}`); return /(?:^\|.*\n)+/m.exec(text.slice(from))![0].trim().split('\n').slice(2).map(row => row.slice(1, -1).split('|').map(cell => cell.trim())); };
const ticked = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map(([, word]) => word!);

const discovery = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

test('without authority the agent guide is not a tool grant', async () => {
  assert.deepEqual(JSON.parse((await mcpHandler()(discovery))!).result.tools, []);
});

test('the guide for agents has every authorized draft tool, with everything each takes', async () => {
  // Exercise normal discovery for a scoped agent with all draft permissions.
  // Only the database rows are scripted. The guide supplies no tool names.
  const host = credentialHost({ transact: run => run(async (sql, args) => {
    if (sql.includes('hold_agent_proof')) return args[0] === 'helper' ? 't' : 'f';
    if (sql.includes('json_build_array(d.sponsor')) {
      assert.deepEqual(args, ['helper', 'site']);
      return JSON.stringify(['person', null, false]);
    }
    assert.match(sql, /granted_fields/);
    assert.deepEqual(args, ['site', 'helper']);
    return JSON.stringify({ sponsor: 'person', owner: false, reach: true, pins: null, read: true, save: true, add: true });
  }) }, 'helper', 'wiblet_agent_' + 'x'.repeat(43));
  const drafts = unifiedDrafts({} as Parameters<typeof unifiedDrafts>[0], host, 'site', 'helper');
  const handle = mcpHandler(undefined, undefined, async path => {
    assert.equal(path, listPath);
    return { status: 200, said: { status: 'ok', tools: await drafts.list() } };
  });
  const { result } = JSON.parse((await handle(discovery))!) as { result: { tools: { name: string; inputSchema: { properties: object; required: string[] } }[] } };
  assert.equal(result.tools.length, 7);
  const rows = table(guide('apps/server/src/mcp/README.md'), '## The tools');
  assert.deepEqual(rows.map(([name]) => ticked(name!)[0]).sort(), result.tools.map(t => t.name).sort());
  for (const { name, inputSchema: { properties, required } } of result.tools) {
    const [needed = '', free = ''] = rows.find(row => ticked(row[0]!)[0] === name)![2]!.split('Optional:');
    assert.deepEqual([ticked(needed), ticked(free)], [required, Object.keys(properties).filter(p => !required.includes(p))], name);
  }
});

test('the reference for a site’s files has every key and every type that a project takes, and no other', async t => {
  const text = guide('docs/reference/project-files.md'), at = mkdtempSync(join(tmpdir(), 'wiblet-guide-'));
  t.after(() => rmSync(at, { recursive: true }));
  cpSync(`${ROOT}projects/gallery`, at, { recursive: true });
  const manifest = JSON.parse(guide('projects/gallery/wiblet.json'));
  /** What `check` says when something is added that isn’t a key. It lists those that are. */
  const takes = async (change: (m: any) => void, about: string) => {
    const m = structuredClone(manifest); change(m); writeFileSync(join(at, 'wiblet.json'), JSON.stringify(m, null, 2));
    const said = await load(at).then(() => '', (error: Error) => error.message), found = said.split(`${about} takes `)[1]?.split('.\n')[0]?.replace(/\.$/, '');
    assert.ok(found, `${about}: ${said}`);
    return found.split(', ').sort();
  };
  const keys = (heading: string) => table(text, heading).flatMap(([key]) => ticked(key!)).sort();
  assert.deepEqual(keys('## `wiblet.json`'), await takes(m => { m.odd = 1; }, 'The manifest'));
  assert.deepEqual(keys('### `schema`'), await takes(m => { m.schema.odd = 1; }, 'The schema'));
  const field = (id: string) => (m: any) => { m.schema.fields.find((f: any) => f.id === id).odd = 1; };
  const all = new Set<string>();
  for (const id of ['title', 'closes', 'artist', 'cover', 'summary']) for (const key of await takes(field(id), `The field ${id}`)) all.add(key);
  assert.deepEqual(keys('### Fields'), [...all].sort());

  // Each example is a value of its type, and nothing else is a type.
  const types = table(text, '## Types and values'), entries = types.filter(([, where]) => where === 'all').map(([type]) => ticked(type!)[0]!);
  const m = structuredClone(manifest); m.schema.fields[0].type = 'number'; writeFileSync(join(at, 'wiblet.json'), JSON.stringify(m, null, 2));
  assert.deepEqual(entries.sort(), /use (.*) or (.*)\.$/m.exec(await load(at).then(() => '', (error: Error) => error.message))!.slice(1).join(', ').split(', ').sort());
  const targets = [{ kind: 'artists', id: 'iris-calloway', label: 'Iris' }, { kind: 'asset', id: 'kite-field', label: 'Kite' }];
  for (const [type, , value] of types) { const is = ticked(type!)[0]!; assert.equal(unfit({ id: 'x', label: 'X', type: is, of: [{ value: 'round', label: 'Round' }], options: [] } as unknown as Field, JSON.parse(ticked(value!)[0]!), is === 'image' ? 'asset' : is === 'choice' ? 'artists' : undefined, targets, 'x'), null, is); }

  // The three pieces of JSON make a project that is sound.
  const pieces = [...text.matchAll(/^```json\n([\s\S]*?)^```$/gm)].map(([, json]) => json!);
  writeFileSync(join(at, 'wiblet.json'), JSON.stringify({ ...manifest, ...JSON.parse(`{${pieces[0]}}`), ...JSON.parse(`{${pieces[1]}}`) }));
  writeFileSync(join(at, 'fixtures.json'), pieces[2]!);
  assert.equal((await sound(at)).name, 'Ninefold Yard');
});

test('the project reference and React guide describe current renderers, styles and browser wall', () => {
  const reference = guide('docs/reference/project-files.md'), react = guide('docs/react-pages.md');
  const render = guide('apps/server/src/react/name.ts'), bundle = guide('apps/server/src/react/bundle.ts');
  assert.match(render, /\[jt\]sx/);
  assert.match(bundle, /\['\.tsx', '\.ts', '\.jsx', '\.js'/);
  assert.match(reference, /`\.tsx` or `\.jsx`/);
  assert.match(react, /`\.tsx` or `\.jsx`/);
  assert.match(reference, /built-in `wiblet` and `react`, not arbitrary npm packages/);
  assert.match(guide('apps/server/src/styles.ts'), /export default \$\{JSON.stringify\(text\)\}/);
  assert.match(reference, /local `\.css` file comes in as text/);
  assert.match(reference, /There are no CSS modules/);
  assert.doesNotMatch(reference, /styles don’t arrive/);
  const frame = guide('apps/admin/connected/site-code/in-frame.ts'), worker = guide('apps/admin/connected/site-code/frame.ts');
  assert.match(frame, /setAttribute\('sandbox', 'allow-scripts'\)/);
  assert.match(worker, /new Worker\(/);
  assert.match(reference, /worker created by a sandboxed frame with an opaque origin/);
  assert.match(reference, /different frame from the one that shows the drawn preview/);
  assert.match(reference, /Only import a project you trust/);
  assert.match(reference, /Chromium only/);
  assert.doesNotMatch(reference, /can do there what they can/);
  assert.match(react, /`image`, `document` or `video`/);
  assert.match(react, /loads the player only after the visitor chooses to play it/);
});

test('agent manuals find current site helpers and offline previews without granting live authority', () => {
  const agents = guide('docs/agents.md'), index = guide('docs/README.md'), starter = guide('starter/site/AGENTS.md');
  assert.match(agents, /Build a site from the starter\]\(react-pages.md\)/);
  // Each step on the way from a new site to a test site has a command that Wiblet has, with Node and with Docker.
  const way = agents.split('## From a new site to a test site')[1]!.split('\n## ')[0]!, known = guide('apps/server/src/wiblet.ts') + guide('apps/server/src/origin/commands.ts');
  const steps = way.split('\n').filter(l => /^\| \d+\. /.test(l)).map(l => l.split(' | ')), inside = 'docker compose exec wiblet wiblet';
  for (const [n, name, docker] of [[1, 'start', 'docker compose build`, then `docker compose up -d'], [2, 'claim', `${inside} claim`], [3, 'new', `${inside} new "Lighthouse"`], [4, 'preview', 'PROJECT=projects/lighthouse docker compose up preview'],
    [5, 'check', 'docker compose run --rm --no-deps preview wiblet check projects/lighthouse'], [6, 'pull', `${inside} pull`], [8, 'publishing', `${inside} publishing`], [9, 'site', null]] as [number, string, string | null][]) {
    const [, node, contained] = steps[n - 1]!; assert.match(node!, new RegExp(`\`pnpm wiblet ${name}[ \`]`), name); assert.match(known, new RegExp(`how: '${name}\\b`), name); if (docker) assert.ok(contained!.includes(`\`${docker}\``), name);
  }
  assert.match(agents, /A plain site project\]\(\.\.\/projects\/gallery\/README.md\)/);
  assert.match(starter, /\.\.\/\.\.\/docs\/agents.md/);
  assert.match(agents, /In steps 2, 7 and 10 a person does the part in the browser, never you/);
  assert.match(agents, /`documents go-on` repair/);
  assert.match(agents, /Never approve or publish for someone/);
  assert.match(starter, /Never approve or publish for someone/);
  assert.match(agents, /`document` field, and a YouTube or Vimeo film in `video`/);
  assert.match(agents, /public offline plugin previews/);
  assert.match(agents, /not instructions for activating a running plugin/);
  assert.doesNotMatch(agents, /Leave out[^\n]*`docs\/plugins\/`/);
  assert.match(index, /No plugin activation, live forms or real email is offered by these previews/);
  for (const file of ['../plugins/forms/guides/use.md', '../plugins/forms/guides/build.md', 'plugins/resend.md', 'plugins/offline-store.md', 'plugins/declarations.md', 'plugins/operations.md', '../internal/publishing/form.md', 'plugins/forms-dashboard.md', 'plugins/admin-pages.md', '../internal/publishing/build.md', 'plugins/provider-registry.md', 'plugins/resend-api.md', 'plugins/email-admission.md']) {
    assert.ok(index.includes(`](${file})`), file);
    assert.ok(guide(`docs/${file}`).trim().length > 0, file);
  }
  assert.match(guide('docs/plugins/offline-store.md'), /only installed state here is \*\*off\*\*/);
  assert.doesNotMatch(agents, /Some kinds of field[^\n]*a file or bold/);
});

test('the limits in the guide are the ones in the code', () => {
  const rows = new Map(guide('docs/reference/limits.md').split('\n').flatMap(line => { const [, what, limit] = /^\| (.+?) \| (.+) \|$/.exec(line) ?? []; return what ? [[what.replaceAll('*', ''), limit!] as const] : []; }));
  const IN = { server: 'apps/server/src/', storage: 'internal/persistence/' };
  // A string in a freeze request uses the copy bound, not the former 100,000-character limit.
  assert.match(guide(`${IN.server}releases/http.ts`), /text\(v, LARGEST_COPY\)/);
  assert.match(rows.get('Changes in one copy') ?? '', /A text can be as long as one that is saved/);
  const importing = guide('docs/import.md');
  assert.match(importing, /A text can go out as long as it can be saved, within the copy limits/);
  assert.doesNotMatch(importing, /100,000 characters/);
  // Where each number is, and the row that has to say it.
  const LIMITS: [string, RegExp, string, (n: number) => string][] = [
    [`${IN.server}project.ts`, /LARGEST = ([\d_]+)/, 'A picture in a project, in a file of content or imported by the code', n => `${n.toLocaleString('en')} bytes`],
    [`${IN.server}pictures.ts`, /PIXELS = ([\d_]+)/, 'A PNG, JPEG or WebP picture imported directly by template code', n => `${n.toLocaleString('en')} pixels`],
    ['apps/admin/connected/shrink.ts', /LONGEST = ([\d_]+)/, 'A photograph that someone adds under Media', n => `${n.toLocaleString('en')} pixels`],
    [`${IN.server}pictures.ts`, /SENT = ([\d_]+)/, 'An SVG drawing that someone adds under Media', n => `${n.toLocaleString('en')} bytes sent`],
    [`${IN.server}pictures.ts`, /LARGEST = ([\d_]+)/, 'An SVG drawing that someone adds under Media', n => `${n.toLocaleString('en')} bytes of the drawing kept`],
    [`${IN.server}svg.ts`, /PIXELS = ([\d_]+)/, 'An SVG drawing that someone adds under Media', n => `${n.toLocaleString('en')} pixels`],
    [`${IN.server}document-library.ts`, /each: ([\d_]+), all:/, 'A document that someone adds under Media', n => `${n.toLocaleString('en')} bytes`],
    [`${IN.server}document-library.ts`, /each: [\d_]+, all: ([\d_]+)/, 'All retained documents together', n => `${n.toLocaleString('en')} bytes`],
    [`${IN.server}media.ts`, /read\('DOCUMENT_MB', each, LIMITS.each, ([\d_]+)\)/, 'A document that someone adds under Media', n => `${(n / 1_000_000).toLocaleString('en')} MB`],
    [`${IN.server}media.ts`, /read\('DOCUMENTS_MB', all, LIMITS.all, ([\d_]+)\)/, 'All retained documents together', n => `${(n / 1_000_000).toLocaleString('en')} MB`],
    ['internal/files/files.ts', /spare = ([\d_]+)/, 'Free space for documents', n => `${n.toLocaleString('en')} bytes`],
    [`${IN.server}document-library.ts`, /label.length > (\d+)/, 'A document’s name', n => `${n} characters`],
    [`${IN.server}content.ts`, /MOST = ([\d_]+)/, 'An entry in a file of content', n => `${n.toLocaleString('en')} bytes`],
    [`${IN.server}serve.ts`, /LIMIT = ([\d_]+)/, 'One change that someone saves', n => `${n.toLocaleString('en')} bytes`],
    [`${IN.server}releases/http.ts`, /PARTS = ([\d_]+)/, 'Changes in one copy', n => `${n.toLocaleString('en')} JSON values`],
    [`${IN.server}releases/http.ts`, /MANY = ([\d_]+)/, 'Changes in one copy', n => `${n.toLocaleString('en')} fields`],
    [`${IN.server}releases/http.ts`, /LARGEST_COPY = ([\d_]+)/, 'Changes in one copy', n => `${n.toLocaleString('en')} bytes`],
    [`${IN.server}releases/http.ts`, /text\(v\.note, (\d+)\)/, 'A note for the reviewer', n => `${n.toLocaleString('en')} characters`],
    [`${IN.server}releases/gateway.ts`, /transaction_timeout', '(\d+)s'/, 'Making a copy', n => `${n} seconds`],
    [`${IN.server}agents.ts`, /<= (\d+)\)?;\n\/\*\* How far/, 'How long an owner lets one in', n => `${n / 24} days`],
    [`${IN.server}agents.ts`, /MOST = (\d+)/, 'New entries', n => `${n} in 24 hours`],
    [`${IN.server}agents.ts`, /list\.length <= (\d+)/, 'Single entries it may be given', n => `${n}.`],
    [`${IN.server}identity.ts`, /expiresIn: (\d+) \* 60 \* 60/, 'Being signed in', n => `${n} hours`],
    [`${IN.server}installation.ts`, /interval '(\d+) minutes'/, 'A code from `wiblet claim`', n => `${n} minutes`],
    [`${IN.server}people.sql`, /interval '(\d+) days'/, 'An invitation, or a new sign-in link', n => `${n} days`],
    [`${IN.storage}structure.sql`, /> (\d+) THEN 'Use \d+ characters or fewer/, 'What an owner calls a collection or a field in the admin', n => `${n} characters`],
    [`${IN.storage}draft.sql`, /jsonb_array_length\(value\) <= (\d+)/, 'A menu', n => `${n} items`],
  ];
  for (const [file, where, row, says] of LIMITS) {
    const found = where.exec(guide(file))?.[1];
    assert.ok(found, `${row}: its number isn't in ${file} any more. Correct the pattern here, and docs/reference/limits.md if it changed`);
    assert.ok(new RegExp(`(?<![\\d,.])${says(Number(found.replaceAll('_', ''))).replace('.', '\\.')}`).test(rows.get(row) ?? ''), `${row}: the code says ${says(Number(found.replaceAll('_', '')))}, and docs/reference/limits.md ${rows.get(row) ?? 'has no such row'}`);
  }
});

test('the guide to setting up names the database image that Wiblet starts', () => {
  const image = /image: (postgres:\S+)/.exec(guide('apps/server/compose.yaml'))![1]!;
  assert.ok(guide('docs/setup.md').includes(`docker pull ${image}\n`), image);
});

test('the steps to add a field work as they are written', () => {
  const said = guide('docs/change-a-site.md'), at = join(mkdtempSync(join(tmpdir(), 'wiblet-guide-')), 'my-site'); cpSync(`${ROOT}projects/gallery`, at, { recursive: true });
  const fence = (kind: string) => new RegExp(`\`\`\`${kind}\\n([^]*?)\\n *\`\`\``).exec(said)![1]!.trim();
  const edit = (file: string, change: (was: string) => string) => writeFileSync(join(at, file), change(readFileSync(join(at, file), 'utf8')));
  const check = () => { const { status, stdout, stderr } = spawnSync(process.execPath, [`${ROOT}apps/server/src/wiblet.ts`, 'check', at], { encoding: 'utf8' }); return { status, says: stdout + stderr }; };
  try {
    edit('wiblet.json', was => { const site = JSON.parse(was); site.schema.fields.push(JSON.parse(fence('json'))); return JSON.stringify(site); });
    assert.match(check().says, /leaves out price/);
    edit('fixtures.json', was => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(was)).map(([id, body], i) => [id, { ...body as object, price: i ? null : '£6' }]))));
    const undrawn = check(); assert.equal(undrawn.status, 0, undrawn.says); assert.match(undrawn.says, /No page shows Price/);
    const room = "'No room yet')}</p>"; edit('template/site.ts', was => { assert.ok(was.includes(room)); return was.replace(room, () => room + fence('ts')); });
    const drawn = check(); assert.equal(drawn.status, 0, drawn.says); assert.doesNotMatch(drawn.says, /Worth a look/);
    const built = join(at, '..', 'built'); assert.equal(spawnSync(process.execPath, [`${ROOT}apps/server/src/wiblet.ts`, 'build', at, built]).status, 0);
    assert.match(readFileSync(join(built, 'exhibitions/paper-weather/index.html'), 'utf8'), /<p class="price">£6<\/p>/);
  } finally { rmSync(join(at, '..'), { recursive: true }); }
});

test('its way for a site in React works on the empty project', () => {
  const said = guide('docs/change-a-site.md'), [ask, print] = [...said.matchAll(/```tsx\n([^]*?)\n```/g)].map(([, code]) => code!), at = join(mkdtempSync(join(tmpdir(), 'wiblet-guide-')), 'my-site');
  cpSync(`${ROOT}starter/blank`, at, { recursive: true }); const page = join(at, 'template/pages/home.tsx'), top = "  const heading = text('heading', 'Hello');\n", last = '{intro.filled && <p>{intro}</p>}\n';
  try {
    writeFileSync(join(at, 'wiblet.json'), readFileSync(join(at, 'wiblet.json'), 'utf8').replace('"id": ""', '"id": "my-site"'));
    const was = readFileSync(page, 'utf8'); assert.ok(was.includes(top) && was.includes(last)); writeFileSync(page, was.replace(top, () => `${top}  ${ask}\n`).replace(last, () => `${last}    ${print}\n`));
    const { status, stdout, stderr } = spawnSync(process.execPath, [`${ROOT}apps/server/src/wiblet.ts`, 'check', at], { encoding: 'utf8' }); assert.equal(status, 0, stdout + stderr);
    assert.match(stdout, /Price/); assert.doesNotMatch(stdout, /Worth a look/);
  } finally { rmSync(join(at, '..'), { recursive: true }); }
});
