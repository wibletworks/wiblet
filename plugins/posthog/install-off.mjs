// Isolated synthetic acquisition with the ordinary source validator and SDK build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { forms111, testFormsPin } from '../../internal/bridge/forms-pin.ts';
import { validatePlugins } from '../../internal/plugin/validate.mts';

export async function installOffExample(root, site) {
  const source = new URL('./package/', import.meta.url);
  const files = new Map(readdirSync(source).map(path => [path, readFileSync(new URL(path, source))]));
  const [expected] = validatePlugins([files]);
  const formFiles = new Map(['plugin.json', 'guides/build.md', 'guides/use.md', 'site/enquiry.ts.example',
    'site/question.ts.example'].map(path => [path, readFileSync(new URL('../forms-1.1.1/' + path, import.meta.url))]));
  const [consumer] = validatePlugins([formFiles]);
  assert.equal(consumer.digest, forms111);
  assert.equal(testFormsPin(consumer), true);
  const kit = join(root, 'kit');
  execFileSync(process.execPath, ['tools/plugin-sdk/build.mjs', kit],
    { cwd: new URL('../../', import.meta.url), stdio: 'inherit' });
  const load = path => import(new URL('../../' + path, import.meta.url));
  const { generate, planProject, reviewStage } = await import(pathToFileURL(join(kit, 'index.mjs')).href);
  const { inspectProjectPlugins, approvedOffBatch, projectApprovalMessage } = await load('internal/plugin/project-lock.mts');
  const { stageStore, registerOff, reopenOff } = await load('internal/plugin/store.mts');
  const { receivePluginOff } = await load('apps/bridge/src/stage-plugin.ts');
  const { withInstalledOffer } = await load('tools/analytics-fixture/installed.mts');
  const { report } = generate(files, []);
  const { pin } = report;
  assert.deepEqual(pin, expected);
  assert.equal(report.sdk, '0.5.0');
  assert.equal(pin.digest, '5f1f9eb7a41f94d09a6d142a09c9bb583ca29c742b7335e82d20761fff039681');
  assert.deepEqual(report.mcp, { candidates: [], excluded: [], tools: [] });
  const { lock } = planProject([files], []);
  const scope = { site, stage: 'test', database: '00000000-0000-4000-8000-000000000001', epoch: 1, generation: 0 };
  const sourcePin = 'f'.repeat(64);
  const input = { manifest: JSON.stringify(lock), scope, inventory: [], configuredGit: [],
    captures: [{ id: pin.id, origin: 'source', source: lock.plugins[0].source, sourcePin, files }] };
  const plan = inspectProjectPlugins(input);
  assert.equal(plan.status, 'ready');
  assert.equal(plan.activation, false);
  assert.equal(plan.grants, false);
  assert.deepEqual(plan.packages[0].requested.services.provides, [{ service: 'analytics.events', major: 1 }]);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const owner = { id: 'synthetic-owner', publicKey };
  const message = { actor: owner.id, plan: plan.digest, expires: 100 };
  const approval = { ...message, signature: sign(null, projectApprovalMessage(message), privateKey).toString('hex') };
  assert.throws(() => approvedOffBatch(input, approval, owner, 100));
  assert.throws(() => approvedOffBatch({ ...input, scope: { ...scope, epoch: 2 } }, approval, owner, 1));
  const { batch } = approvedOffBatch(input, approval, owner, 1);
  assert.equal(batch.length, 1);
  const management = join(root, 'management'), folder = join(root, 'test');
  for (const dir of [management, folder]) mkdirSync(dir, { mode: 0o700 });
  const off = await registerOff(management, batch[0].files, pin);
  const copy = await reopenOff(management, pin);
  const request = { stage: 'test', action: 'install-off', owner: owner.id, pin,
    files: [...copy.files].map(([k, v]) => [k, v.toString('base64')]) };
  await assert.rejects(receivePluginOff(folder, 'dev', request));
  await assert.rejects(receivePluginOff(folder, 'test', { ...request, action: 'activate' }));
  assert.deepEqual(await receivePluginOff(folder, 'test', request), off);
  const stage = await stageStore(folder);
  assert.deepEqual(await reopenOff(stage, pin), copy);
  const activation = { ...scope, pin, sourcePin, policy: plan.digest, action: 'activate' };
  await assert.rejects(reviewStage(files, activation, async () =>
    ({ ...activation, current: true, state: 'off', history: [pin] })));
  return { pin, consumer, revision: plan.digest, management, stage, withInstalledOffer };
}
