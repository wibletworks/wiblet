import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checked } from '../src/checked.ts';
import { Broken, sound, worthALook } from '../src/project.ts';
import { asId, idFor, settle, VALID } from '../src/site-id.ts';
import { wrongTypes } from '../src/types.ts';
import { madeFor, VERSION } from '../src/version.ts';

// starter/blank, the project that a developer clones, as Wiblet itself reads it. On its own, with the developer package, it is tried in tools/site-package.
const BLANK = fileURLToPath(new URL('../../../starter/blank', import.meta.url)), read = (...at: string[]) => readFileSync(join(...at), 'utf8');
function copy(t: TestContext, folder = 'lighthouse'): string {
  const work = mkdtempSync(join(tmpdir(), 'wiblet-blank-')), at = join(work, folder);
  t.after(() => rmSync(work, { recursive: true, force: true }));
  cpSync(BLANK, at, { recursive: true, filter: from => !/node_modules|wiblet-env\.d\.ts$/.test(from.slice(BLANK.length)) });
  return at;
}
const change = (file: string, was: string, is: string) => { const text = readFileSync(file, 'utf8'); assert.equal(text.split(was).length, 2, `${file} has “${was}” once`); writeFileSync(file, text.replace(was, () => is)); };
const problems = (at: string) => sound(at).then(() => assert.fail('it was sound'), error => { assert.ok(error instanceof Broken, String(error)); return error as Broken; });

test('it has no ID of its own, and an import would say which line to add', async t => {
  const at = copy(t), { problems: [only, ...more] } = await problems(at);
  assert.deepEqual([only!.says, more], ['The project has no ID yet.', []]);
  assert.match(only!.fix, /^write one in wiblet\.json, such as "id": "lighthouse"\./);
});

test('once it has one, it is sound with nothing worth a look, and its types are right without npm install', async t => {
  const at = copy(t); settle(at);
  const p = await sound(at);
  assert.deepEqual([p.id, p.name, p.pages, p.schema.none], ['lighthouse', 'Lighthouse', ['/'], true]);
  assert.deepEqual(await worthALook(p), []);
  assert.deepEqual(wrongTypes(p, 'trusted-local'), []);
  assert.match(await checked(at), /Not checked: types, how it looks, accessibility\.$/, 'TypeScript reads more than the project, so it only runs when its developer lets it');
  assert.match(await checked(at, 'trusted-local'), /^Lighthouse is sound\. 1 page drawn[^]*Home, at \/: Heading \(heading\), Intro \(intro\)\n[^]*Not checked: how it looks, accessibility\.$/);
});

