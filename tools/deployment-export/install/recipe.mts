import { sign, verify, type KeyObject } from 'node:crypto';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { inspect, type Inputs } from '../archive.mts';
import { binding, observe, requirements, type Evidence, type Observation, type Pairing } from '../envelope.mts';

const hash = (value: unknown) => sha256(canonical(value));
const stages = ['dev', 'test', 'production'] as const;
type Stage = typeof stages[number];
const roles = ['releases', 'postgres', 'keeper', 'identity', 'sealing', 'control', 'visits'] as const;
type Slot = { pair: Pairing; volumes: Record<typeof roles[number], string> };
export type Host = Record<Stage, Slot>;
export type Shelf = { files: Parameters<typeof validatePlugins>[0]; history: NonNullable<Parameters<typeof validatePlugins>[1]> };
export interface Shipment { archive: Buffer; envelope: Buffer; recipe: Buffer }
// The independently approved source of this export. There is no default: a caller
// that has no approval of its own cannot fall back to the rehearsal's old files.
export interface Source { commit: string; tree: string; context: string; inventory: string }
export interface Destination {
  source: Source;
  host: Host;
  stage: Stage;
  target: Inputs['target'];
  shelf: Shelf;
  local: Pick<Evidence, 'releasePlan' | 'releaseKey' | 'runtime' | 'effective'>;
  observation: Omit<Observation, 'envelope'>;
  installer: KeyObject;
  approved: string;
  context: Buffer;
  inventory: Buffer;
  artifacts: ReadonlyMap<string, Buffer>;
}
function check(value: unknown): asserts value {
  if (!value) throw new Error('Install held');
}
function exact(value: object, keys: readonly string[]) {
  check(canonical(Object.keys(value).sort()) === canonical([...keys].sort()));
}

// The existing validator reads package bytes and both guides, enforces exact
// dependency identity, refuses cycles and returns a deterministic dependency order.
export function closure(shelf: Shelf) {
  try {
    const pins = validatePlugins(shelf.files, shelf.history);
    const order = pins.map(hash);
    return { pins, order, lock: hash({ format: 'private-package-closure-1', order }) };
  } catch {
    throw new Error('Install held');
  }
}

function isolation(host: Host, stage: Stage) {
  exact(host, stages);
  check(stages.includes(stage));
  const selected = host[stage].pair;
  const distinct = new Set<string>();
  for (const name of stages) {
    const { pair, volumes } = host[name];
    exact(host[name], ['pair', 'volumes']);
    exact(volumes, roles);
    binding(pair);
    check(pair.stage === name && pair.site === selected.site && pair.installation === selected.installation);
    for (const pin of [pair.database, pair.managementSigning, pair.bridgeSigning, pair.sealing,
      pair.clientCertificate, pair.serverCertificate, ...Object.values(volumes)]) {
      check(typeof pin === 'string' && /^[0-9a-f]{64}$/.test(pin) && !distinct.has(pin));
      distinct.add(pin);
    }
  }
  // Sibling upgrades must not invalidate an otherwise unchanged target.
  return hash({ binding: binding(selected), volumes: host[stage].volumes });
}

function sourcePins(source: Source) {
  exact(source, ['commit', 'tree', 'context', 'inventory']);
  for (const pin of [source.commit, source.tree]) check(typeof pin === 'string' && /^[0-9a-f]{40}$/.test(pin));
  for (const pin of [source.context, source.inventory]) check(typeof pin === 'string' && /^[0-9a-f]{64}$/.test(pin));
  return { ...source };
}
// The bytes must be the approved ones and must name the approved commit themselves.
function sourceBytes(source: Source, context: Buffer, inventory: Buffer) {
  check(Buffer.isBuffer(context) && Buffer.isBuffer(inventory) &&
    sha256(context) === source.context && sha256(inventory) === source.inventory);
  const record = JSON.parse(inventory.toString());
  check(record.commit === source.commit && record.tree === source.tree && record.archive === source.context);
}
export function propose(evidence: Evidence, envelope: Buffer, host: Host, shelf: Shelf, source: Source) {
  const { manifest } = inspect(evidence.archive, evidence.releasePlan, evidence.releaseKey);
  const target = manifest.target;
  const storage = isolation(host, target.stage);
  check(binding(host[target.stage].pair) === target.binding && manifest.runtime.platform === 'linux/arm64');
  const packages = closure(shelf);
  check(canonical(packages.order) === canonical(manifest.plugins) && packages.lock === manifest.runtime.lock);
  const review = hash(requirements(evidence));
  return {
    format: 'wiblet.private-install.preview.1', source: sourcePins(source), target, storage,
    envelope: sha256(envelope), review, archive: sha256(evidence.archive),
    packages: packages.lock, runtime: hash(evidence.runtime),
    steps: ['verify-release', 'check-isolation', 'verify-private-dependencies', 'hold'],
    activation: false,
  };
}
const message = (recipe: object) => Buffer.from('wiblet private install preview 1\n' + canonical(recipe));

