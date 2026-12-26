#!/usr/bin/env node
// Install from a reviewed checkout into a new folder. `npm ci` there takes every dependency from package-lock.json, by
// hash. A tarball can't do that: npm ignores the lock file of a package installed from one.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const tools = resolve(import.meta.dirname, '..');
const own = ['cli', 'connect', 'listener', 'browser', 'exchange', 'folder', 'vault', 'profile'];
// The same layout as the checkout, so no file is rewritten on the way.
const files = [...own.map(name => ['cli-connect/' + name + '.mjs']), ['developer-cli/session.mjs'], ['cli-release/host.mjs'],
  ['cli-connect/package.json', 'package.json'], ['cli-connect/package-lock.json', 'package-lock.json'],
  ['cli-connect/README.md', 'README.md'], ['../LICENSE', 'LICENSE']];

if (process.argv.length !== 3 || process.versions.node.split('.')[0] !== '24') {
  console.error('With Node 24: node tools/cli-connect/install.mjs <new folder>');
  process.exit(2);
}
const out = resolve(process.argv[2]);
mkdirSync(out, { mode: 0o755 }); // Fails if it is there already.
try {
  for (const [from, to = from] of files) {
    mkdirSync(dirname(join(out, to)), { recursive: true });
    copyFileSync(join(tools, from), join(out, to));
  }
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: out, stdio: 'inherit' });
  chmodSync(join(out, 'cli-connect/cli.mjs'), 0o755);
  symlinkSync('cli-connect/cli.mjs', join(out, 'wiblet-connect'));
} catch (error) {
  rmSync(out, { recursive: true, force: true });
  throw error;
}
console.log('Installed ' + join(out, 'wiblet-connect'));
