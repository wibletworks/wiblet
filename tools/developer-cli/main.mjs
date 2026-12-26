import { inventory, roots, topics, help } from './inventory.mjs';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { starter, validStarterArgs } from './starter.mjs';
import { preflight, describePreflight } from './preflight.mjs';
import metadata from './package.json' with { type: 'json' };

const { name, version } = metadata;
const words = [...roots, '--json'].join(' ');
// Fixed strings only. No completion request ever needs to call back into a project.
const completions = {
  bash: `complete -W '${words}' wiblet-dev wiblet-dev-launch`,
  zsh: `_wiblet_dev_static() { compadd -- ${words} }\ncompdef _wiblet_dev_static wiblet-dev wiblet-dev-launch`,
  fish: `complete -c wiblet-dev -f -a '${words}'\ncomplete -c wiblet-dev-launch -f -a '${words}'`,
  powershell: `Register-ArgumentCompleter -Native -CommandName wiblet-dev,wiblet-dev-launch -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  '${words}'.Split(' ') | Where-Object { $_.StartsWith([string]$wordToComplete) }
}`,
};
// Inspect only fixed, bounded regular files in a stationary local checkout.
function bytes(path) {
  const info = lstatSync(path);
  if (!info.isFile() || info.nlink !== 1 || info.size > 1024 * 1024) throw Error();
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino) throw Error();
    const buffer = Buffer.alloc(info.size + 1);
    if (readSync(fd, buffer) !== info.size) throw Error();
    return buffer.subarray(0, info.size);
  } finally {
    closeSync(fd);
  }
}

function data(file) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes(file)));
}

// Use our own matching implementation. Never import code selected by the checkout.
function matchesPin() {
  try {
    const pin = data('package.json').devDependencies[name];
    const { packages } = data('package-lock.json');
    const installed = packages['node_modules/' + name];
    const root = join('node_modules', name);
    return typeof pin === 'string' && (pin === version || /^file:.+\.tgz$/.test(pin)) &&
      packages[''].devDependencies[name] === pin && installed.version === version &&
      (pin === version || installed.resolved === pin) &&
      /^sha512-[A-Za-z0-9+/]{86}==$/.test(installed.integrity) &&
      lstatSync('node_modules').isDirectory() && lstatSync(root).isDirectory() &&
      ['package.json', 'cli.mjs', 'main.mjs', 'launch.mjs', 'starter.mjs', 'install.py', 'preflight.mjs', 'inventory.mjs', 'session.mjs'].every(file =>
        bytes(join(root, file)).equals(bytes(join(import.meta.dirname, file))));
  } catch {
    return false;
  }
}

function doctor(inspect) {
  if (process.versions.node.split('.')[0] !== '24') {
    return failure('node_version', 'Use Node 24 and run doctor again.');
  }
  let config;
  try {
    config = data('wiblet.json');
  } catch (error) {
    return error.code === 'ENOENT'
      ? failure('missing_config', 'Run doctor in the folder containing wiblet.json.')
      : failure('invalid_config', 'Use a regular, unlinked UTF-8 JSON file up to 1 MiB.');
  }
  if (config?.format !== 1 || typeof config.template !== 'string' || !config.template.trim()) {
    return failure('invalid_header', 'Expected format 1 and a nonempty template string in wiblet.json.');
  }
  const header = { nodeMajor: 24, configFormat: 1, templateDeclared: true };
  if (!inspect) return header;

  try {
    const project = optionalManifest('package.json') ?? {};
    const dependency = project.devDependencies?.wiblet ?? project.dependencies?.wiblet;
    return {
      ...header,
      idDeclared: typeof config.id === 'string' && Boolean(config.id.trim()),
      siteDependency: typeof dependency === 'string' && Boolean(dependency.trim()),
      nameScript: project.scripts?.name === 'wiblet name',
      previewScript: project.scripts?.dev === 'wiblet preview',
      checkScript: project.scripts?.check === 'wiblet check',
      siteAdapter: siteAdapter(),
    };
  } catch {
    return failure('invalid_site_package', 'Check local package manifests and remove links from the site package path.');
  }
}

