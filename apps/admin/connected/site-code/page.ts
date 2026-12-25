import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { build as Build } from 'esbuild';

export { SITE_CODE } from './names.ts';
/**
 * The frame that the site’s code runs behind, as the server gives it out, with the policy that is its wall. `sandbox` is in the policy as well as on the
 * frame, so the page has an origin of its own also for someone who opens its address. Only its one script runs, and what that makes itself: a worker, and
 * in there the site’s code. Nothing can be loaded or sent.
 */
export async function siteCodePage(build: typeof Build): Promise<{ html: string; policy: string }> {
  const bundled = async (file: string, define: Record<string, string> = {}) => (await build({ entryPoints: [fileURLToPath(new URL(file, import.meta.url))], bundle: true, write: false, format: 'iife', target: 'es2022', define, logLevel: 'warning', minify: true, charset: 'ascii' })).outputFiles[0]!.text;
  const script = (await bundled('./frame.ts', { WORKER: JSON.stringify(await bundled('./inside.ts')) })).replace(/<(?=\/|!|script)/gi, '\\x3c').trim();
  return {
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Site code</title></head><body><script>${script}</script></body></html>`,
    policy: `sandbox allow-scripts; default-src 'none'; script-src 'sha256-${createHash('sha256').update(script).digest('base64')}' blob:; worker-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
  };
}
