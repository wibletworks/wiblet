import { sign, verify, type KeyObject } from 'node:crypto';
import { checkCandidate, type Inventory } from '../../internal/publishing/build.ts';
import { canonical, digestOf, sha256, type Bundle, type Manifest } from '../../internal/publishing/delivery.ts';

// Offline rehearsal only. The caller supplies an independently reviewed export
// digest, a retained public Bundle and a private, destination-specific inventory.
interface Target {
  site: string;
  stage: 'dev' | 'test' | 'production';
  epoch: number;
  release: string;
  candidate: string;
  binding: string;
}
interface Runtime {
  platform: 'linux/amd64' | 'linux/arm64';
  site: string;
  live: string;
  keeper: string;
  database: string;
  lock: string;
  configuration: string;
  source: string;
  notices: string;
  sbom: string;
}
export interface Inputs {
  target: Target;
  runtime: Runtime;
  delivery: Bundle;
  build: string;
  inventory: Inventory;
}

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Deployment archive refused');
}
function exact(value: object, fields: string) {
  const keys = fields.split(' ');
  requireValid(value && !Array.isArray(value) && Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key)));
}
function digest(value: unknown) {
  requireValid(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value));
}

function publicFiles(pages: Manifest) {
  exact(pages, 'format content design pages media missing');
  requireValid(pages.format === 1 && Array.isArray(pages.pages) && Array.isArray(pages.media));
  [pages.content, pages.design, pages.missing].forEach(digest);
  const routes = new Set<string>();
  const files = new Set([pages.missing]);
  function route(path: string, file: string) {
    digest(file);
    requireValid(typeof path === 'string' && /^\/(?:[a-z0-9_][a-z0-9_-]*(?:\/[a-z0-9_][a-z0-9_-]*)*(?:\.[a-z0-9]+)?)?$/.test(path)
      && !routes.has(path));
    routes.add(path);
    files.add(file);
  }
  for (const page of pages.pages) {
    exact(page, page.sends === true ? 'path label file sends' : 'path label file');
    requireValid(typeof page.label === 'string' && page.label.length <= 256);
    route(page.path, page.file);
  }
  requireValid(routes.has('/'));
  for (const media of pages.media) {
    exact(media, 'path type file');
    requireValid(typeof media.path === 'string' && media.path.startsWith('/media/') &&
      typeof media.type === 'string' && /^image\/(png|jpeg|webp|avif)$/.test(media.type));
    route(media.path, media.file);
  }
  return [...files].sort();
}

interface Deployment {
  format: string;
  target: Target;
  runtime: Runtime;
  delivery: Manifest;
  contract: number;
  plugins: string[];
}

function validate(manifest: Deployment) {
  exact(manifest, 'format target runtime delivery contract plugins');
  const { target, runtime } = manifest;
  exact(target, 'site stage epoch release candidate binding');
  requireValid(manifest.format === 'wiblet.deployment.preview.1' && manifest.contract === 1 &&
    ['dev', 'test', 'production'].includes(target.stage) && Number.isSafeInteger(target.epoch) && target.epoch > 0);
  [target.site, target.release, target.candidate, target.binding].forEach(digest);
  exact(runtime, 'platform site live keeper database lock configuration source notices sbom');
  requireValid(['linux/amd64', 'linux/arm64'].includes(runtime.platform));
  for (const [name, pin] of Object.entries(runtime)) if (name !== 'platform') digest(pin);
  requireValid(Array.isArray(manifest.plugins) && manifest.plugins.length <= 32 &&
    new Set(manifest.plugins).size === manifest.plugins.length);
  manifest.plugins.forEach(digest);
  const files = publicFiles(manifest.delivery);
  // This profile excludes private live code, so only a plugin could handle a form.
  requireValid(manifest.plugins.length > 0 || !manifest.delivery.pages.some(page => page.sends));
  return files;
}

// Only fingerprint the exact plugin pins. Keep private package names, operations,
// configuration, authorisations and the dependency graph off the public side.
export function plan(input: Inputs): Deployment {
  const { build, inventory, delivery } = input;
  const target: Target = JSON.parse(canonical(input.target));
  const runtime: Runtime = JSON.parse(canonical(input.runtime));
  const pages: Manifest = JSON.parse(canonical(delivery.manifest));
  requireValid(!delivery.large && digestOf(pages) === delivery.digest);
  const copy = checkCandidate(build, pages, null, target.candidate, inventory);
  const manifest = {
    format: 'wiblet.deployment.preview.1', target, runtime, delivery: pages,
    contract: copy.snapshot.build.contract,
    plugins: copy.snapshot.build.plugins.map(pin => sha256(canonical(pin))),
  };
  validate(manifest);
  return manifest;
}

const limit = 8 * 1024 * 1024;
const signedBytes = (manifest: object) => Buffer.from('wiblet deployment preview 1\n' + canonical(manifest));

export function pack(input: Inputs, approvedPlan: string, signer: KeyObject): Buffer {
  const manifest = plan(input);
  requireValid(sha256(canonical(manifest)) === approvedPlan && signer.type === 'private' && signer.asymmetricKeyType === 'ed25519');
  let remaining = limit;
  const files = publicFiles(manifest.delivery).map(hash => {
    const bytes = input.delivery.files.get(hash);
    requireValid(Buffer.isBuffer(bytes) && bytes.length > 0 && (remaining -= bytes.length) >= 0);
    const copy = Buffer.from(bytes);
    requireValid(sha256(copy) === hash);
    return copy.toString('base64');
  });
  const signature = sign(null, signedBytes(manifest), signer).toString('base64url');
  const archive = Buffer.from(canonical({ manifest, files, signature }));
  requireValid(archive.length <= limit);
  return archive;
}

// Verification is purely offline. No extraction, binding, execution or switch.
export function inspect(archive: Buffer, approvedPlan: string, trusted: KeyObject) {
  try {
    requireValid(Buffer.isBuffer(archive) && archive.length <= limit &&
      trusted.type === 'public' && trusted.asymmetricKeyType === 'ed25519');
    const envelope = JSON.parse(archive.toString('utf8'));
    exact(envelope, 'manifest files signature');
    const { manifest, files, signature } = envelope;
    requireValid(archive.equals(Buffer.from(canonical(envelope))) && sha256(canonical(manifest)) === approvedPlan);
    const proof = Buffer.from(signature, 'base64url');
    requireValid(proof.toString('base64url') === signature && verify(null, signedBytes(manifest), trusted, proof));
    const hashes = validate(manifest);
    requireValid(Array.isArray(files) && files.length === hashes.length);
    return {
      manifest: manifest as Deployment,
      files: new Map(hashes.map((hash, i) => {
        const bytes = Buffer.from(files[i], 'base64');
        requireValid(bytes.length && bytes.toString('base64') === files[i] && sha256(bytes) === hash);
        return [hash, bytes] as const;
      })),
    };
  } catch {
    throw new Error('Deployment archive refused');
  }
}
