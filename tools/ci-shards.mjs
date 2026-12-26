// Node 24. Keep the normal per-file process isolation and serial server order.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, globSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const patterns = ['apps/admin/test/**/*.test.ts', 'apps/admin/test/**/*.test.tsx',
  'apps/server/test/*.test.ts', 'apps/server/test/mcp/*.test.ts'];

export function partition(files, required) {
  assert.equal(new Set(required).size, required.length, 'Duplicate inventory entry');
  assert.equal(new Set(files).size, files.length, 'Duplicate input');
  for (const file of required) assert.ok(files.includes(file), 'Missing ' + file);
  const admin = [], early = [], late = [];
  for (const file of [...files].sort()) {
    if (file.startsWith('apps/admin/test/')) admin.push(file);
    else {
      assert.match(file, /^apps\/server\/test\/(mcp\/)?[^/]+\.test\.ts$/);
      (file < 'apps/server/test/project.test.ts' ? early : late).push(file);
    }
  }
  assert.ok(admin.length && early.length && late.length, 'Empty partition');
  return { admin, early, late };
}

const minima = read(new URL('./ci-shards.json', import.meta.url));
export function inventory() {
  assert.ok(minima.every(([path, count]) => typeof path === 'string' && Number.isSafeInteger(count) && count > 0));
  assert.equal(read('package.json').scripts['test:server'],
    'node --test --test-concurrency=1 apps/server/test/*.test.ts apps/server/test/mcp/*.test.ts');
  assert.equal(read('apps/admin/package.json').scripts.test,
    'node --import tsx --test "test/**/*.test.ts" "test/**/*.test.tsx"');
  const files = globSync(patterns);
  assert.deepEqual(globSync('apps/server/test/**/*.test.ts').sort(),
    files.filter(f => f.startsWith('apps/server/')).sort(), 'Review nested server tests before sharding');
  for (const file of files) assert.ok(lstatSync(file).isFile(), file);
  return partition(files, minima.map(([file]) => file));
}

// Some test hosts explicitly exit after cleanup, before a per-file summary.
// Count actual case events by entry file. Empty file wrappers have no entryFile.
export default async function* report(events) {
  const passed = new Map();
  for await (const { type, data } of events) {
    if (type === 'test:pass' && data.details.type === 'test' && data.entryFile && !data.skip && !data.todo)
      passed.set(data.entryFile, (passed.get(data.entryFile) ?? 0) + 1);
    if (type === 'test:summary' && !data.file)
      yield JSON.stringify({ ...data, files: [...passed] }) + '\n';
  }
}

export function verify(files, { success, counts, files: entries }, minimums = minima) {
  assert.equal(success, true);
  assert.ok(counts.tests > 0 && counts.passed === counts.tests);
  for (const key of ['failed', 'cancelled', 'skipped', 'todo']) assert.equal(counts[key], 0);
  assert.deepEqual(entries.map(([path]) => path).sort(), files.map(f => resolve(f)).sort());
  assert.ok(entries.every(([, n]) => Number.isSafeInteger(n) && n > 0));
  assert.equal(counts.tests, entries.reduce((sum, [, n]) => sum + n, 0));
  const byPath = new Map(entries);
  for (const [path, minimum] of minimums) {
    if (files.includes(path)) assert.ok(byPath.get(resolve(path)) >= minimum, 'Coverage fell in ' + path);
  }
  return counts.tests;
}

export function run(files, admin = false) {
  const cwd = admin ? 'apps/admin' : '.';
  const flags = admin ? ['--import', 'tsx', '--test'] : ['--test', '--test-concurrency=1'];
  const child = spawnSync(process.execPath, [...flags,
    '--test-reporter=spec', '--test-reporter-destination=stderr',
    '--test-reporter=' + import.meta.url, '--test-reporter-destination=stdout',
    ...files.map(f => relative(cwd, f))], { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (child.error) throw child.error;
  assert.equal(child.status, 0, 'Test process failed');
  return verify(files, JSON.parse(child.stdout));
}

const scratch = '.wiblet-local';
const reservations = new WeakMap();
const layout = {
  test: ['fixture-login.json', 'state.json'],
  'test-bridge': ['state.json'],
  'test-releases': ['state.json'],
};

// Unknown names can contain private data or workflow commands. Log only
// known path components and a stable identifier for an unexpected name.
function unexpected(parent, name) {
  const id = createHash('sha256').update(name).digest('hex').slice(0, 12);
  throw Error('Unexpected output under ' + parent + ' (name digest ' + id + ')');
}

function validFixture(path, login) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid() ||
      (stat.mode & 0o7777) !== 0o600 || stat.size > 1024) return false;
  try {
    const raw = readFileSync(path, 'utf8');
    const value = JSON.parse(raw);
    const secret = s => typeof s === 'string' && /^[A-Za-z0-9_-]{32}$/.test(s);
    if (login) {
      if (!secret(value.password)) return false;
      return raw === JSON.stringify({ email: 'jo@example.test', password: value.password }, null, 2) + '\n';
    }
    const { project, database: { port, adminPassword, identityPassword, draftsPassword } } = value;
    if (typeof project !== 'string' || !/^wiblet-local-[0-9a-f]{8}$/.test(project) ||
        !Number.isInteger(port) || port < 1 || port > 65535 ||
        ![value.secret, adminPassword, identityPassword, draftsPassword].every(secret)) return false;
    return raw === JSON.stringify({ project, secret: value.secret,
      database: { port, database: 'postgres', adminPassword, identityPassword, draftsPassword } }, null, 2) + '\n';
  } catch { return false; } // Never include JSON, parsed values or parser exceptions in logs.
}

