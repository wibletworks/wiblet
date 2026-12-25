// Only mounted into this rehearsal's one-stage prepare service. No service runs this on ordinary startup.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { reachFile, selfFile, STAGES, tokenFile } from './apps/bridge/src/folder.ts';
import { keepPrivate, secret } from './internal/bridge/private.ts';
import { sha256 } from './internal/publishing/delivery.ts';
import { prepareBridge } from './apps/server/src/prepare.ts';

const [, , step, stage] = process.argv;
assert.ok(STAGES.includes(stage));
const root = '/var/lib/wiblet-bridge', live = root + '/live/' + stage;
const seed = JSON.parse(readFileSync(root + '/seed/' + stage + '/seed.json', 'utf8'));
assert.ok(seed.stage === stage && seed.installation && seed.paired && !seed.token);
if (step === 'new') {
  for (const folder of [live, root + '/database', root + '/keeper']) assert.equal(readdirSync(folder).length, 0, 'Destination already in use');
  const password = secret();
  keepPrivate(root + '/keeper/binding', seed.installation + '/' + stage);
  keepPrivate(root + '/keeper/password', password);
  keepPrivate(root + '/database/password', password);
  console.log(sha256(password));
} else {
  assert.equal(step, 'bind');
  const reach = reachFile.read(live), self = selfFile.read(live), peer = seed.paired;
  assert.ok(reach?.established && reach.stage === stage && reach.name === peer.name && reach.host === 'bridge-db');
  assert.ok(self?.stage === stage && self.epoch === peer.epoch && self.key.public === peer.bridge && self.admin === peer.admin);
  assert.ok(!tokenFile.read(live));
  const password = secret(), host = stage === 'test' ? 'bridge-db' : 'bridge-db-' + stage;
  // Only the route and login password change. Keep the original database name and all pairing material.
  reachFile.keep(live, { ...reach, host, password }, true);
  keepPrivate(root + '/keeper/identity', JSON.stringify([reach.name, self.key.public]));
  prepareBridge(root, stage);
  console.log(sha256(password));
}
