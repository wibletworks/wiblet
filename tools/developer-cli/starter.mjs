import { createHash } from 'node:crypto';
import { closeSync, constants, lstatSync, openSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

// SHA-256 of each original starter/blank blob. No checkout filters or dependency resolution.
const revision = 'df99fd4ed44de18ad71fa854ccf0893dc57d0bc0';
const pins = new Map([
  ['.gitignore', 'b0cf63f8f325fe483a144832d3589254864d3c94ae2e276975e7ef23781a3482'],
  ['AGENTS.md', '46a5b548e65659a88e9989722f0addd5aa583b38abc708dbbec6aa7740253322'],
  ['CLAUDE.md', '336cc4fbf19beaada7ccf9986414fa91851a8d7a07dfb3ccbe800a69eed0ab49'],
  ['LICENSE', '709bcbf3fe258cdbb4a8db20c1c2939c71a52df2a319aac37baddfdfd78ac5d5'],
  ['README.md', 'b707e96f024179a8b237638d25b1e1667a69273d9c951af7b8f3fbb776e263cc'],
  ['docs/1-start.md', '4d8b0a32ca05d7039238dd5748ae81c1dbc257b5c7b08614e3c6b6bfc2942055'],
  ['docs/2-pages.md', '2383b1b7d93dc0a15a3f043e5bc2091c12bae40e5d778b756c344911bc57f05e'],
  ['docs/3-fields.md', '1242b056c26e4242f6cdd461739bbd87382b6d6195e592052f0f71710da44550'],
  ['docs/4-collections.md', 'a426b0ef51e39bb7dae629680ce846d1db7cfd37ac65f424e550176735d8bc2e'],
  ['docs/5-errors.md', '5ab99f2e80200dae511b4b99d5778f89bf708f2ae794b48ad174b38eccd65b3f'],
  ['docs/6-into-wiblet.md', '031f9e9c427e8ba91f65822223328e782f0fc6e19a7c1e840d2ff2b5d4b0e550'],
  ['docs/README.md', 'eb0942cde3fbecdc7ff9f1519356b81c9017bc932c27d9004b533e7db6f21ae8'],
  ['package.json', 'efe4fd62614c60078ab1d1e7ad286515eb4dab1552cd0b798236ff9df07b442a'],
  ['template/layout.tsx', 'f788366d4b833d111f321be8b03c10ee88b23f9745b7081169da5873a6236743'],
  ['template/pages/home.tsx', 'e5f5e2d205c0e7acb8e9fd3295d2a0a4f7b2da7b723c787c693361555580d8db'],
  ['template/pages/not-found.tsx', '8f9bc3494f054a0a8b4d9efe3fc35487bc0a4119dabcceefdba4b8f89ccb55f6'],
  ['template/site.css', 'a2963910e8558bc307c371a4830246b617873100376c7059d52e5ccd3e21f9af'],
  ['template/site.tsx', '6efb9d600180f0638c993cfe70ca3281ebb3000e6a47338caababfa3369916a3'],
  ['tsconfig.json', '3f3a9ce54ddc9e68fd9d6729e8157c8144f97c5ae6465fd52517ccd66e1c8f00'],
  ['wiblet.json', '8809a82133d7b8f18526b7e75e90db674cab55b6cdd25f5f603079f9ac3da17e'],
]);

const directories = ['', 'docs', 'template', 'template/pages'];
const files = [...pins.keys()];
const inventory = [...directories.slice(1), ...files];

// One portable direct child of the trusted working directory. Never resolve a supplied path.
function child(name) {
  return /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name) && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(name);
}

export function validStarterArgs([command, target, flag, source, option, ...extra]) {
  if (!target || !child(target)) return false;
  if (command === 'verify') return flag === undefined;
  return command === 'copy' && flag === '--from' && !!source && child(source) && !extra.length &&
    (option === undefined || option === '--dry-run');
}

function snapshot(root, read) {
  for (const directory of directories) {
    const path = join(root, directory);
    if (!lstatSync(path).isDirectory()) throw Error();
    const entries = readdirSync(path).map(name => directory ? directory + '/' + name : name);
    const expected = inventory.filter(name => name.split('/').slice(0, -1).join('/') === directory);
    if (entries.length !== expected.length || !expected.every(name => entries.includes(name))) throw Error();
  }
  const contents = new Map();
  for (const [name, digest] of pins) {
    const bytes = read(join(root, name));
    if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error();
    contents.set(name, bytes);
  }
  return contents;
}

const exists = { code: 'target_exists', message: 'Choose a new folder. Existing targets are never replaced.' };
const invalid = { code: 'invalid_target', message: 'Use an accessible direct child directory without links.' };

export function starter([command, target, , source, option], read) {
  const init = command === 'copy';
  const root = init ? source : target;
  try {
    if (init && lstatSync(target, { throwIfNoEntry: false })) return exists;
    if (!lstatSync(root).isDirectory()) return invalid;
  } catch {
    return invalid;
  }

  let contents;
  try {
    contents = snapshot(root, read);
  } catch {
    return { code: 'starter_drift', message: 'Expected the exact blank starter at ' + revision +
      '. Check for missing, extra, unreadable, linked or changed files. Keep your edits separate.' };
  }
  if (!init) return { revision, files };
  if (option === '--dry-run') return { revision, files, created: false };

  return install(target, contents, read);
}

// Node 24 has no exclusive directory rename API. Never fall back to renameSync or a recursive copy.
function install(target, contents, read) {
  const unsupported = { code: 'install_unavailable', message: 'Use macOS with system Python 3 and a local filesystem supporting exclusive directory rename.' };
  const unknown = { code: 'install_unknown', message: 'Check the destination and private staging area before retrying. No destination cleanup was attempted.' };
  if (process.platform !== 'darwin') return unsupported;
  let parent;
  try {
    const helper = read(join(import.meta.dirname, 'install.py')).toString('utf8');
    const files = Object.fromEntries([...contents].map(([name, data]) => [name, data.toString('base64')]));
    parent = openSync('.', constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    const child = spawnSync('/usr/bin/python3', ['-I', '-S', '-B', '-c', helper], {
      stdio: ['pipe', 'pipe', 'pipe', parent], env: {},
      input: JSON.stringify({ cwd: process.cwd(), target, files }),
    });
    if (child.error?.code === 'ENOENT' || child.status === 2) return unsupported;
    if (child.error || child.signal || child.stderr?.length) return unknown;
    if (child.status === 4) return exists;
    if (child.status === 1) return { code: 'install_failed', message: 'Staging or installation failed. Check permissions and free space.' };
    if (child.status !== 0 || child.stdout?.toString() !== 'installed\n') return unknown;
    return { revision, files: [...pins.keys()], created: true };
  } catch {
    return unsupported;
  } finally {
    if (parent !== undefined) closeSync(parent);
  }
}
