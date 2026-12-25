// No input project, image prefix, volume name, connection string or site. Use only these generated fixtures.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { realpathSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { STAGES, type Stage } from '../../apps/bridge/src/folder.ts';
import { freePort } from '../../apps/server/src/checkout.ts';

import { extractRevision, saveLogs } from './startup.mjs';
import { assertFreshProject, assertLocalBuilder, dockerEndpoint, validateConfiguration, helperBind, release } from './guards.mjs';

const revision = '82d39190ee118b95d6ea95c0e4f126c6cfa3e7e1';
export const base = '8aad1619aa5182eb310aa409b444f69fb1d23bf5';
export const root = fileURLToPath(new URL('../../', import.meta.url));
export const suffix = (stage: Stage) => stage === 'test' ? '' : '-' + stage;
export const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
export async function until(label: string, check: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 60; i++) {
    try { if (await check()) return; } catch { /* Startup only. */ }
    await delay(500);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

export async function lab() {
  assert.ok(!process.env.DOCKER_HOST, 'Use a local Docker context without a host override');
  const context = execFileSync('docker', ['context', 'show'], { encoding: 'utf8' }).trim();
  const endpoint = dockerEndpoint(process.env, () => execFileSync('docker',
    ['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8' }).trim());
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wb-move-'))), id = 'wb-move-' + randomUUID().replaceAll('-', '');
  const source = join(folder, 'old'), destination = join(folder, 'new');
  const ports = { dev: await freePort(), test: await freePort(), production: await freePort() };
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(await freePort()), DEV_PORT: String(ports.dev),
    SITE_PORT: String(ports.test), PRODUCTION_PORT: String(ports.production), WIBLET_IMAGE_PREFIX: id + '-new' };
  const raw = (args: string[], input?: Buffer) => execFileSync('docker', ['--host', endpoint, ...args], {
    env, cwd: folder, input, timeout: 120_000, maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const docker = (...args: string[]) => raw(args).toString().trim();
  const overlay = join(folder, 'trial.yaml');
  writeFileSync(overlay, 'services:\n' + STAGES.map(s => `  live${suffix(s)}:
    volumes: ["./apps/bridge/test/trial.ts:/app/apps/bridge/test/trial.ts:ro"]
    command: [node, apps/bridge/test/trial.ts, ${s}, /var/lib/wiblet-bridge/live/${s}, /var/lib/wiblet-links/${s}/live.sock, /var/lib/wiblet-visits/${s}/visits.sock]
`).join(''));
  const imageId = (tag: string) => docker('image', 'inspect', '--format', '{{.Id}}', tag);
  function project(kind: 'old' | 'new') {
    const name = id + '-' + kind, dir = kind === 'old' ? source : destination;
    const common = ['compose', '-p', name, '--env-file', '/dev/null', '--profile', 'stages'];
    const render = (...files: string[]) => JSON.parse(docker(...common, ...files.flatMap(f => ['-f', f]), 'config', '--format', 'json'));
    const model = render(join(dir, 'compose.yaml'), overlay);
    const images = [name + '-app', name + '-database'];
    if (kind === 'new') for (const s of STAGES) images.push(name + '-' + s + ':v1', name + '-' + s + '-db:v1');
    const validate = (config: any) => validateConfiguration(config, { project: name, dir, images, ports: { ...ports, admin: env.PORT } });
    validate(model);
    const frozen = join(folder, kind + '.json'), json = JSON.stringify(model);
    writeFileSync(frozen, json, { flag: 'wx', mode: 0o400 });
    const effective = render(frozen);
    validate(effective);
    assert.deepEqual(effective, model, 'Rendered model changed on reload');
    const flags = [...common, '-f', frozen];
    const built = new Map<string, string>();
    assertFreshProject(name, images, docker);
    let reserved = false;
    const build = () => {
      assert.ok(!reserved);
      assertFreshProject(name, images, docker);
      reserved = true;
      for (const target of ['wiblet', 'database']) {
        const tags = images.filter(tag => (tag.endsWith('-database') || tag.endsWith('-db:v1')) === (target === 'database'));
        docker('build', '--builder', 'default', '--target', target, ...tags.flatMap(tag => ['-t', tag]), dir);
        for (const tag of tags) built.set(tag, imageId(tag));
      }
    };
    const verifyImages = () => {
      assert.equal(built.size, images.length);
      for (const [tag, expected] of built) assert.equal(imageId(tag), expected, 'Changed rehearsal image ' + tag);
    };
    const pipe = (args: string[], input?: Buffer) => {
      assert.ok(reserved && readFileSync(frozen, 'utf8') === json, 'Unreserved or modified rehearsal model');
      if (args[0] === 'up') verifyImages();
      return raw([...flags, ...args], input);
    };
    const compose = (...args: string[]) => pipe(args).toString().trim();
    const stop = (discard = false) => {
      if (!reserved) return;
      release(model, docker, discard);
      if (discard) assertFreshProject(name, [], docker);
    };
    const cleanup = () => {
      stop(true);
      for (const [tag, expected] of built) {
        assert.equal(imageId(tag), expected, 'Refusing to remove a changed tag');
        docker('image', 'rm', tag);
      }
    };
    const sql = (service: string, db: string, statement: string) => compose('exec', '-T', service, 'psql', '-XqAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-d', db, '-c', statement);
    const running = () => compose('ps', '--services', '--status', 'running').split('\n').filter(Boolean).sort();
    const inventory = () => {
      const ids = compose('ps', '-aq').split('\n').filter(Boolean);
      assert.ok(ids.length);
      const mounts = new Map<string, string>();
      const services = JSON.parse(docker('inspect', ...ids)).map((container: any) => {
        const labels = container.Config.Labels, service = labels['com.docker.compose.service'], spec = model.services[service];
        assert.equal(labels['com.docker.compose.project'], name);
        assert.equal(container.Config.Image, spec.image);
        assert.equal(container.Image, built.get(spec.image));
        const volumes = container.Mounts.map((m: any) => {
          const declared = spec.volumes.find((v: any) => v.target === m.Destination);
          assert.ok(declared && declared.type === m.Type && !declared.read_only === m.RW);
          if (m.Type === 'volume') {
            assert.equal(m.Name, model.volumes[declared.source].name);
            assert.equal(m.Name, `${name}_${declared.source}`);
            mounts.set(declared.source, m.Name);
          } else assert.equal(m.Source, declared.source);
          return [m.Name, m.Source, m.Destination, m.RW];
        });
        return { service, image: container.Image, tag: spec.image, volumes };
      });
      console.log(JSON.stringify({ context, project: name, model: hash(JSON.stringify(model)), commit: kind === 'old' ? base : revision, services }));
      return (key: string) => { const volume = mounts.get(key); assert.ok(volume, `Missing mount ${key}`); return volume; };
    };
    const diagnose = (dir: string) => {
      if (!reserved) return;
      saveLogs(dir, model, built, docker, (container: string) => {
        const result = spawnSync('docker', ['--host', endpoint, 'logs', '--timestamps', '--tail', '200', container],
          { env, cwd: folder, timeout: 10_000, maxBuffer: 2 * 1024 * 1024, stdio: 'pipe' });
        assert.equal(result.status, 0);
        return Buffer.concat([result.stdout, result.stderr]);
      });
    };
    return { name, model, compose, pipe, sql, running, inventory, build, stop, cleanup, diagnose };
  }
  for (const [dir, commit] of [[source, base], [destination, revision]] as const) {
    extractRevision(root, commit, dir);
  }
  const oldFile = join(source, 'compose.yaml');
  writeFileSync(oldFile, readFileSync(oldFile, 'utf8').replaceAll('wiblet-local-', id + '-old-'));
  const old = project('old'), target = project('new');
  const fixture = helperBind(destination, 'fixture.mjs'), restoreBind = helperBind(destination, 'restore.mjs');
  assertLocalBuilder(docker('buildx', 'inspect', 'default'), endpoint);
  const signed = (p: typeof old, action: 'seed' | 'close' | 'status' | 'restored', extra: string[] = []) => {
    const lines = p.compose('run', '--rm', '-T', '--no-deps', '-v', fixture, ...extra, '--entrypoint', 'node', 'prepare', 'fixture.mjs', action);
    return lines.split('\n').map(line => JSON.parse(line));
  };
  const origin = (stage: Stage) => `http://127.0.0.1:${ports[stage]}`;
  const page = async (stage: Stage) => (await (await fetch(origin(stage))).text()) === `<h1>Old ${stage}</h1>`;
  async function submit(stage: Stage, message = 'original') {
    const response = await fetch(`${origin(stage)}/-/forms/enquiry/abababababababab`, { method: 'POST', redirect: 'manual',
      headers: { origin: origin(stage) }, body: new URLSearchParams({ message: stage + message, 'wiblet-key': message.repeat(4) }) });
    if (response.status === 503) return null;
    assert.equal(response.status, 303);
    const path = response.headers.get('location')!;
    assert.match(path, /^\/-\/received\/[a-f0-9-]+$/);
    assert.equal((await fetch(origin(stage) + path)).status, 200);
    return path.split('/').pop()!;
  }
  const cleanup = () => {
    try {
      target.cleanup();
      old.cleanup();
      rmSync(folder, { recursive: true });
    } catch {
      console.error('Cleanup incomplete. Keep this private scratch directory for inspection:', folder);
      throw new Error('Fixture cleanup failed');
    }
  };
  const diagnostics = () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-move-logs-'));
    console.error('Private rehearsal diagnostics:', dir);
    for (const p of [old, target]) {
      try { p.diagnose(dir); } catch { console.error('Incomplete service logs for', p.name); }
    }
  };
  return { diagnostics, folder, old, target: () => target, restoreBind, signed, submit, page, raw, docker, cleanup };
}
export type Lab = Awaited<ReturnType<typeof lab>>;
export type Project = Lab['old'];
