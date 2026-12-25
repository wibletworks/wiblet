import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { leadingDirective, neverAsked } from '../src/react/bundle.ts';

test('only complete unescaped strings in the directive prologue say where a component runs', () => {
  for (const [head, kind, tail] of [
    ['', 'client', ';\nexport default 1;'],
    ['\ufeff// a comment\r\n/* another */\n"use strict";\n  ', 'server', '\nexport default 1;'],
    ['#!/usr/bin/env node\n', 'client', ''],
    ["'some words'\n", 'server', '\n!false'],
    ['', 'client', '\n++count'],
    ['', 'server', ' /* a comment\n */ export default 1;'],
  ] as const) {
    const source = head + '"use ' + kind + '"' + tail;
    assert.deepEqual(leadingDirective(source), { at: head.length, kind });
  }
  for (const source of [
    '// "use client"\nconst a = 1;',
    '/* "use server" */ const a = 1;',
    "'use client' + ' words';",
    "'use client'\n.toString()",
    "'use client'\n[0]",
    "'use client'\n(1)",
    "'use server'\n instanceof String",
    "'use client'\n in {}",
    "'use client'\n != 'x'",
    "'use client'\n as string",
    "'use\\x20client';",
    "const value = 'use server';",
    "'other' + ' expression'; 'use client';",
    "('use client');",
    '/* unterminated "use client"',
  ]) assert.equal(leadingDirective(source), undefined, source);
});

const module = new URL('../src/react/bundle.ts', import.meta.url).href;
function bounded(code: string): void {
  // Bound the runaway patterns independently of the worker's own timeout. Nothing is read from a site.
  const run = spawnSync(process.execPath, ['--max-old-space-size=96', '--input-type=module', '--eval', "import assert from 'node:assert/strict';\n" + code], {
    encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 65536,
  });
  assert.ifError(run.error); assert.equal(run.status, 0, run.stderr);
}

test('slash-heavy comments finish inside a small process', () => bounded(`
  import { leadingDirective } from ${JSON.stringify(module)};
  const slashes = '/'.repeat(40);
  assert.equal(leadingDirective(slashes + '\\nexport const x = 1;'), undefined);
  assert.equal(leadingDirective(slashes + ' "use client"\\nexport const x = 1;'), undefined);
  assert.deepEqual(leadingDirective(slashes + '\\n"use client"\\nexport const x = 1;'), {at:41,kind:'client'});
`));

const declarations = '{text,longText,date,picture,document,video,colour,option,choice}=fields;function collection(id,x){};collection("works");const held=make("details");';

test('the field scan keeps the order, first positions, known fields and collection warnings', () => {
  const code = [declarations,
    'entry.text("from-entry");',
    'text("page-missing");',
    'entry.text("from-entry");',
    'held.text("known-detail");held.text("missing-detail");',
    'entry.date("known-entry");entry.date("owned");',
    '(get()).text("after-call");',
    'data[0].text("array-entry");',
    'text("page-missing");',
  ].join('\n');
  const parts = { details: { fields: [{ id: 'known-detail' }] }, collections: [{ fields: [{ id: 'known-entry' }] }] };
  const got = neverAsked(code, parts, ['owned']);
  const expected = [
    ['page-missing', 'text("page-missing")', false],
    ['missing-detail', 'held.text("missing-detail")', false],
    ['from-entry', 'entry.text("from-entry")', true],
    ['after-call', ').text("after-call")', true],
    ['array-entry', '].text("array-entry")', true],
  ] as const;
  assert.deepEqual(got.map(p => [p.says.split(' ')[0], p.line, p.column, !!p.perhaps]), expected.map(([id, source, perhaps]) => {
    const before = code.slice(0, code.indexOf(source)).split('\n');
    return [id, before.length, before.at(-1)!.length + 1, perhaps];
  }));
});

test('a long identifier run and many unique diagnostics finish inside a small process', () => bounded(`
  import { neverAsked } from ${JSON.stringify(module)};
  const code = ${JSON.stringify(declarations)} + 'x'.repeat(400000) + ';entry.text("missing");\\n' +
    Array.from({length:3000},(_,i) => 'entry.text("missing-'+i+'");\\n').join('') + 'entry.text("missing");';
  const found = neverAsked(code, { collections: [] }, []);
  assert.equal(found.length, 3001);
  assert.equal(found[0].says.split(' ')[0], 'missing');
  assert.equal(found.at(-1).says.split(' ')[0], 'missing-2999');
`));
