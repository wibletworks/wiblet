// Disposable Docker installation. Only the paired Production fixture gets the synthetic act from bridge-visits.test.ts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { TABLE } from '../../bridge/test/trial.ts';
import { freePort } from '../src/checkout.ts';

test('a Development build cannot change the next Production recreation or its receipts', { timeout: 300_000 }, async t => {
  const cwd = fileURLToPath(new URL('../../../', import.meta.url)), name = `wb-stage-${randomUUID()}`;
  const dir = mkdtempSync(join(tmpdir(), 'wb-stage-')), fixture = join(dir, 'fixture.yaml');
  const env = {
    ...process.env, COMPOSE_FILE: `${join(cwd, 'compose.yaml')}:${fixture}`, COMPOSE_PROJECT_NAME: name,
    COMPOSE_PROFILES: 'stages', WIBLET_IMAGE_PREFIX: name, WIBLET_PRODUCTION_VERSION: 'original', WIBLET_DEV_VERSION: 'first',
    PRODUCTION_PORT: String(await freePort()), DEV_PORT: String(await freePort()),
  };
  const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 }).trim();
  const docker = (...args: string[]) => run('docker', ...args);
  const compose = (...args: string[]) => docker('compose', ...args);
  const stage = (id: string, action: string) => run('sh', 'tools/bridge-stage.sh', id, action);
  const production = ['site-production', 'live-production', 'keeper-production', 'bridge-db-production'];
  const inspect = (service: string) => JSON.parse(docker('inspect', `${name}-${service}-1`))[0];
  const describe = () => production.map(service => {
    const info = inspect(service);
    return { service, image: info.Image, tag: info.Config.Image, mounts: info.Mounts.map((m: any) => [m.Name, m.Source, m.Destination, m.RW]).sort() };
  });
  const processes = () => production.map(service => { const info = inspect(service); return [info.Id, info.State.StartedAt]; });
  const query = (sql: string) => compose('exec', '-T', 'bridge-db-production', 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'wiblet_production', '-Atc', sql);
  const admin = (code: string) => compose('run', '--rm', '--no-deps', '--entrypoint', 'node', 'prepare', '--input-type=module', '-e', code);
  const origin = `http://127.0.0.1:${env.PRODUCTION_PORT}`;
  const page = async () => assert.equal(await (await fetch(origin)).text(), '<h1>Production fixture</h1>');
  const submit = async (message: string) => {
    const response = await fetch(`${origin}/-/forms/enquiry/abababababababab`, {
      method: 'POST', redirect: 'manual', headers: { origin }, body: new URLSearchParams({ message, 'wiblet-key': message.repeat(5) }),
    });
    assert.equal(response.status, 303);
    const receipt = response.headers.get('location')!;
    assert.match(receipt, /^\/-\/received\/[a-f0-9-]+$/);
    assert.equal((await fetch(origin + receipt)).status, 200);
    return receipt;
  };
  async function ready() {
    for (let attempt = 0; attempt < 90; attempt++) {
      try {
        if (query('SELECT stage FROM live.bridge') === 'production') {
          await page();
          if (compose('exec', '-T', 'live-production', 'test', '-S', '/var/lib/wiblet-links/production/live.sock') === '') return;
        }
      } catch { /* PostgreSQL or Live is still starting. */ }
      await delay(500);
    }
    assert.fail('Production did not become ready');
  }
  function model(label: string) {
    writeFileSync(fixture, `services:
  live-production:
    volumes: ["./apps/bridge/test/trial.ts:/app/apps/bridge/test/trial.ts:ro"]
    command: [node, apps/bridge/test/trial.ts, production, /var/lib/wiblet-bridge/live/production, /var/lib/wiblet-links/production/live.sock, /var/lib/wiblet-visits/production/visits.sock]
  site-dev:
    build:
      labels: { wiblet.fixture: "${label}" }
`);
  }
  model('first');
  t.after(() => {
    try { compose('down', '--volumes'); } finally {
      rmSync(dir, { recursive: true, force: true });
      for (const suffix of ['app', 'production:original', 'production-db:original', 'dev:first', 'dev-db:first', 'dev:second', 'dev-db:second']) {
        try { docker('image', 'rm', `${name}-${suffix}`); } catch { /* May not have built. */ }
      }
    }
  });
  compose('build', 'prepare');
  compose('run', '--rm', '--no-deps', 'prepare');
  admin(`
    import { sha256, digestOf, writeDelivery } from './internal/publishing/delivery.ts';
    const page = Buffer.from('<h1>Production fixture</h1>'), file = sha256(page);
    const manifest = { format: 1, content: file, design: file, pages: [{ path: '/', label: 'Home', file, sends: true }], media: [], missing: file };
    const digest = digestOf(manifest);
    await writeDelivery('/var/lib/wiblet-stages/production/production').activate({ digest, manifest, files: new Map([[file, page]]) },
      { expected: -1, bundle: digest, approved: null, operationId: 'fixture', actor: 'kit', by: 'Kit', at: '2026-12-25T09:00:00Z' }, async () => {});
  `);
  for (const id of ['production', 'dev']) { stage(id, 'build'); stage(id, 'up'); }
  await ready();
  assert.equal(compose('exec', '-T', 'bridge-db-production', 'stat', '-c', '%a', '/var/lib/postgresql/data/password', '/var/lib/postgresql/data/pgdata'), '600\n700');
  query(`${TABLE}; GRANT ALL ON live.trial TO wiblet_production_live`);
  admin(`
    import { pair } from './apps/server/src/bridge.ts';
    import { asking } from './internal/bridge/link.ts';
    const socket = '/var/lib/wiblet-links/production/live.sock', peer = await pair(socket, '/var/lib/wiblet/bridge/production');
    await asking(socket, peer)('policy.publish', { number: 1, fresh: 300, open: { enquiry: { to: 'trial' } } });
  `);
  const first = await submit('before'), original = describe(), started = processes(), dev = inspect('site-dev').Image;
  const rows = () => query('SELECT message,receipt FROM live.trial ORDER BY message');
  const one = rows(); assert.equal(one, 'before|' + first.split('/').pop());
  const pairing = () => compose('exec', '-T', 'live-production', 'sha256sum', '/var/lib/wiblet-bridge/live/production/bridge.json');
  const pointer = () => compose('exec', '-T', 'site-production', 'sha256sum', '/var/lib/wiblet-stages/production/production/pointer.json');
  const bound = pairing(), release = pointer();
  model('second'); env.WIBLET_DEV_VERSION = 'second';
  for (const action of ['build', 'stop', 'up']) {
    stage('dev', action);
    assert.deepEqual(processes(), started); assert.deepEqual(describe(), original); assert.equal(pointer(), release);
    await page(); assert.equal(rows(), one); assert.equal(await submit('before'), first);
  }
  assert.notEqual(inspect('site-dev').Image, dev);
  assert.equal(inspect('site-dev').Config.Image, `${name}-dev:second`);
  const secondDev = inspect('site-dev').Id;
  compose('run', '--rm', '--no-deps', 'prepare-production');
  compose('up', '-d', '--no-deps', '--no-build', '--force-recreate', '--pull', 'never', ...production);
  await ready();
  assert.ok(processes().every(([id], i) => id !== started[i]![0]));
  assert.equal(inspect('site-dev').Id, secondDev);
  assert.deepEqual(describe(), original); assert.equal(pairing(), bound); assert.equal(pointer(), release);
  assert.equal(rows(), one); assert.equal(await submit('before'), first);
  const second = await submit('after');
  assert.notEqual(second, first); assert.equal(await submit('after'), second);
  assert.equal(rows(), 'after|' + second.split('/').pop() + '\n' + one);
  t.diagnostic(JSON.stringify({ original, dev, rebuilt: inspect('site-dev').Image, release, first, second }));
});
