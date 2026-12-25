import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const KINDS: { [ending: string]: string } = { woff: 'font/woff', svg: 'image/svg+xml' };
// A template can import its own fonts and pictures. The server makes addresses of them when a site is imported, and this does it for tests that run the template as it is.
export function addressed(file: string): string | undefined {
  const kind = KINDS[file.split('.').at(-1)!];
  return kind && `export default "data:${kind};base64,${readFileSync(file).toString('base64')}"`;
}
registerHooks({ load(url, context, next) {
  const source = url.startsWith('file:') ? addressed(fileURLToPath(url)) : undefined;
  return source ? { format: 'module', shortCircuit: true, source } : next(url, context);
} });

/** The page templates of the two example projects. */
export const quarry = await import('../../../projects/quarry-steps/template/site.ts');
export const gallery = await import('../../../projects/gallery/template/site.ts');
