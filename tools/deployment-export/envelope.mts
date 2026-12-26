import { sign, verify, type KeyObject } from 'node:crypto';
import { canonical, sha256 } from '../../internal/publishing/delivery.ts';
import { inspect, type Inputs } from './archive.mts';
import { classify } from './content.mts';

type Identity = Pick<Inputs['target'], 'site' | 'stage' | 'epoch'>;
export interface Pairing extends Identity {
  installation: string;
  database: string;
  ownerDecision: string;
  policy: string;
  managementSigning: string;
  bridgeSigning: string;
  clientCertificate: string;
  serverCertificate: string;
  sealing: string;
}
interface Image {
  manifest: string;
  config: string;
  layers: string[];
  archive: string;
}
type Role = 'site' | 'live' | 'keeper' | 'database' | 'relay' | 'bootstrap';
export interface RuntimeRecord {
  images: Record<Role, Image>;
  composeBinary: string;
  composeVersion: string;
  template: string;
  builderImage: string;
  builderConfig: string;
  sandboxWorker: string;
  recipe: string;
  schema: string;
}
export interface Evidence {
  archive: Buffer;
  releasePlan: string;
  releaseKey: KeyObject;
  pairing: Pairing;
  runtime: RuntimeRecord;
  effective: Buffer;
}
const hash = (value: unknown) => sha256(canonical(value));
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Offline deployment held');
}
function keys(record: object, fields: string) {
  check(record && typeof record === 'object' && !Array.isArray(record) &&
    canonical(Object.keys(record).sort()) === canonical(fields.split(' ').sort()));
}
function digest(value: unknown) {
  check(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value));
}
export function binding(pair: Pairing) {
  keys(pair, 'installation site stage database epoch ownerDecision policy managementSigning bridgeSigning clientCertificate serverCertificate sealing');
  check(['dev', 'test', 'production'].includes(pair.stage) && Number.isSafeInteger(pair.epoch) && pair.epoch > 0);
  for (const [key, value] of Object.entries(pair)) if (key !== 'stage' && key !== 'epoch') digest(value);
  check(new Set([pair.managementSigning, pair.bridgeSigning, pair.clientCertificate, pair.serverCertificate, pair.sealing]).size === 5);
  return hash({ protocol: 'private-status-only-2', tls: 'mutual-1.3', pair });
}

// Exact synthetic projection of an effective Compose model. Never feed this to
// Compose. The independent host observation must match, including empty lists.
export function graph(pair: Pairing, runtime: RuntimeRecord, platform: Inputs['runtime']['platform']) {
  // Rotation invalidates approval, never the namespace holding stage data.
  const { installation, site, stage, database } = pair;
  const project = 'stage-' + hash({ installation, site, stage, database });
  function service(role: Role, command: string, networks: string[], mounts: string[], memoryMiB: number) {
    return { image: 'sha256:' + runtime.images[role].manifest, platform, command, networks, mounts, memoryMiB,
      cpu: 1, ports: [], capabilities: [], readOnly: true, privileged: false, pull: 'never' };
  }
  return Buffer.from(canonical({
    project, networks: { records: 'internal', control: 'private' },
    services: {
      bootstrap: service('bootstrap', 'prepare-stage', [], ['keeper:rw', 'identity:rw', 'records:rw'], 128),
      database: service('database', 'postgres', ['records'], ['records:rw'], 512),
      keeper: service('keeper', 'keep', ['records'], ['keeper:ro', 'identity:rw'], 128),
      live: service('live', 'live', ['records'], ['identity:rw', 'link:rw', 'visits:rw'], 256),
      relay: service('relay', 'private-status', ['control'], ['link:ro', 'tls:ro'], 128),
      site: service('site', 'pages-closed', [], ['releases:ro', 'visits:ro'], 128),
    },
  }));
}

export function requirements(input: Evidence) {
  const release = inspect(input.archive, input.releasePlan, input.releaseKey);
  const { target, runtime: pins } = release.manifest;
  const { pairing, runtime, effective } = input;
  check(binding(pairing) === target.binding && pairing.site === target.site &&
    pairing.stage === target.stage && pairing.epoch === target.epoch);
  keys(runtime, 'images composeBinary composeVersion template builderImage builderConfig sandboxWorker recipe schema');
  check(typeof runtime.composeVersion === 'string' && /^2\.\d{1,4}\.\d{1,4}$/.test(runtime.composeVersion));
  for (const [key, value] of Object.entries(runtime)) if (key !== 'images' && key !== 'composeVersion') digest(value);
  keys(runtime.images, 'site live keeper database relay bootstrap');
  for (const image of Object.values(runtime.images)) {
    keys(image, 'manifest config layers archive');
    [image.manifest, image.config, image.archive].forEach(digest);
    check(Array.isArray(image.layers) && image.layers.length > 0 && image.layers.length <= 128);
    for (const layer of image.layers) digest(layer);
  }
  for (const role of ['site', 'live', 'keeper', 'database'] as const) check(runtime.images[role].manifest === pins[role]);
  check(Buffer.isBuffer(effective) && graph(pairing, runtime, pins.platform).equals(effective));
  return {
    format: 'wiblet.deployment.preview.2', releasePlan: input.releasePlan, archive: sha256(input.archive),
    content: hash(classify(release)), binding: target.binding, runtime: hash(runtime),
    effective: sha256(effective), protocol: 'private-status-only-2', activation: 'held',
  };
}
const message = (manifest: object) => Buffer.from('wiblet deployment preview 2\n' + canonical(manifest));

export function seal(input: Evidence, review: string, signer: KeyObject) {
  const manifest = requirements(input);
  check(hash(manifest) === review && signer.type === 'private' && signer.asymmetricKeyType === 'ed25519');
  const signature = sign(null, message(manifest), signer).toString('base64url');
  return Buffer.from(canonical({ manifest, signature }));
}

function verifyExact(bytes: Buffer, expected: object, key: KeyObject, signed: Buffer) {
  check(key.type === 'public' && key.asymmetricKeyType === 'ed25519' && Buffer.isBuffer(bytes) && bytes.length <= 8192);
  const { signature } = JSON.parse(bytes.toString('utf8'));
  check(typeof signature === 'string' && bytes.equals(Buffer.from(canonical({ manifest: expected, signature }))));
  const proof = Buffer.from(signature, 'base64url');
  check(proof.toString('base64url') === signature && verify(null, signed, key, proof));
}

export interface Observation {
  envelope: Buffer;
  review: string;
  exporter: KeyObject;
  bridge: KeyObject;
  challenge: string;
  response: Buffer;
}

// Offline simulation only. Fresh challenges and current trust records must come
// from the private observer. A matching answer still grants no operation.
export function observe(input: Evidence, observation: Observation) {
  try {
    const { envelope, review, exporter, bridge, challenge, response } = observation;
    const manifest = requirements(input);
    check(hash(manifest) === review);
    verifyExact(envelope, manifest, exporter, message(manifest));
    digest(challenge);
    check(bridge.type === 'public' && !bridge.equals(exporter) && !bridge.equals(input.releaseKey) &&
      sha256(bridge.export({ format: 'der', type: 'spki' })) === input.pairing.bridgeSigning);
    const status = { protocol: manifest.protocol, binding: manifest.binding, review, challenge, open: false, call: 'status' };
    verifyExact(response, status, bridge, Buffer.from('wiblet private status preview 2\n' + canonical(status)));
    return { format: 2, review, envelope: sha256(envelope), state: 'held', activation: false } as const;
  } catch {
    throw new Error('Offline deployment held');
  }
}