// Create fresh private directories just before Server. Its existing checkout
// helpers still generate the state and choose ports when each fixture starts.
export function reserveFixtures(cwd = '.') {
  const owners = new Map();
  for (const path of [scratch, ...Object.keys(layout).map(name => join(scratch, name))]) {
    mkdirSync(join(cwd, path), { mode: 0o700 });
    owners.set(path, lstatSync(join(cwd, path), { bigint: true }));
  }
  const ticket = Object.freeze({});
  const root = resolve(cwd);
  reservations.set(ticket, location => {
    assert.equal(resolve(location), root, 'Wrong fixture checkout');
    for (const [path, owner] of owners) {
      const dir = join(cwd, path);
      const now = lstatSync(dir, { bigint: true });
      assert.ok(now.isDirectory() && now.dev === owner.dev && now.ino === owner.ino &&
        now.uid === BigInt(process.getuid()) && (now.mode & 0o7777n) === 0o700n, 'Changed fixture directory ' + path);
      const expected = path === scratch ? Object.keys(layout) : layout[basename(path)];
      const entries = readdirSync(dir);
      for (const name of entries) if (!expected.includes(name)) unexpected(path, name);
      for (const name of expected) {
        assert.ok(entries.includes(name), 'Missing fixture ' + join(path, name));
        if (path !== scratch) assert.ok(validFixture(join(dir, name), name === 'fixture-login.json'),
          'Invalid fixture ' + join(path, name));
      }
    }
  });
  return ticket;
}

// Compare actual bytes, including assume-unchanged files and stat-cache hits.
export function cleanSource(sha, cwd = '.', fixtures) {
  const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { cwd, encoding: 'utf8' });
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.equal(git('rev-parse', 'HEAD').trim(), sha, 'Wrong revision');
  const tree = git('rev-parse', 'HEAD^{tree}').trim();
  return cleanTree(tree, cwd, fixtures);
}

export function cleanTree(tree, cwd = '.', fixtures) {
  const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { cwd, encoding: 'utf8' });
  assert.match(tree, /^[0-9a-f]{40}$/);
  assert.equal(git('write-tree').trim(), tree, 'Index changed');
  for (const row of git('ls-tree', '-rz', tree).split('\0').filter(Boolean)) {
    const [, mode, oid, path] = /^(100644|100755) blob ([0-9a-f]{40})\t(.+)$/.exec(row) ?? [];
    assert.ok(path, 'Unexpected source entry');
    const file = join(cwd, path);
    const stat = lstatSync(file);
    assert.ok(stat.isFile() && Boolean(stat.mode & 0o100) === (mode === '100755'), 'Source type or mode changed');
    const bytes = readFileSync(file);
    const actual = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    assert.equal(actual, oid, 'Source changed at ' + path);
  }
  // Include ignored outputs. Server alone has a reservation for the exact fixture tree.
  if (fixtures) {
    assert.ok(reservations.has(fixtures), 'Invalid fixture reservation');
    reservations.get(fixtures)(cwd);
  }
  const allowed = ['node_modules/', 'apps/admin/node_modules/', 'apps/bridge/node_modules/', 'apps/server/node_modules/'];
  for (const path of git('ls-files', '--others', '--directory', '-z').split('\0').filter(Boolean)) {
    if (fixtures && path === scratch + '/') continue;
    if (!allowed.includes(path) || !lstatSync(join(cwd, path.slice(0, -1))).isDirectory()) {
      if (path === scratch + '/') throw Error('Unexpected output at ' + scratch);
      // Report only reviewed names or a fixed location and type. Never
      // interpolate arbitrary Git paths, payloads or filesystem exceptions.
      const known = path === 'starter/site/wiblet-env.d.ts' ? 'starter/site (preview declaration)' :
        ['starter/site', 'starter/blank', 'apps/server', 'apps/admin', 'apps/bridge', 'projects', 'tools']
          .find(dir => path.startsWith(dir + '/')) ?? 'checkout';
      let kind = 'unknown type';
      try {
        const stat = lstatSync(join(cwd, path.replace(/\/$/, '')));
        kind = stat.isSymbolicLink() ? 'symlink' : stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'special';
      } catch { /* A vanished or unreadable output still fails the job. */ }
      unexpected(known + ' [' + kind + ']', path);
    }
  }
  return tree;
}

if (process.argv[1] === import.meta.filename) {
  const { GITHUB_JOB: job, GITHUB_SHA: sha, GITHUB_RUN_ID: id, GITHUB_RUN_ATTEMPT: attempt, GITHUB_OUTPUT } = process.env;
  assert.ok(['early', 'late'].includes(job));
  const tree = cleanSource(sha);
  const plan = inventory();
  const digest = createHash('sha256').update(JSON.stringify({ plan, minima })).digest('hex');
  if (job === 'early') {
    assert.ok(run(plan.admin, true) >= 673, 'Admin coverage fell');
    assert.equal(cleanSource(sha), tree);
  }
  const fixtures = reserveFixtures();
  assert.ok(run(plan[job]) >= (job === 'early' ? 702 : 552), 'Server coverage fell');
  assert.equal(cleanSource(sha, '.', fixtures), tree);
  appendFileSync(GITHUB_OUTPUT, 'proof=' + [job, sha, id, attempt, tree, digest].join('/') + '\n');
}
