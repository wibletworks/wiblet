import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { make } from '../src/git/make.ts';
import { Broken, sound, worthALook } from '../src/project.ts';
import { settle } from '../src/site-id.ts';
import { wrongTypes } from '../src/types.ts';

// The guides in starter/blank/docs, which someone has who has nothing else of Wiblet’s. Every example in them is tried here as it is written: whoever
// reads them in order has built this site.

const BLANK = fileURLToPath(new URL('../../../starter/blank', import.meta.url)), read = (...at: string[]) => readFileSync(join(...at), 'utf8');
const guide = (name: string) => read(BLANK, 'docs', name), PAGES = ['1-start.md', '2-pages.md', '3-fields.md', '4-collections.md'];
const put = (file: string, text: string | Uint8Array) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
function start(t: TestContext): string {
  const work = mkdtempSync(join(tmpdir(), 'wiblet-guides-')), at = join(work, 'lighthouse'); t.after(() => rmSync(work, { recursive: true, force: true }));
  cpSync(BLANK, at, { recursive: true, filter: from => !/node_modules|wiblet-env\.d\.ts$/.test(from.slice(BLANK.length)) }); settle(at);
  // What the guides name and can’t show.
  put(join(at, 'brand/letters.woff2'), Buffer.from('wOF2 invented for a test'));
  return at;
}
/** Puts in what a page of the guide shows: whole files, and keys of wiblet.json. */
function follow(at: string, text: string): void {
  for (const [, kind, inside] of text.matchAll(/```(\w+)\n([^]*?)```/g)) {
    if (kind === 'sh') continue;
    if (kind === 'svg') { assert.match(text, /Save it as `pictures\/door\.svg`, and again as `template\/mark\.svg`:\n\n```svg/); for (const file of ['pictures/door.svg', 'template/mark.svg']) put(join(at, file), inside!); continue; }
    if (kind === 'json') { const file = join(at, 'wiblet.json'); writeFileSync(file, JSON.stringify({ ...JSON.parse(read(file)), ...JSON.parse(`{${inside}}`) }, null, 2)); continue; }
    const name = /^(?:\/\/ (\S+)|\/\* (\S+) \*\/)\n/.exec(inside!); assert.ok(name, `an example says which file it is: ${inside!.slice(0, 60)}`);
    put(join(at, name[1] ?? name[2]!), inside!);
  }
}
const clean = async (at: string) => { const p = await sound(at); assert.deepEqual(wrongTypes(p, 'trusted-local'), []); assert.deepEqual(await worthALook(p), []); return p; };
/** The first cells of the table under this heading, without its head. */
const cells = (text: string, heading: string): string[] => { const part = text.split(new RegExp(`^## ${heading}$`, 'm'))[1]!.split(/^## /m)[0]!; return part.split('\n').filter(l => l.startsWith('| ')).slice(2).map(l => l.slice(2, l.indexOf(' | '))); };
const code = (cell: string) => /^`(.*)`$/.exec(cell)![1]!;

test('someone who follows the guides has a sound site after each page', async t => {
  const at = start(t), pages: string[][] = [];
  for (const name of PAGES) { follow(at, guide(name)); pages.push((await clean(at)).pages); }
  assert.deepEqual(pages.slice(0, 3), [['/'], ['/', '/about', '/visit'], ['/', '/about', '/visit']]);
  assert.deepEqual((await clean(at)).schema.parts?.collections?.map(c => [c.id, c.label, c.plural, c.path, c.fields.map(f => `${f.id} ${f.type}`).sort()]), [['event', 'Event', 'Events', '/events', ['about long-text', 'cover image', 'day date', 'host choice', 'price text', 'state text']], ['person', 'Person', 'People', '/people', ['bio long-text']]]);
  follow(at, read(BLANK, 'AGENTS.md')); await clean(at);
});

test('a folder that Wiblet made is as the first page says, and its commands are those of Wiblet’s own guides', async t => {
  const work = mkdtempSync(join(tmpdir(), 'wiblet-made-')); t.after(() => rmSync(work, { recursive: true, force: true }));
  const made = make('Lighthouse', { from: BLANK, projects: work }), at = join(work, 'lighthouse'), git = (...words: string[]) => execFileSync('git', words, { cwd: at, encoding: 'utf8' });
  assert.deepEqual(made, { folder: 'lighthouse', id: 'lighthouse' }); assert.equal(git('rev-list', '--count', 'HEAD'), '1\n'); assert.equal(git('status', '--short'), '');
  assert.equal(settle(at, { name: 'Another' }), undefined, 'it can’t be named again'); await clean(at);
  const part = guide('1-start.md').split('## If Wiblet made the folder')[1]!.split('\n## ')[0]!, commands = [...part.matchAll(/`([^`]*projects\/lighthouse[^`]*)`/g)].map(m => m[1]!), agents = read(BLANK, '../../docs/agents.md');
  assert.equal(commands.length, 4); for (const command of commands) assert.ok(agents.includes(`\`${command}\``), command);
  assert.doesNotMatch(part, /```sh/, 'it names nothing and starts no repository');
});

test('the table of fields has every kind there is, and each works as it is written', async t => {
  const at = start(t); for (const name of PAGES.slice(0, 3)) follow(at, guide(name));
  const kinds = cells(guide('3-fields.md'), 'Every kind').map(code), names = kinds.map(k => k.split('(')[0]!), source = read(BLANK, '../../apps/server/src/react/fields.ts');
  assert.deepEqual([...names].sort(), [...[...source.matchAll(/^    (\w+): function /gm)].map(m => m[1]!), 'title'].sort());
  put(join(at, 'template/pages/home.tsx'), `import { ${names.join(', ')} } from 'wiblet';\nexport function Home() {\n${kinds.map((k, n) => `  const f${n} = ${k};`).join('\n')}\n  return <h1>${kinds.map((k, n) => k.startsWith('colour') ? `{f${n}.value}` : `{f${n}}`).join(' ')}</h1>;\n}\n`);
  const p = await sound(at); assert.deepEqual(wrongTypes(p, 'trusted-local'), []);
  assert.deepEqual(p.schema.parts!.pages!.fields.filter(f => names.some((n, i) => kinds[i]!.includes(`'${f.id}'`))).length, kinds.length - 1);
  for (const [kind, label] of kinds.flatMap(k => { const label = /label: '([^']+)'/.exec(k)?.[1]; return label ? [[k, label]] : []; })) assert.ok(p.schema.parts!.pages!.fields.some(f => f.label === label), kind);
});

test('the table of an entry has all that one gives, and each works as it is written', async t => {
  const at = start(t); for (const name of PAGES) follow(at, guide(name));
  const all = cells(guide('4-collections.md'), 'An entry').flatMap(c => c.split(', ').length === 2 && !c.includes('(') ? c.split(', ').map(code) : [code(c)]), names = all.map(a => /^entry\.(\w+)/.exec(a)![1]!), source = read(BLANK, '../../apps/server/src/react/entries.ts').split('export class CollectionEntry')[1]!.split('\n}')[0]!;
  assert.deepEqual([...names].sort(), [...[...source.matchAll(/^  (?:get )?(\w+)\((?!home)/gm)].map(m => m[1]!), 'id'].sort());
  put(join(at, 'template/pages/event.tsx'), `import type { CollectionEntry } from 'wiblet';\nexport function Event({ entry }: { entry: CollectionEntry }) {\n  return <article>${all.map(a => `<div>{${a}}</div>`).join('')}</article>;\n}\n`);
  const p = await sound(at); assert.deepEqual(wrongTypes(p, 'trusted-local'), []);
  assert.deepEqual(p.schema.parts!.collections!.find(c => c.id === 'event')!.fields.map(f => f.id).sort(), ['about', 'cover', 'day', 'film', 'host', 'price', 'programme', 'state']);
});

test('a level can be added later as text, or be a collection that a page lists, as the guide says', async t => {
  const later = guide('4-collections.md').split('## Add a field later')[1]!, [, text] = /that is `(entry\.text\([^`]+)`/.exec(later)!, [, levels, , link] = /`(collection\(([^`]+)\))`, and `(entry\.choice\([^`]+)`/.exec(later)!;
  const at = start(t), event = join(at, 'template/pages/event.tsx'), page = join(at, 'template/pages/events.tsx'); for (const name of PAGES) follow(at, guide(name));
  const with_ = (field: string) => writeFileSync(event, read(BLANK, 'docs/4-collections.md').match(/```tsx\n(\/\/ template\/pages\/event\.tsx\n[^]*?)```/)![1]!.replace('  return <article', `  const level = ${field};\n  return <article`).replace('<h1>{entry.title}</h1>', '<h1>{entry.title}</h1>{level.filled && <p>{level}</p>}'));
  const asked = async () => Object.fromEntries((await clean(at)).schema.parts!.collections!.map(c => [c.id, c.fields.filter(f => f.id === 'level').map(f => f.type)]));
  with_(text!); assert.deepEqual(await asked(), { event: ['text'], person: [] });
  with_(link!); assert.equal((await asked()).levels, undefined, 'nothing asks for the levels until a page lists them');
  writeFileSync(page, read(page).replace("from 'wiblet';", "from 'wiblet';\nimport { collection, useEntries } from 'wiblet';").replace('export function', `const levels = ${levels};\nexport function`).replace('<h1>{title}</h1>', '<h1>{title}</h1><ul>{useEntries(levels).map(l => <li key={l.id}>{l.title}</li>)}</ul>'));
  assert.deepEqual(await asked(), { event: ['choice'], levels: [], person: [] }); assert.equal((await clean(at)).schema.parts!.collections!.find(c => c.id === 'event')!.fields.find(f => f.id === 'level')!.target, 'levels');
});

/** What brings each message of docs/5-errors.md, by a few of its words. */
const home = (body: string, before = '', names = 'longText, text') => ['template/pages/home.tsx', `import { ${names} } from 'wiblet';\n${before}\nvoid [${names}];\nexport function Home() {\n  const lead = text('lead', 'Hello');\n  ${body}\n}\n`] as const;
const WRONG: { [words: string]: readonly [file: string, text: string] } = {
  'useState needs': home('const [open] = useState(false);\n  return <h1>{lead}{open}</h1>;', "import { useState } from 'react';"),
  'has onClick': home('return <button onClick={() => {}}>{lead}</button>;'),
  'use client': ['template/pages/home.tsx', "'use client';\nexport function Home() { return <h1>a</h1>; }\n"],
  'clsx isn': home('return <h1 className={clsx()}>{lead}</h1>;', "import clsx from 'clsx';"),
  'There is no ./hom': home('return <h1>{lead}{x}</h1>;', "import { x } from './hom';"),
  'panel is in': home("return <>{lead.value === 'yes' && <Panel />}</>;", "const Panel = () => <p>{text('panel', 'More')}</p>;"),
  'lead is read': home('return <h1>{lead}</h1>;', "const early = text('lead', 'Hello').value; void early;"),
  'lead.toUpperCase': home('return <h1>{(lead as any).toUpperCase()}</h1>;'),
  'lead starts as': home("return <h1>{lead}{text('lead', 'Goodbye')}</h1>;"),
  'lead is a field of two kinds': home("return <h1>{lead}{longText('lead', 'Hello')}</h1>;"),
  'holds a date': home('return <><h1>{lead}</h1><p>{new Date(0) as any}</p></>;'),
  'is written as words': home("return <><h1>{lead}</h1><p style={'color:red' as any}>a</p></>;"),
  'Styles can': ['template/site.css', "@import url('more.css');"],
  'CSS modules': home('return <h1 className={s}>{lead}</h1>;', "import s from '../a.module.css';"),
  '/ links to': home('return <><h1>{lead}</h1><a href="/visti">Visit</a></>;'),
  '/ has a script': home('return <><h1>{lead}</h1><iframe title="Map" src="https://maps.example.test/x" /></>;'),
  'There is a page for each entry': ['template/site.tsx', "import { entryPages, page, site } from 'wiblet';\nimport { Layout } from './layout';\nimport { Home } from './pages/home';\nexport const { parts, pages, render } = site({ layout: Layout, pages: [page('home', '/', 'Home', Home), entryPages('/events', ({ entry }) => <h1>{entry.title}</h1>)] });\n"],
  'about stands for two things': ['template/site.tsx', "import { collection, entryPages, page, site } from 'wiblet';\nimport { Layout } from './layout';\nimport { Home } from './pages/home';\nconst a = collection('a'), b = collection('b');\nexport const { parts, pages, render } = site({ layout: Layout, pages: [page('home', '/', 'Home', Home), entryPages('/a', ({ entry }) => <h1>{entry.title}{entry.text('about')}</h1>, { of: a }), entryPages('/b', ({ entry }) => <h1>{entry.title}{entry.text('about')}</h1>, { of: b })] });\n"],
  'lead is something else': ['template/site.tsx', "import { collection, page, site, text, useEntries } from 'wiblet';\nimport { Layout } from './layout';\nconst leads = collection('lead');\nconst Home = () => <h1>{text('lead', 'Hello')}{useEntries(leads).map(e => <i key={e.id}>{e.title}</i>)}</h1>;\nexport const { parts, pages, render } = site({ layout: Layout, pages: [page('home', '/', 'Home', Home)] });\n"],
  'isn’t the same page': home('return <h1>{lead}{Math.random()}</h1>;'),
  'lostHeading is a field of pages': ['template/pages/not-found.tsx', "import { text } from 'wiblet';\nexport const NotFound = () => <h1>{text('lostHeading', 'Not here')}</h1>;\n"],
  'The manifest can': ['wiblet.json', '{ "format": 1, "id": "lamp", "name": "Lamp", "template": "template/site.tsx", "colour": "red" }'],
  '/logo.png is': home('return <><h1>{lead}</h1><img src="/logo.png" alt="" /></>;'),
  '/ has a picture': home('return <><h1>{lead}</h1><img src="https://example.test/logo.png" alt="" /></>;'),
  '/ has a form': home('return <><h1>{lead}</h1><form><button>Send</button></form></>;'),
  'Nobody can press': home('return <h1>{`${lead}`}</h1>;'),
  'No page shows Motto': home("details.text('motto', 'Slow is fine');\n  return <h1>{lead}</h1>;", '', 'details, longText, text'),
  'lead is asked for': home("return <h1>{lead === ('x' as unknown) ? 'a' : 'b'}</h1>;"),
  'A list of entries': home('return <><h1>{lead}</h1>{useEntries().map(e => <i key={e.id}>{e.title}</i>)}</>;', '', 'longText, text, useEntries'),
};
test('each message in the guide is one that the check gives, for what it says', async t => {
  const text = guide('5-errors.md'), stops = cells(text, 'It stops at these'), look = cells(text, 'Worth a look'), plain = (s: string) => s.replace(/`/g, '').replace(/\s+/g, ' '), cases = { ...WRONG };
  await Promise.all([...stops, ...look].map(async cell => {
    const says = plain(cell), key = Object.keys(WRONG).find(k => says.includes(k)); assert.ok(key, `nothing here brings “${says}”`); delete cases[key];
    const at = start(t), [file, wrong] = WRONG[key]!; put(join(at, 'template/a.module.css'), 'a{}'); put(join(at, file), wrong);
    const got = await sound(at).then(async p => ({ stopped: false, said: await worthALook(p) }), (error: Broken) => { assert.ok(error instanceof Broken, `${says}: ${String(error)}`); return { stopped: true, said: error.problems }; });
    assert.equal(got.stopped, stops.includes(cell), `${says}: ${got.said.map(s => s.says).join(' | ')}`);
    assert.ok(got.said.some(s => plain(s.says).includes(says)), `“${says}” is ${got.said.map(s => s.says).join(' | ') || 'nothing'}`);
  }));
  assert.deepEqual(Object.keys(cases), []);
});

test('the guides lead only to what is there, and need nothing else of Wiblet to build a site', () => {
  const anchors = (text: string) => [...text.matchAll(/^#+ (.+)$/gm)].map(m => m[1]!.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replaceAll(' ', '-'));
  for (const [folder, name] of [...readdirSync(join(BLANK, 'docs')).map(n => ['docs', n]), ['.', 'README.md'], ['.', 'AGENTS.md']] as [string, string][]) for (const [, to] of read(BLANK, folder, name).matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https:/.test(to!)) {
      const there = /^https:\/\/(?:nodejs\.org|git-scm\.com|github\.com\/wibletworks\/wiblet(?:\/blob\/main\/docs\/setup\.md(?:#([\w-]+))?)?)$/.exec(to!); assert.ok(there && (!there[1] || anchors(read(BLANK, '../../docs/setup.md')).includes(there[1])), `${name} leads to ${to}`); continue;
    }
    const [file, anchor] = to!.split('#'), at = file ? join(BLANK, folder, file) : join(BLANK, folder, name); assert.ok(existsSync(at), `${name} leads to ${to}`);
    if (anchor) assert.ok(anchors(readFileSync(at, 'utf8')).includes(anchor), `${name} leads to ${to}`);
  }
});