export function exportRecipe(evidence: Evidence, observation: Observation, host: Host, shelf: Shelf,
  source: Source, approved: string, signer: KeyObject): Shipment {
  observe(evidence, observation);
  const recipe = propose(evidence, observation.envelope, host, shelf, source);
  check(hash(recipe) === approved && signer.type === 'private' && signer.asymmetricKeyType === 'ed25519');
  const signature = sign(null, message(recipe), signer).toString('base64url');
  return { archive: Buffer.from(evidence.archive), envelope: Buffer.from(observation.envelope),
    recipe: Buffer.from(canonical({ recipe, signature })) };
}

// Independently hash the destination's private content-addressed set.
// This establishes byte identity only. The shipping gate still needs the
// semantic OCI, provenance and effective Compose checks.
function runtimeBytes(runtime: Evidence['runtime'], pins: Inputs['runtime'], artifacts: Destination['artifacts']) {
  const expected = new Set([pins.configuration, pins.source, pins.notices, pins.sbom,
    runtime.composeBinary, runtime.template, runtime.builderImage, runtime.builderConfig,
    runtime.sandboxWorker, runtime.recipe, runtime.schema]);
  for (const image of Object.values(runtime.images)) {
    for (const pin of [image.manifest, image.config, ...image.layers, image.archive]) expected.add(pin);
  }
  check(artifacts.size === expected.size);
  for (const pin of expected) {
    const bytes = artifacts.get(pin);
    check(Buffer.isBuffer(bytes) && bytes.length > 0 && sha256(bytes) === pin);
  }
}

// Host trust, scope, local package history, private status and storage
// observations never come from the shipment. Never return files or commands.
export function verifyImport(shipment: Shipment, destination: Destination) {
  try {
    exact(shipment, ['archive', 'envelope', 'recipe']);
    const { source, host, stage, target, shelf, local, observation, installer, approved, context, inventory } = destination;
    const { archive, envelope, recipe } = shipment;
    check(Buffer.isBuffer(recipe) && recipe.length <= 8192 && Buffer.isBuffer(envelope) && envelope.length <= 8192);
    sourceBytes(source, context, inventory);
    check(installer.type === 'public' && installer.asymmetricKeyType === 'ed25519' &&
      [local.releaseKey, observation.exporter, observation.bridge].every(key => !installer.equals(key)));
    const record = JSON.parse(recipe.toString());
    exact(record, ['recipe', 'signature']);
    check(recipe.equals(Buffer.from(canonical(record))) && hash(record.recipe) === approved &&
      canonical(record.recipe.target) === canonical(target) && target.stage === stage);
    const signature = Buffer.from(record.signature, 'base64url');
    check(signature.toString('base64url') === record.signature && verify(null, message(record.recipe), installer, signature));
    const evidence = { ...local, pairing: host[stage].pair, archive };
    observe(evidence, { ...observation, envelope });
    const expected = propose(evidence, envelope, host, shelf, source);
    check(canonical(expected) === canonical(record.recipe));
    runtimeBytes(local.runtime, inspect(archive, local.releasePlan, local.releaseKey).manifest.runtime, destination.artifacts);
    return { state: 'verified-held', stage, review: approved, packages: 'off', activation: false, execute: false } as const;
  } catch {
    throw new Error('Install held');
  }
}
