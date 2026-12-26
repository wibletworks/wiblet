// Private management adapter for the held central offInspection transaction.
// The caller owns bearer authentication, stage/delegation locks and key consent.
// No browser session, caller arguments, key issuance or operation dispatch here.
import { isDeepStrictEqual } from 'node:util';
import { peerFile } from '../../apps/bridge/src/folder.ts';
import { asking } from '../../internal/bridge/link.ts';
import { reopenOff } from '../../internal/plugin/store.mts';
import { inspectionFingerprint, type Review } from './paired-off.mts';

import type { Value } from '../../internal/persistence/gateway.ts';

type Declaration = Review['pin'] & { operation: string; major: 1; fingerprint: string };
export type Selection = { site: string; agent: string; sponsor: string; stage: string; plugin: Declaration };
type Mount = { socket: string; folder: string; store: string; review: Review };
export type HeldBinding = (value: Value, selection: Selection) => Promise<string | undefined>;

function requireCurrent(ok: unknown): asserts ok {
  if (!ok) throw Error('Inspection unavailable');
}

// The signed stage reader verifies owner provenance, generation, the spent
// receipt and the exact retained bytes. Never accept a stage address from MCP.
async function verifyStage(mount: Mount, fingerprint: string, operation: string) {
  const { folder, socket, review } = mount;
  const peer = peerFile.read(folder);
  requireCurrent(peer?.format === 1 && peer.stage === 'test' && peer.name === review.database &&
    peer.epoch === review.epoch && peer.key.public === review.admin && peer.bridge === review.bridge);
  const ask = asking(socket, { stage: peer.stage, epoch: peer.epoch, key: peer.key, bridge: peer.bridge });
  const q = { action: 'status', operation };
  const reply = await ask('plugin.off.inspect.v1', { fingerprint, q }, 1800);
  requireCurrent(isDeepStrictEqual(reply, { fingerprint, q, off: true }));
  const status = await ask<Record<string, unknown>>('status', null, 1200);
  requireCurrent(status?.speaks === 1 && status.state === 'ready' && status.stage === 'test' &&
    status.name === review.database && status.epoch === review.epoch && status.policy === review.policy &&
    isDeepStrictEqual(peerFile.read(folder), peer) && inspectionFingerprint(review) === fingerprint);
}

// Create once per request inside offInspection after heldStageSponsor and
// reviewedDeclaration. The approved binding is provisioned independently.
// Never derive a positive binding from the live peer or a supplied argument.
export function bearerOffGuard(mount: Mount, heldBinding: HeldBinding) {
  const { socket, folder, store } = mount;
  const review = structuredClone(mount.review);
  const fingerprint = inspectionFingerprint(review);
  const [operation] = review.operations;
  requireCurrent(review.operations.length === 1 && operation);
  return async (value: Value, selection: Selection, offStore: string) => {
    const { site, agent, sponsor, stage, plugin } = structuredClone(selection);
    const expected = { ...review.pin, operation, major: 1, fingerprint: plugin.fingerprint };
    requireCurrent(store === offStore && site === review.site && stage === 'test' && sponsor === review.owner &&
      typeof agent === 'string' && agent.length > 0 && agent !== sponsor &&
      typeof plugin.fingerprint === 'string' && /^[0-9a-f]{64}$/.test(plugin.fingerprint) &&
      isDeepStrictEqual(plugin, expected));
    const current = async () => {
      const bound = await heldBinding(value, { site, agent, sponsor, stage, plugin: { ...plugin } });
      requireCurrent(bound === fingerprint && socket === mount.socket && folder === mount.folder &&
        store === mount.store && inspectionFingerprint(mount.review) === fingerprint &&
        isDeepStrictEqual(selection, { site, agent, sponsor, stage, plugin }));
    };
    await current();
    await verifyStage({ socket, folder, store, review }, fingerprint, operation);
    const pkg = await reopenOff(store, review.pin);
    const manifest = JSON.parse(pkg.files.get('plugin.json')!.toString('utf8'));
    const key = operation.slice(review.pin.id.length + 1);
    const op = Object.hasOwn(manifest.operations, key) && manifest.operations[key];
    requireCurrent(op?.do === 'list' && op.by === 'read');
    await current();
    return true as const;
  };
}
