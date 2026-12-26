// The trusted host for session.mjs: this account's profile, browser, credential store and network.
import { sessionCommand, verbs } from '../developer-cli/session.mjs';
import { presenter } from './browser.mjs';
import { exchanger } from './exchange.mjs';
import { home } from './folder.mjs';
import { reserver } from './listener.mjs';
import * as profiles from './profile.mjs';
import { systemStore, vault } from './vault.mjs';

const help = `Sign in to a Wiblet installation from a terminal.

  wiblet-connect profile add <name> <file>   Save where to sign in
  wiblet-connect profile list
  wiblet-connect --profile <name> doctor     Check the address without signing in
  wiblet-connect --profile <name> auth login [--no-browser]
  wiblet-connect --profile <name> auth status | auth logout | whoami
  wiblet-connect --profile <name> mcp list | source inspect

Add --json for one JSON line on standard output.
--no-browser prints the address, for a computer you reach over SSH.`;
const exits = { usage: 2, denied: 3, unavailable: 4, cancelled: 5 };

function parse(argv) {
  const words = [], options = { json: argv.includes('--json'), browser: true };
  let valid = argv.filter(word => word === '--json').length <= 1;
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (word === '--json') continue;
    if (word === '--no-browser' && options.browser) options.browser = false;
    else if (word === '--profile' && !options.profile && argv[i + 1] && !argv[i + 1].startsWith('-')) options.profile = argv[++i];
    else if (word.startsWith('-') && word !== '--help') valid = false;
    else words.push(word);
  }
  return { words, options, valid };
}

function readable(command, r) {
  if (command === 'profile add') return 'Saved ' + r.profile + ': ' + r.site + ' (' + r.stage + ') at ' + r.origin + '.';
  if (command === 'profile list') return r.profiles.join('\n') || 'No profiles yet.';
  if (command === 'doctor') return 'The address answers and its sign-in details match. You aren’t signed in by this check.';
  if (command === 'auth logout') return 'Signed out on this computer. To end the agent’s access itself, use Agents in the Workbench.';
  if (command === 'mcp list') return r.tools.join('\n');
  if (command === 'source inspect') return Object.entries(r).map(([k, v]) => k + ': ' + v).join('\n');
  if (!r.active) return 'Not signed in.';
  const t = r.configuredTarget;
  return 'Signed in. Profile ' + r.profile + ' is set to ' + t.site + ' (' + t.stage + '), until ' + new Date(r.expiresAt).toLocaleTimeString() + '.';
}

/** `parts` replaces what this file would otherwise set up. The installed command passes nothing. */
export async function connect(argv, { sdk, out, say, signal, ...parts }) {
  const { words, options, valid } = parse(argv);
  const command = words[0] === 'profile' ? words.slice(0, 2).join(' ') : words.join(' ');
  const finish = (code, message, result) => {
    if (options.json) out(JSON.stringify(code ? { format: 1, ok: false, error: { code, message } } : { format: 1, ok: true, result }));
    else if (code) say(message);
    else out(readable(command, result));
    return code ? exits[code] : 0;
  };
  try {
    if (!valid) return finish('usage', 'Run wiblet-connect --help for the commands.');
    const plain = !options.profile && options.browser;
    if (plain && !options.json && ['', 'help', '--help'].includes(command)) { out(help); return 0; }
    const folder = parts.folder ?? home();
    if (plain && command === 'profile add' && words.length === 4)
      return finish(null, '', profiles.add(folder, words[2], words[3]));
    if (plain && command === 'profile list' && words.length === 2)
      return finish(null, '', { profiles: profiles.list(folder) });
    if (!options.profile || !verbs.includes(command) || (!options.browser && command !== 'auth login'))
      return finish('usage', 'Run wiblet-connect --help for the commands.');
    const { ca, callback: registered, ...slot } = profiles.open(folder, options.profile);
    const keep = command === 'doctor' ? null : vault(parts.store ?? systemStore(), folder);
    // The SDK can wrap session.mjs's own refusal, which would then read as a broken installation. Note it here.
    const send = exchanger(slot.origin, { ca, signal });
    let refused = false;
    const exchange = async request => {
      const answer = await send(request);
      if (request.headers.has('authorization') && [401, 403].includes(answer.status)) refused = true;
      return answer;
    };
    const response = await sessionCommand([...words, '--json'], {
      ...slot, registered, profile: options.profile, sdk, vault: keep, exchange,
      reserve: reserver({ origin: slot.origin, signal,
        present: parts.present ?? presenter({ open: options.browser, registered, say }) }),
    });
    if (!response.ok && response.error.code === 'unavailable' && signal?.aborted)
      return finish('cancelled', 'Interrupted. Use auth status to see whether you’re signed in.');
    if (!response.ok && response.error.code === 'unavailable' && refused)
      return finish('denied', 'Access refused. Sign out, then check this agent under Agents in the Workbench.');
    return response.ok ? finish(null, '', response.result) : finish(response.error.code, response.error.message);
  } catch (error) {
    // Errors can hold paths or a store's own words. Only messages written here are shown.
    if (error.code === 'profile') return finish('usage', error.message);
    return finish('unavailable', 'Check the profile file, the private folder and the credential store.');
  }
}