function optionalManifest(file) {
  try {
    const manifest = data(file);
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw Error();
    return manifest;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

// The official site package owns compilation. Inspect only its fixed entrypoint.
function siteAdapter() {
  const root = join('node_modules', 'wiblet');
  for (const folder of ['node_modules', root]) {
    const info = lstatSync(folder, { throwIfNoEntry: false });
    if (!info) return 'absent';
    if (!info.isDirectory()) throw Error();
  }
  const pkg = optionalManifest(join(root, 'package.json'));
  if (pkg?.name !== 'wiblet' || pkg.bin?.wiblet !== 'lib/start.js') return 'unrecognized';
  const lib = lstatSync(join(root, 'lib'), { throwIfNoEntry: false });
  if (!lib) return 'unrecognized';
  if (!lib.isDirectory()) throw Error();
  const entry = lstatSync(join(root, 'lib', 'start.js'), { throwIfNoEntry: false });
  if (!entry) return 'unrecognized';
  if (!entry.isFile() || entry.nlink !== 1) throw Error();
  return 'present';
}

function describe(result) {
  const id = result.idDeclared ? 'ID declared.' : 'No ID declared. Site preview or check may assign an ID.';
  const yes = value => value ? 'yes' : 'no';
  return [id, 'Site dependency declared: ' + yes(result.siteDependency),
    'Starter scripts match: name ' + yes(result.nameScript) + ', dev ' + yes(result.previewScript) + ', check ' + yes(result.checkScript),
    'Local site entrypoint: ' + result.siteAdapter + ' (code not run or verified).'].join('\n');
}

function failure(code, message) {
  return { code, message };
}

// The installation invokes this same entrypoint with its pinned, trusted host.
// No command can load a host from project files, argv or environment variables.
export async function run(launcher, host) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  if (json) args.splice(args.indexOf('--json'), 1);
  const command = args[0] ?? 'help';
  let result, error;
  const project = command === 'starter';
  const workflow = ['config', 'build', 'bridge', 'export'].includes(command);
  const valid = command === 'help' ? args.length <= 1 || (args.length === 2 && topics.includes(args[1]))
    : command === 'remote' ? json && inventory.hosted.some(syntax => {
      const words = syntax.split(' ');
      return args.length === words.length - 1 && args.every((v, i) => v === words[i]);
    })
    : command === 'auth' || command === 'source' ? args.length === 2 && args[1] === 'status'
    : command === 'export' ? json && args.length === 2 && args[1] === 'fixture'
    : workflow ? args.length === 2 && ['config validate', 'build verify', 'bridge doctor', 'bridge plan'].includes(args.join(' '))
    : project ? validStarterArgs(args.slice(1)) : command === 'completion'
    ? args.length === 2 && Object.hasOwn(completions, args[1])
    : args.length <= 1 && roots.includes(command);
  if (!valid) {
    error = failure('usage', 'Run wiblet-dev --help for supported commands.');
  } else if (launcher && !matchesPin()) {
    error = failure('pin_mismatch', 'Restore the pinned npm install and use a matching launcher release.');
  } else if (command === 'remote') {
    if (!host || launcher || process.versions.node.split('.')[0] !== '24') {
      error = failure('host_required', 'Use the trusted installation host on Node 24. Run help remote for the supported commands.');
    } else {
      const { sessionCommand } = await import('./session.mjs');
      const response = await sessionCommand([...args.slice(1), '--json'], host);
      if (response.ok) result = response.result;
      else error = response.error;
    }
  } else if (command === 'commands') {
    result = inventory;
  } else if (command === 'auth') {
    result = { client: 'offline', signInSupported: false, identity: 'unchecked', grants: 'unchecked' };
  } else if (command === 'source') {
    const project = doctor(true);
    const config = project.code ? project : preflight('config', 'validate', bytes);
    if (config.code) error = config;
    else result = { project, config, repository: 'unchecked', remoteAccess: 'unchecked', sourceFreshness: 'unchecked' };
  } else if (workflow) {
    const report = preflight(command, args[1], bytes);
    if (report.code) error = report;
    else result = report;
  } else if (project) {
    if (process.versions.node.split('.')[0] !== '24') error = failure('node_version', 'Use Node 24.');
    else {
      const outcome = starter(args.slice(1), bytes);
      if (outcome.code) error = outcome;
      else result = outcome;
    }
  } else if (command === 'completion') {
    result = { shell: args[1], script: completions[args[1]] };
  } else if (command === 'doctor' || command === 'inspect') {
    const check = doctor(command === 'inspect');
    if (check.code) error = check;
    else result = check;
  } else {
    result = command === '--version' ? { version } : { help: help(args[1]) };
  }

  if (error) {
    const failed = error.code.startsWith('config_') || ['starter_drift', 'install_failed', 'fixture_invalid'].includes(error.code);
    process.exitCode = error.code === 'install_unknown' ? 6 : failed ? 1
      : error.code === 'denied' ? 3 : error.code === 'unavailable' ? 4 : error.code === 'cancelled' ? 5 : 2;
  }
  if (json) console.log(JSON.stringify(error ? { format: 1, ok: false, error } : { format: 1, ok: true, result }));
  else if (error) console.error(error.message);
  else if (workflow) console.log(describePreflight(result));
  else if (project) {
    const action = args[1] === 'verify' ? 'Verified' : result.created ? 'Created' : 'Would create';
    console.log(action + ' ' + result.files.length + ' files from blank starter ' + result.revision + '.');
    if (args[1] === 'copy') console.log(result.files.join('\n') + '\nNo dependencies installed. Verify the copy before setup.');
  }
  else if (command === 'commands') console.log(help());
  else if (command === 'auth') console.log('Offline client. Identity and grants unchecked. Sign in through the installation UI.');
  else if (command === 'source') console.log([describe(result.project), describePreflight(result.config),
    'Repository, remote access and source freshness unchecked.'].join('\n'));
  else if (command === 'inspect') console.log(describe(result));
  else console.log(result.script ?? result.help ?? result.version ?? 'Node 24 and wiblet.json header OK. Site code was not checked.');
}
