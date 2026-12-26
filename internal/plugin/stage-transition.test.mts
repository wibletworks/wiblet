import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { installOff, installedOff, lookPlugin } from './store.mts';
import { stagePackages, type PackageDecision, type PackageStamp as Stamp } from './stage-transition.mts';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
type Turn = NonNullable<ReturnType<Parameters<typeof stagePackages>[1]>>;


async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(),'stage-transition-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = join(root,'store'), source = join(root,'source');
  await mkdir(store, { mode: 0o700 });
  await cp(new URL('../../plugins/forms/',import.meta.url), source, { recursive: true });
  await chmod(source,0o700);
  const scope = { installation: randomUUID(), site: 'garden', stage: 'test' as const, database: randomUUID(),
    epoch: 3, owner: 'owner', ownerSpki: 'fixture', publisher: 'wiblet-works', id: 'forms' };
  let stamp: Stamp = { scope, revision: 0, active: null };
  let held: Turn | undefined;
  let view: Stamp | undefined;
  const model = stagePackages(scope, () => held, () => view?.active ?
    { stamp: view, disk: { ...view.active.pin, state: 'off' } } : undefined);
  const manifest = join(source,'plugin.json');
  const forms = JSON.parse(await readFile(manifest,'utf8'));
  async function install(generation: number) {
    // The second local copy is an invented revision, never the versioned SDK package.
    if (generation > 2) await writeFile(manifest, JSON.stringify({ ...forms, version: '1.0.5' }));
    const pin = await lookPlugin(source);
    await installOff(store, source, pin.digest);
    const disk = (await installedOff(store)).find(copy => copy.digest === pin.digest)!;
    const job = hash('job'+generation), request = hash('request'+generation), proof = hash('proof'+generation);
    const sourcePin = hash('source'+generation);
    const { site, stage, database, epoch, owner, ownerSpki } = scope;
    const receipt = { job, request, generation, proof, sourcePin };
    const confirmed = {
      stage: { site, stage, database, epoch, owner, ownerSpki, generation, sourcePin, active: true },
      job: { job, request, generation: generation - 1, epoch, owner, state: 'spent' },
      receipt: { job, request, generation, proof, packages: 1 },
      installed: { ...pin, job, sourcePin, state: 'off' }
    };
    return { pin, receipt, disk, confirmed };
  }
  function plan(copy: Awaited<ReturnType<typeof install>>, action: PackageDecision['action'], generation = 0): Turn {
    const { pin, receipt, disk, confirmed } = copy;
    const base = { ...stamp, pin, receipt };
    const release = { generation, bundle: hash('bundle'+generation) };
    return structuredClone({ decision: action === 'switch' || action === 'rollback' ?
      { ...base, action, release } : { ...base, action }, disk, confirmed });
  }
  function run(turn: Turn, approval: Turn | undefined | null = turn) {
    held = approval ?? undefined;
    try { return stamp = model.change(turn.decision); } finally { held = undefined; }
  }
  function read(snapshot: Stamp | undefined) {
    view = snapshot;
    return model.selected();
  }
  return { store, scope, install, plan, run, selected: () => read(stamp), read };
}

test('install OFF, select one, switch, roll back with a fresh release and withdraw without automatic fallback', async t => {
  const f = await fixture(t), a = await f.install(2);
  assert.equal(f.run(f.plan(a,'install-off')).revision,1);
  assert.equal(f.run(f.plan(a,'install-off')).revision,1);
  assert.equal(f.selected(),undefined);
  const old = f.run(f.plan(a,'switch',7));
  const b = await f.install(3);
  assert.equal(a.pin.version,'1.0.4');
  assert.equal(b.pin.version,'1.0.5');
  assert.notEqual(a.pin.digest,b.pin.digest);
  f.run(f.plan(b,'install-off'));
  assert.deepEqual(f.selected(),a.pin);
  assert.equal(f.read(old),undefined);
  assert.throws(() => f.run(f.plan(b,'rollback',8)));
  f.run(f.plan(b,'switch',8));
  assert.deepEqual(f.selected(),b.pin);
  assert.throws(() => f.run(f.plan(a,'switch',9)));
  assert.throws(() => f.run(f.plan(a,'rollback',7)));
  assert.deepEqual(f.selected(),b.pin);
  f.run(f.plan(a,'rollback',9));
  assert.deepEqual(f.selected(),a.pin);
  const revoke = f.plan(a,'withdraw');
  delete revoke.disk;
  delete revoke.confirmed;
  f.run(revoke);
  assert.equal(f.selected(),undefined);
  assert.throws(() => f.run(f.plan(a,'install-off')));
  assert.throws(() => f.run(f.plan(a,'rollback',10)));
  f.run(f.plan(b,'rollback',10));
  assert.deepEqual(f.selected(),b.pin);
  assert.equal((await installedOff(f.store)).filter(copy => copy.state === 'off').length,2);
});

test('the independently held decision, confirmed receipt, scope and exact bytes must agree', async t => {
  const f = await fixture(t), a = await f.install(2), valid = f.plan(a,'install-off');
  assert.throws(() => stagePackages({ ...f.scope, stage: 'production' as 'test' }, () => valid, () => undefined));
  assert.throws(() => f.run(valid,null));
  assert.throws(() => f.run(valid,f.plan(a,'withdraw')));
  for (const mutate of [
    (v: Turn) => { delete v.confirmed; },
    (v: Turn) => { v.decision.scope.installation = randomUUID(); },
    (v: Turn) => { v.confirmed!.stage.database = randomUUID(); },
    (v: Turn) => { v.confirmed!.stage.owner = 'other'; },
    (v: Turn) => { v.confirmed!.stage.epoch++; },
    (v: Turn) => { v.confirmed!.job.state = 'pending'; },
    (v: Turn) => { v.confirmed!.receipt.proof = hash('changed'); },
    (v: Turn) => { v.confirmed!.installed.job = hash('other'); },
    (v: Turn) => { v.disk!.digest = hash('changed'); }
  ]) {
    const broken = structuredClone(valid);
    mutate(broken);
    assert.throws(() => f.run(broken));
  }
  assert.equal(f.run(valid).revision,1);
  assert.throws(() => f.run(valid));
  const select = f.plan(a,'switch',7);
  const drift = structuredClone(select);
  delete drift.disk;
  assert.throws(() => f.run(drift));
  const selected = f.run(select);
  assert.equal(f.read(undefined),undefined);
  selected.active!.release.bundle = hash('changed');
  assert.equal(f.read(selected),undefined);
});

test('retired copies stay unavailable and competing decisions cannot overwrite a newer choice', async t => {
  const f = await fixture(t), a = await f.install(2), b = await f.install(3);
  f.run(f.plan(a,'install-off'));
  f.run(f.plan(b,'install-off'));
  const stale = f.plan(a,'switch',9);
  f.run(f.plan(b,'switch',8));
  assert.throws(() => f.run(stale));
  f.run(f.plan(a,'withdraw'));
  assert.throws(() => f.run(f.plan(a,'switch',9)));
  assert.deepEqual(f.selected(),b.pin);
});
