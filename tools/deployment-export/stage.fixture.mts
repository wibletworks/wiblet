import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { canonical, sha256 } from '../../internal/publishing/delivery.ts';
import { pack, plan } from './archive.mts';
import { binding, graph, requirements, seal, type Evidence, type Observation, type RuntimeRecord } from './envelope.mts';
import { fixture } from './fixture.mts';

export const release = generateKeyPairSync('ed25519'), exporter = generateKeyPairSync('ed25519'), bridge = generateKeyPairSync('ed25519');
export function evidence(managementSigning = sha256('admin-key')): Evidence {
  const input = fixture();
  const pairing = {
    site: input.target.site, stage: input.target.stage, epoch: input.target.epoch,
    installation: sha256('installation'), database: sha256('private-db'), ownerDecision: sha256('owner'),
    policy: sha256('private-test'), managementSigning, sealing: sha256('sealing'),
    bridgeSigning: sha256(bridge.publicKey.export({ format: 'der', type: 'spki' })),
    clientCertificate: sha256('client'), serverCertificate: sha256('server'),
  };
  input.target.binding = binding(pairing);
  const image = (name: string) => ({ manifest: sha256(name), config: sha256(name + '-config'),
    layers: [sha256('base'), sha256(name + '-layer')], archive: sha256(name + '-archive') });
  const runtime: RuntimeRecord = {
    images: { site: image('site'), live: image('live'), database: image('db'), keeper: image('keeper'),
      relay: image('relay'), bootstrap: image('bootstrap') },
    composeBinary: sha256('compose'), composeVersion: '2.39.1', template: sha256('template'),
    builderImage: sha256('builder'), builderConfig: sha256('config'), sandboxWorker: sha256('worker'),
    recipe: sha256('recipe'), schema: sha256('schema'),
  };
  const releasePlan = sha256(canonical(plan(input)));
  return { pairing, runtime, releasePlan, archive: pack(input, releasePlan, release.privateKey),
    releaseKey: release.publicKey, effective: graph(pairing, runtime, input.runtime.platform) };
}
export function signed(manifest: object, domain: string, key = bridge.privateKey) {
  const signature = sign(null, Buffer.from(domain + '\n' + canonical(manifest)), key).toString('base64url');
  return Buffer.from(canonical({ manifest, signature }));
}
export function observation(input: Evidence, endpoint = bridge): Observation {
  const manifest = requirements(input), review = sha256(canonical(manifest)), challenge = randomBytes(32).toString('hex');
  const response = signed({ binding: manifest.binding, protocol: manifest.protocol, review, challenge,
    open: false, call: 'status' }, 'wiblet private status preview 2', endpoint.privateKey);
  return { envelope: seal(input, review, exporter.privateKey), exporter: exporter.publicKey,
    bridge: endpoint.publicKey, challenge, response, review };
}
