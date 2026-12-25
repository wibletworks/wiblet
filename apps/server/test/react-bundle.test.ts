import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { leadingDirective } from '../src/react/bundle.ts';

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
