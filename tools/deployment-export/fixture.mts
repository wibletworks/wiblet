import { candidate } from '../../internal/publishing/build.ts';
import { canonical, digestOf, sha256, type Manifest } from '../../internal/publishing/delivery.ts';
import type { Inputs } from './archive.mts';

export const home = '<h1>Gallery</h1><img src="/media/art.png" alt="Study">';
export const missing = '<h1>Missing</h1>';
export const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
export function fixture(): Inputs {
  const manifest: Manifest = {
    format: 1, content: sha256('gallery'), design: sha256('template'), missing: sha256(missing),
    pages: [{ path: '/', label: 'Gallery', file: sha256(home) }],
    media: [{ path: '/media/art.png', type: 'image/png', file: sha256(image) }],
  };
  const files = new Map([Buffer.from(home), Buffer.from(missing), image, Buffer.from('private-canary')]
    .map(bytes => [sha256(bytes), bytes] as const));
  const pin = { publisher: 'example', id: 'privateplugin', version: '1.0.0', digest: sha256('package') };
  const build = canonical({ format: 1, contract: 1, compiler: '1.0.0', draw: manifest.design,
    plugins: [pin], operations: [], forms: [], live: null });
  return {
    target: { site: sha256('gallery-site'), stage: 'test', epoch: 1, release: sha256('release-one'),
      candidate: candidate(build, manifest, null).digest, binding: sha256('test-private') },
    delivery: { manifest, files, digest: digestOf(manifest) }, build,
    inventory: { contracts: [1], enabled: [pin], operations: [], forms: [], bundles: [] },
    runtime: { platform: 'linux/arm64', site: sha256('site'), live: sha256('live'), keeper: sha256('keeper'),
      database: sha256('db'), lock: sha256('closure'), configuration: sha256('settings'),
      notices: sha256('notices'), source: sha256('source'), sbom: sha256('inventory') },
  };
}

// Synthetic review record. Changing the example requires an explicit new pin.
export const reviewed = '45a6da31a522f10d435ea5ea86cfc2412c48b5937945cf05cf25e926cef48f10';
