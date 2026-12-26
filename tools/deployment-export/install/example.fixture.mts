import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { fileURLToPath } from 'node:url';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { candidate } from '../../../internal/publishing/build.ts';
import { pack, plan } from '../archive.mts';
import { binding, graph } from '../envelope.mts';
import { bridge, evidence, observation, release } from '../stage.fixture.mts';
import { fixture } from '../fixture.mts';
import { closure, exportRecipe, propose, type Destination, type Host, type Source } from './recipe.mts';

export const installer = generateKeyPairSync('ed25519');
const script = fileURLToPath(new URL('../portable/context.py', import.meta.url));
const data = execFileSync('python3', ['-I', '-B', '-c',
  "import runpy,sys,base64; a,b=runpy.run_path(sys.argv[1])['rehearsal']();print(base64.b64encode(a).decode());print(base64.b64encode(b).decode())",
  script], { encoding: 'utf8' }).trim().split('\n');
export const context = Buffer.from(data[0]!, 'base64'), inventory = Buffer.from(data[1]!, 'base64');
// The rehearsal's own approval, for the old files that context.py reads from Git.
export const source: Source = {
  commit: '68b741af11b23b713bca8fc113fb3451c217cc0f', tree: '511d6a031166da2ea4c8d6faf665bf0abf76a6c3',
  context: '2165b210326b8c5faae1d3f98a3701f710d15c567ac921186fda32873aa1e115',
  inventory: 'd0e81da95fbbdd44c3be8c30fade38fbb7b42eebb027053e11336f6203138d3e',
};
const forms = JSON.parse(readFileSync(new URL('../../../plugins/forms/plugin.json', import.meta.url), 'utf8'));
export const shared = { publisher: forms.publisher, id: 'private-shared', version: '1.0.0' };
export function files(change: object) {
  return new Map([['plugin.json', Buffer.from(canonical({ ...forms, ...change }))],
    ['guides/use.md', Buffer.from('private-use-guide')], ['guides/build.md', Buffer.from('private-build-guide')],
    ['site/example.js', Buffer.from('throw Error("never execute")')] ] as const);
}
export function example(stage: keyof Host = 'test', replacement = false, upgrade = false) {
  const input = fixture(), local = evidence();
  const endpoint = replacement ? generateKeyPairSync('ed25519') : bridge;
  if (replacement) {
    input.target.epoch++;
    local.pairing.epoch++;
    local.pairing.bridgeSigning = sha256(endpoint.publicKey.export({ format: 'der', type: 'spki' }));
  }
  if (upgrade) {
    input.runtime.live = sha256('live-next');
    local.runtime.images.live.manifest = input.runtime.live;
  }
  const host = {} as Host;
  for (const name of ['dev', 'test', 'production'] as const) {
    const pin = (key: string) => sha256((replacement && stage === name ? 'new-' : '') + name + '-' + key);
    const pair = { ...local.pairing, stage: name, database: pin('database'), managementSigning: pin('management'),
      bridgeSigning: name === stage ? local.pairing.bridgeSigning : pin('bridge'), clientCertificate: pin('client'),
      serverCertificate: pin('server'), sealing: pin('sealing'), ownerDecision: pin('decision'), policy: pin('policy') };
    host[name] = { pair, volumes: { releases: pin('releases'), postgres: pin('postgres'), keeper: pin('keeper'),
      identity: pin('identity'), sealing: pin('keys'), control: pin('control'), visits: pin('visits') } };
  }
  const shelf = { files: [files({ needs: [shared] }), files(shared)], history: [] };
  const packages = closure(shelf);
  input.build = canonical({ ...JSON.parse(input.build), plugins: packages.pins });
  input.inventory.enabled = packages.pins;
  input.runtime.lock = packages.lock;
  local.pairing = host[stage].pair;
  input.target.stage = stage;
  input.target.candidate = candidate(input.build, input.delivery.manifest, null).digest;
  input.target.binding = binding(local.pairing);
  local.releasePlan = sha256(canonical(plan(input)));
  local.archive = pack(input, local.releasePlan, release.privateKey);
  local.effective = graph(local.pairing, local.runtime, input.runtime.platform);
  const status = observation(local, endpoint);
  const approved = sha256(canonical(propose(local, status.envelope, host, shelf, source)));
  const shipment = exportRecipe(local, status, host, shelf, source, approved, installer.privateKey);
  const blobs = ['source', 'settings', 'notices', 'inventory', 'compose', 'template', 'builder', 'config', 'worker',
    'recipe', 'schema', 'base', ...['site', 'live', 'keeper', 'db', 'relay', 'bootstrap']
      .flatMap(role => [role, role + '-config', role + '-layer', role + '-archive'])];
  const artifacts = new Map(blobs.map(word => [sha256(word), Buffer.from(word)]));
  if (upgrade) {
    artifacts.delete(sha256('live'));
    artifacts.set(input.runtime.live, Buffer.from('live-next'));
  }
  const destination: Destination = { source, host, stage, shelf, artifacts, target: input.target, approved, context, inventory,
    installer: installer.publicKey, local: { releasePlan: local.releasePlan, releaseKey: local.releaseKey,
      runtime: local.runtime, effective: local.effective }, observation: { response: status.response,
      exporter: status.exporter, bridge: status.bridge, challenge: status.challenge, review: status.review } };
  return { destination, shipment };
}
