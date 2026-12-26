import { verbs } from './session.mjs';

// Only local syntax is offered for completion. Other owners are guidance, never dispatch targets.
export const inventory = {
  local: [
    'help [topic]', '--help', '--version', 'commands', 'doctor', 'inspect',
    'source status', 'auth status', 'config validate', 'build verify', 'export fixture --json',
    'bridge doctor', 'bridge plan', 'starter copy <new-folder> --from <blank-folder> [--dry-run]',
    'starter verify <folder>', 'completion <bash|zsh|fish|powershell>',
  ],
  hosted: verbs.map(v => 'remote ' + v + ' --json'),
  siteScripts: ['name', 'dev', 'check'],
  operator: ['new', 'connect', 'trust', 'forget', 'keys', 'pull'],
  held: {
    auth: 'Interactive sign-in, profiles and credential storage',
    source: 'Private repository connection and synchronization from this client',
    bridge: 'Personal Dev pairing, runtime and live logs',
    export: 'Frontend and Bridge export plan, request, status and download',
    core: 'Installation operation discovery and execution',
    plugin: 'Plugin tests, packing, submission and release',
  },
};

export const roots = [...new Set(inventory.local.map(line => line.split(' ')[0]))];
const details = {
  remote: 'Requires a trusted installation host. No tokens, URLs or configuration from the project.',
  source: 'Check local configuration and site wiring only. Git state and remote access remain unknown. For a private repository use the installation Workbench. Review trust and the pull plan there.',
  auth: 'Report client capabilities only. Sign in through the installation UI. Never pass a token, key or password on the command line.',
  bridge: 'Verify a local synthetic fixture or list prerequisites. No connection or pairing.',
  starter: 'Copy or verify an unedited blank starter only. Copy requires macOS and the system Python helper.',
  export: 'Emit verified local fixture HTML and manifest as base64 JSON. Treat the output as private. No deployment.',
  build: 'Verify local dist fixture bytes only. Source freshness remains unchecked.',
  config: 'Validate the edited project in the current folder without compiling.',
  doctor: 'Run from the site root to check Node and the wiblet.json header offline.',
  inspect: 'Check the header and site package wiring without running project code.',
};
export const topics = [...new Set([...Object.keys(details), ...Object.keys(inventory.held)])];

export function help(topic) {
  const lines = ['Usage: wiblet-dev <command> [--json]'];
  for (const syntax of inventory.local) {
    if (!topic || syntax.split(' ')[0] === topic) lines.push('  ' + syntax);
  }
  if (!topic) lines.push('Help topics: ' + topics.join(', '));
  if (topic && details[topic]) lines.push(details[topic]);
  if (!topic || topic === 'remote') lines.push('Installation host only:', ...inventory.hosted.map(s => '  ' + s));
  if (!topic || topic === 'source') {
    lines.push('Trusted site scripts: ' + inventory.siteScripts.map(s => 'npm run ' + s).join(', '),
      'Separate installation operator: ' + inventory.operator.map(s => 'wiblet ' + s).join(', '));
  }
  for (const [key, value] of Object.entries(inventory.held)) {
    if (!topic || topic === key) lines.push('Unavailable here (' + key + '): ' + value + '.');
  }
  return lines.join('\n');
}
