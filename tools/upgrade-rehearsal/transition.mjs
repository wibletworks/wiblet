import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { freePort } from '../../apps/server/src/checkout.ts';
import { assertLocalBuilder, dockerEndpoint } from './guards.mjs';
import { prepareProject } from './transition-project.mjs';

assert.equal(process.argv.length, 2, 'This synthetic rehearsal takes no arguments');
assert.ok(!process.env.DOCKER_HOST, 'Select a local context without a host override');
const context = execFileSync('docker', ['context', 'show'], { encoding: 'utf8' }).trim();
const endpoint = dockerEndpoint(process.env, () => execFileSync('docker',
  ['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim());
const project = 'wiblet-upgrade-' + randomBytes(5).toString('hex');
const ports = {};
for (const key of ['PORT', 'SITE_PORT', 'DEV_PORT', 'PRODUCTION_PORT']) ports[key] = String(await freePort());
const work = realpathSync(mkdtempSync(join(tmpdir(), 'wb-transition-')));
const env = { PATH: process.env.PATH, HOME: process.env.HOME, ...ports };
const docker = (...args) => execFileSync('docker', ['--host', endpoint, ...args], {
  env, cwd: work, encoding: 'utf8', stdio: 'pipe', timeout: args[0] === 'build' ? 900_000 : 120_000, maxBuffer: 16 * 1024 * 1024,
}).trim();

async function until(check) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if (check()) return; } catch { /* starting */ }
    await delay(1000);
  }
  throw Error('Timed out waiting for synthetic Bridge');
}

async function exercise({ build, old, current }) {
  build();
  old('up', '--no-build', '--pull', 'never', '-d');
  await until(() => old('exec', '-T', 'wiblet', 'wiblet', 'bridge').split('runs,').length === 4);
  old('stop', 'wiblet', 'keeper', 'live', 'live-dev', 'live-production', 'site', 'site-dev', 'site-production');
  const query = (stage, sql) => old('exec', '-T', 'bridge-db', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-U', 'postgres', '-d', 'wiblet_' + stage, '-c', sql);
  const stages = ['dev', 'test', 'production'];
  for (const stage of stages) query(stage, "INSERT INTO live.attempts VALUES ('fixture','abcdefghijklmnop',gen_random_uuid(),now(),decode(repeat('00',32),'hex'),'fixture','test',false)");
  const run = ['run', '--rm', '-T', '--pull', 'never', '--no-deps'];
  const files = script => old(...run, '--entrypoint', 'sh', 'prepare', '-ec', script);
  files(`for dir in /var/lib/wiblet-published /var/lib/wiblet-stages/dev /var/lib/wiblet-stages/production; do
    echo "$dir" > "$dir/synthetic-release"
  done`);
  const snapshot = () => {
    const hashes = files(String.raw`
      for s in dev test production; do
        sha256sum /var/lib/wiblet/bridge/$s/bridge.json /var/lib/wiblet-bridge/live/$s/bridge.json /var/lib/wiblet-bridge/live/$s/database.json
      done
      find /var/lib/wiblet-published /var/lib/wiblet-stages -type f -exec sha256sum {} \; | sort`);
    assert.equal(hashes.split('synthetic-release').length, 4);
    const rows = stages.map(stage => query(stage, 'SELECT name,stage,receipt,(SELECT max(number) FROM live.policy) FROM live.bridge CROSS JOIN live.attempts'));
    assert.ok(rows.every((row, index) => row.includes('|' + stages[index] + '|')));
    return { hashes, rows };
  };
  const before = snapshot();
  old('stop', 'bridge-db');
  current(...run, 'prepare');
  for (const stage of stages) {
    assert.throws(() => current(...run, 'prepare-' + stage), error =>
      error.status > 0 && /mismatched Bridge/.test(error.stdout + error.stderr), 'Expected shared layout refusal for ' + stage);
  }
  old('start', 'bridge-db');
  await until(() => old('exec', '-T', 'bridge-db', 'pg_isready', '-U', 'postgres').includes('accepting connections'));
  assert.deepEqual(snapshot(), before);
}

let fixture;
try {
  assertLocalBuilder(docker('buildx', 'inspect', 'default'), endpoint);
  const refs = { before: '8aad1619aa5182eb310aa409b444f69fb1d23bf5', after: '6207dbf9b5700603820809fc7a0f823fc0c72c8a' };
  for (const [version, ref] of Object.entries(refs)) {
    const dir = join(work, version), tar = dir + '.tar';
    mkdirSync(dir);
    execFileSync('git', ['archive', '-o', tar, ref], { env });
    execFileSync('tar', ['-xf', tar, '-C', dir], { env });
  }
  fixture = prepareProject({ docker, work, project, ports });
  console.log({ project, context, refs });
  await exercise(fixture);
} finally {
  try {
    fixture?.cleanup();
    rmSync(work, { recursive: true });
  } catch (error) {
    console.error('Cleanup incomplete. Keep the private export for inspection:', work, project);
    throw error;
  }
}
console.log('Shared layout refused. Original pairings, login files, synthetic delivery files, identities, policy numbers and receipts match.');
