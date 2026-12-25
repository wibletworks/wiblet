// Runs inside a disposable prepare container with no network. The shared and split images both contain these modules.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { peerFile, STAGES } from './apps/bridge/src/folder.ts';
import { asking } from './internal/bridge/link.ts';
import { sha256, digestOf, writeDelivery } from './internal/publishing/delivery.ts';

const [, , action] = process.argv;
for (const stage of STAGES) {
  const socket = `/var/lib/wiblet-links/${stage}/live.sock`;
  const admin = action === 'restored' ? '/original' : '/var/lib/wiblet';
  const peer = peerFile.read(`${admin}/bridge/${stage}`);
  assert.ok(peer?.bridge && peer.name && peer.stage === stage);
  const ask = asking(socket, peer);
  const status = await ask('status');
  assert.ok(status.state === 'ready' && status.stage === stage && status.epoch === peer.epoch && status.name === peer.name);
  if (action === 'seed') {
    const root = stage === 'test' ? '/var/lib/wiblet-published/test' : `/var/lib/wiblet-stages/${stage}/${stage}`;
    const page = Buffer.from(`<h1>Old ${stage}</h1>`), file = sha256(page);
    const manifest = { format: 1, content: file, design: file, pages: [{ path: '/', label: 'Home', file, sends: true }], media: [], missing: file };
    const digest = digestOf(manifest), delivery = writeDelivery(root);
    await delivery.activate({ digest, manifest, files: new Map([[file, page]]) },
      { expected: (await delivery.live())?.generation ?? -1, bundle: digest, approved: null, operationId: 'fixture', actor: 'kit', by: 'Kit', at: '2026-12-25T09:00:00Z' }, async () => {});
    // The old revision has no secrets feature. Exercise preservation of an opaque private file only.
    writeFileSync(`/var/lib/wiblet-bridge/live/${stage}/opaque.fixture`, randomBytes(32), { flag: 'wx', mode: 0o600 });
  }
  if (action === 'seed' || action === 'close') {
    await ask('policy.publish', { number: status.policy + 1, fresh: 300, open: action === 'seed' ? { enquiry: { to: 'trial' } } : {} });
  }
  const after = await ask('status');
  console.log(JSON.stringify({ stage, name: peer.name, epoch: peer.epoch, policy: after.policy, peer: sha256(JSON.stringify(peer)) }));
}
