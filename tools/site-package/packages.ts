import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';

/** The folders that the program which compiles a site may read, seen from `lib` of the installed package: the project, itself, and what it is made with. npm keeps
 * that beside it, and pnpm somewhere else with links. */
export function packages(lib: string, project: string): string[] {
  const beside = /^.*?[\\/]node_modules[\\/]/.exec(lib)?.[0], from = createRequire(join(lib, 'cli.js'));
  const kept = ['esbuild-wasm', 'react', 'react-dom', 'saxes'].map(name => realpathSync(dirname(from.resolve(`${name}/package.json`))) + sep);
  const all = [...new Set([project, lib, ...(beside ? [beside] : []), ...kept])];
  // Node loses its way when one of these is inside another, as an installed package is inside the project.
  return all.filter(one => !all.some(other => other !== one && one.startsWith(other)));
}
