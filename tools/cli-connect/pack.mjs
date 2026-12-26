#!/usr/bin/env node
// Build the private package. It keeps the checkout's folder layout, so no file is rewritten on the way.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const tools = resolve(import.meta.dirname, '..');
const own = ['cli', 'connect', 'listener', 'browser', 'exchange', 'folder', 'vault', 'profile'];
const files = [...own.map(name => ['cli-connect/' + name + '.mjs']), ['developer-cli/session.mjs'], ['cli-release/host.mjs'],
  ['cli-connect/package.json', 'package.json'], ['cli-connect/npm-shrinkwrap.json', 'npm-shrinkwrap.json'],
  ['cli-connect/README.md', 'README.md'], ['../LICENSE', 'LICENSE']];

const out = process.argv[2];
if (!out || process.argv.length !== 3) {
  console.error('node tools/cli-connect/pack.mjs <new folder>');
  process.exit(2);
}
mkdirSync(out); // Fails if it is there already.
const stage = mkdtempSync(join(tmpdir(), 'wiblet-connect-'));
try {
  for (const [from, to = from] of files) {
    mkdirSync(dirname(join(stage, to)), { recursive: true });
    copyFileSync(join(tools, from), join(stage, to));
  }
  const [{ filename, integrity }] = JSON.parse(execFileSync('npm',
    ['pack', '--json', '--ignore-scripts', '--pack-destination', resolve(out)], { cwd: stage, encoding: 'utf8' }));
  console.log(join(out, filename) + '\n' + integrity);
} finally { rmSync(stage, { recursive: true }); }