test('every example in its guide works as it is written', async t => {
  const at = copy(t), guide = read(at, 'AGENTS.md'); settle(at);
  const files = [...guide.matchAll(/```tsx\n\/\/ (\S+)\n([^]*?)```/g)];
  assert.deepEqual(files.map(f => f[1]), ['template/pages/visit.tsx', 'template/pages/events.tsx']);
  for (const [, name, text] of files) writeFileSync(join(at, name!), text!);
  mkdirSync(join(at, 'pictures')); writeFileSync(join(at, 'pictures/door.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><path fill="#363" d="M0 0h3v2H0z"/></svg>'); cpSync(join(at, 'pictures/door.svg'), join(at, 'template/logo.svg'));
  const says = (line: string) => { assert.ok(guide.includes(line), `the guide has ${line}`); return line; };
  // What the text says to add, in the places it names.
  change(join(at, 'wiblet.json'), '"format": 1,', `"format": 1,\n  ${says('"pictures": [{ "id": "door", "label": "The green door", "file": "pictures/door.jpg" }]').replace('.jpg', '.svg')},`);
  const site = join(at, 'template/site.tsx');
  change(site, "import { page, site } from 'wiblet';", "import { entryPages, longText, page, picture, site, template, title } from 'wiblet';\nimport { EventList, EventPage, events } from './pages/events';\nimport { Visit } from './pages/visit';");
  change(site, "const home = page('home', '/', 'Home', Home);", `const home = page('home', '/', 'Home', Home);
${says('const paragraphs = (words: string) => words.split(/\\n\\s*\\n/).map((part, n) => <p key={n}>{part}</p>);')}
const Words = () => <article><h1>{title}</h1>${says('<div>{about.as(paragraphs)}</div>').replace('about', "longText('body')")}{${says("picture('photo', { asset: 'door', alt: 'A green door.' })")}}</article>;
${says("const visit = page('visit', '/visit', 'Visit', Visit);")}
${says("const words = template('words', 'Words', Words);")}
const about = ${says("words.page('about', '/about', 'About', { body: 'What it says at first.' })")};
const list = page('events', '/events', 'Events', () => <><h1>{title}</h1><EventList /></>);`);
  change(site, 'layout: Layout,', `${says('layout: props => <Layout links={[home, visit]} {...props} />')},`);
  change(site, 'pages: [home],', `pages: [home, visit, words, about, list, ${says("entryPages('/events', EventPage, { of: events })")}],`);
  const layout = join(at, 'template/layout.tsx');
  change(layout, "import { details, usePage } from 'wiblet';", "import { design, details, menu, usePage, type Item } from 'wiblet';\nimport logo from './logo.svg';");
  change(layout, '{ children }: { children?: ReactNode }', '{ links, children }: { links: Item[]; children?: ReactNode }');
  change(layout, "  return <html", `  const phone = ${says("details.text('phone', '01632 960 142')")}, accent = ${says("design.colour('accent', '#7a3b1d')")}, nav = ${says("menu('main', 'Main menu', links)")};\n  return <html`);
  change(layout, '<style>{style}</style>', says('<style>{`:root{--accent:${accent}}`}{style}</style>'));
  change(layout, '<header>', `<ul>{${says("nav.as(links => links.map(l => <li key={l.href}><a href={l.href} aria-current={l.here ? 'page' : undefined}>{l.label}</a></li>))")}}</ul><p>{phone}</p><header>${says('<img src={logo} alt="…" />')}`);
  change(join(at, 'template/site.css'), 'img {', 'a { color: var(--accent) }\nimg {');
  const p = await sound(at);
  for (const path of ['/', '/visit', '/about', '/events']) assert.ok(p.pages.includes(path), path);
  assert.deepEqual(p.schema.parts?.collections?.map(c => [c.id, c.plural, c.path, c.fields.map(f => `${f.id} ${f.type}`)]), [['event', 'Events', '/events', ['day date', 'about long-text', 'cover image']]]);
  assert.deepEqual(wrongTypes(p, 'trusted-local'), []);
  assert.deepEqual(await worthALook(p), []);
});

test('a project with only one of schema and fixtures is told of the other', async t => {
  const at = copy(t); settle(at);
  change(join(at, 'wiblet.json'), '"format": 1,', '"format": 1,\n  "fixtures": "fixtures.json",'); writeFileSync(join(at, 'fixtures.json'), '{}');
  assert.match((await problems(at)).message, /The schema needs a "label"[^]*leaves out both "schema" and "fixtures"/);
});

test('naming a site writes an ID that is right, and nothing else changes', async t => {
  const named = (folder: string, name?: string) => { const at = copy(t, folder), was = read(at, 'wiblet.json'), done = settle(at, name === undefined ? {} : { name })!; return { at, was, done, is: JSON.parse(read(at, 'wiblet.json')) as { id: string; name: string }, text: read(at, 'wiblet.json') }; };
  const { at, was, text, done } = named('whatever', 'Café “Lighthouse” & Søn');
  assert.deepEqual(done, { id: 'cafe-lighthouse-s-n', name: 'Café “Lighthouse” & Søn' });
  assert.equal(text, was.replace('""', '"cafe-lighthouse-s-n"').replace('My site', done.name));
  assert.equal(JSON.parse(read(at, 'package.json')).name, done.id);
  assert.equal(settle(at, { name: 'Another' }), undefined);
  assert.equal(read(at, 'wiblet.json'), text);
  // From the folder, whatever it is called.
  for (const [folder, id, name] of [['lighthouse-studio', 'lighthouse-studio', 'Lighthouse studio'], ['2027 Shop!', 'shop', 'Shop'], ['Tin_Roof', 'tin-roof', 'Tin roof']] as const) assert.deepEqual(named(folder).is, { ...named(folder).is, id, name });
  // With nothing to go by, two never get the same.
  for (const folder of ['my-site', 'wiblet-site', '東京', '2027', 'site']) {
    const [one, other] = [named(folder).is, named(folder).is];
    assert.match(one.id, /^site-[0-9a-f]{6}$/); assert.notEqual(one.id, other.id); assert.equal(one.name, 'My site');
  }
  const tokyo = named('東京', '東京'); assert.match(tokyo.is.id, /^site-/); assert.equal(tokyo.is.name, '東京');
  for (const words of ['A'.repeat(200), '-- 9 a', 'Ünïcode – dash', 'constructor']) { const id = idFor('/nowhere', words); assert.match(id, VALID); assert.equal(id, asId(words)); }
});

test('it leaves a project alone that it can’t name without a doubt', t => {
  const at = copy(t), file = join(at, 'wiblet.json');
  // An ID further down isn’t the site’s.
  writeFileSync(file, '{ "format": 1, "name": "Tin Roof", "template": "template/site.tsx", "pictures": [{ "id": "", "label": "Roof", "file": "roof.svg" }] }');
  assert.equal(settle(at)!.id, 'tin-roof');
  assert.deepEqual([JSON.parse(readFileSync(file, 'utf8')).id, JSON.parse(readFileSync(file, 'utf8')).pictures[0].id], ['tin-roof', '']);
  for (const text of ['not JSON', '[]', 'null', '{ "id": 3 }', '{ "id": "UPPER" }']) { writeFileSync(file, text); assert.equal(settle(at), undefined); assert.equal(readFileSync(file, 'utf8'), text); }
  for (const text of ['{ "id": "", "name": null }', '{ "id": "", "name": {} }']) { writeFileSync(file, text); assert.equal(settle(at), undefined); }
  // However a program wrote the name, there is one of it afterwards.
  writeFileSync(file, '{"id":"","name":"Caf\\u00e9 \\/ Bar","format":1}'); assert.equal(settle(at)!.name, 'Café / Bar'); assert.equal(readFileSync(file, 'utf8'), '{"id":"cafe-bar","name":"Caf\\u00e9 \\/ Bar","format":1}');
  writeFileSync(file, '\ufeff{\r\n  "id": "",\r\n  "name": "My site"\r\n}\r\n'); assert.equal(settle(at, { name: '$& "x" \\ y' })!.id, 'x-y'); assert.equal(readFileSync(file, 'utf8'), '\ufeff{\r\n  "id": "x-y",\r\n  "name": "$& \\"x\\" \\\\ y"\r\n}\r\n');
  // What a link leads to isn’t this project’s.
  const other = join(at, 'other.json'); writeFileSync(other, '{ "id": "", "name": "Tin Roof" }'); rmSync(file); symlinkSync(other, file); assert.equal(settle(at), undefined); assert.equal(readFileSync(other, 'utf8'), '{ "id": "", "name": "Tin Roof" }');
  assert.equal(settle(join(at, 'nowhere')), undefined);
});

test('it says once which Wiblet it is for, and another one says so and goes on', async t => {
  assert.equal(JSON.parse(read(BLANK, 'package.json')).devDependencies.wiblet, `https://github.com/wibletworks/wiblet/releases/download/v${VERSION}/wiblet-${VERSION}.tgz`, 'starter/blank is for this Wiblet: change both together');
  const at = copy(t), said = (wiblet: unknown, mine: string) => { writeFileSync(join(at, 'package.json'), JSON.stringify({ devDependencies: { wiblet } })); return madeFor(at, mine); };
  for (const same of ['0.3.0', '^0.3.1', '~0.3', 'https://example.test/wiblet-0.3.2.tgz', 'file:../wiblet-0.3.0.tgz', 'file:/home/me/v2.1/wiblet-0.3.0.tgz', 'https://192.168.1.5/wiblet-0.3.0.tgz', 'link:../../node-22.15/wiblet', 'github:wibletworks/wiblet#v0.3.0', '0.3.0-beta.1', '>0.0.9', 'workspace:*', 'latest', '*', undefined, 7]) assert.equal(said(same, '0.3.4'), '', String(same));
  assert.equal(said('0.3.0', '0.2.9'), 'This project was made with Wiblet 0.3, and this is 0.2, which is older. If something in it isn’t known here, bring Wiblet up to date first.');
  for (const other of ['https://example.test/wiblet-0.3.0.tgz', 'github:wibletworks/wiblet#v0.3.0']) assert.match(said(other, '0.4.0'), /with Wiblet 0\.3, and this is 0\.4, which is newer/);
  assert.match(said('^0.3.0', '1.0.0'), /made with Wiblet 0\.3, and this is 1\.0, which is newer\. .* to 1\.0\.0 and run npm install/);
  for (const text of ['not JSON', 'null', '[]', '{ "devDependencies": null }']) { writeFileSync(join(at, 'package.json'), text); assert.equal(madeFor(at), ''); }
  rmSync(join(at, 'package.json')); assert.equal(madeFor(at), '');
  // Something that this Wiblet doesn’t know is told with it.
  writeFileSync(join(at, 'package.json'), '{ "devDependencies": { "wiblet": "99.0.0" } }'); settle(at);
  assert.match(await checked(at), /is sound\.[^]*This project was made with Wiblet 99\.0/);
  change(join(at, 'wiblet.json'), '"format": 1,', '"format": 1,\n  "tomorrow": true,');
  assert.match((await problems(at)).message, /The manifest can’t have “tomorrow”[^]*This project was made with Wiblet 99\.0, and this is .*, which is older\./);
});

test('its own folder is under the MIT licence, and brings nothing of Wiblet’s own', () => {
  assert.match(read(BLANK, 'LICENSE'), /^MIT License\n\nCopyright \(c\) 2026 Jayden Nawotka\n/);
  assert.ok(!existsSync(join(dirname(BLANK), 'blank/dist')));
});
