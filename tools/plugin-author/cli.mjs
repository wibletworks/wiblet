#!/usr/bin/env node
import { basename, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { create, inspect, keep, Refused } from './workspace.mjs';
import { writePreview } from './preview.mjs';

const HELP = `Build a Wiblet plugin on your own computer. Nothing here installs, publishes or enables one.

  wiblet-plugin new <folder> --publisher <publisher> [--id <id>] [--name <name>]
  wiblet-plugin check [folder] [--json]
  wiblet-plugin preview [folder]
  wiblet-plugin keep [folder]

new      makes a small working plugin to change
check    says whether the package, its pages and the site view are right
preview  draws the pages with made-up entries, in preview.html
keep     keeps the exact files of this version under kept/, for review
`;

const usage = message => new Refused(message, 'command', 'Run “wiblet-plugin help”.');
const shown = pin => pin.id + ' ' + pin.version + ' by ' + pin.publisher;

function summary(state) {
  const { pin, manifest, made: { report }, pages, already } = state;
  const uses = new Map();
  for (const row of pages?.reference ?? []) for (const op of row.operations) uses.set(op.name, [...uses.get(op.name) ?? [], row.page]);
  return {
    ok: true, state: 'off', pin, kept: already,
    pages: (pages?.reference ?? []).map(({ origin, page }) => ({ origin, page })),
    operations: report.mcp.candidates.map(c => ({ name: c.name, right: c.permission.right,
      says: manifest.rights[c.permission.right], effect: c.annotations.readOnlyHint ? 'read' : 'write', pages: uses.get(c.name) ?? [] })),
    notDescribed: report.mcp.excluded,
  };
}

function print(result) {
  const lines = [shown(result.pin) + ' is right.', 'Digest  ' + result.pin.digest,
    result.kept ? 'Kept    yes, with these exact files' : 'Kept    not yet', ''];
  lines.push(result.pages.length ? 'Pages' : 'Pages   none');
  for (const { origin, page } of result.pages) lines.push('  ' + page + (origin === 'project' ? ', from the site' : ''));
  if (result.operations.length) lines.push('', 'Operations an owner could allow, to a person or an agent alike');
  for (const op of result.operations) lines.push('  ' + op.name + ' (' + op.right + '): ' + op.says);
  if (result.notDescribed.length) lines.push('', 'Not described by this kit');
  for (const { id, reason } of result.notDescribed) lines.push('  ' + id + (reason === 'visitor' ? ', for visitors' : ', which has no public description yet'));
  lines.push('', 'It is off. Nobody was given anything.');
  return lines.join('\n');
}

function run(argv) {
  let args;
  try {
    args = parseArgs({ args: argv, allowPositionals: true, options: {
      publisher: { type: 'string' }, id: { type: 'string' }, name: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    } });
  } catch (error) { throw usage(error.message); }
  const { values, positionals: [command = 'help', folder, ...rest] } = args;
  if (command === 'help' || values.help) return HELP.trimEnd();
  const allowed = { new: ['publisher', 'id', 'name'], check: ['json'], preview: [], keep: [] }[command];
  if (!allowed) throw usage('There is no command “' + command + '”.');
  const extra = Object.keys(values).find(key => !allowed.includes(key));
  if (rest.length || extra) throw usage(extra ? '“' + command + '” has no option --' + extra + '.' : 'Name one folder.');
  if (command === 'new') {
    if (!folder || !values.publisher) throw usage('Name a folder and a publisher.');
    const id = values.id ?? basename(resolve(folder));
    const name = values.name ?? id.split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    const pin = create(folder, { id, publisher: values.publisher, name });
    return shown(pin) + ' is in ' + folder + '.\nNext: wiblet-plugin check ' + folder;
  }
  const root = resolve(folder ?? '.'), state = inspect(root), say = path => relative(process.cwd(), path) || '.';
  if (command === 'check') return values.json ? JSON.stringify(summary(state), null, 2) : print(summary(state));
  if (command === 'preview') return 'Open ' + say(writePreview(state)) + ' in a browser. Every entry in it is made up.';
  const { to, fresh } = keep(state);
  return shown(state.pin) + (fresh ? ' is kept in ' : ' was already kept, with these exact files, in ') + say(to) + '.\nIt is off. Send the whole folder for review.';
}

if (Number(process.versions.node.split('.')[0]) !== 24) {
  console.error('This needs Node 24.'); process.exitCode = 1;
} else try { console.log(run(process.argv.slice(2))); }
catch (error) {
  if (!(error instanceof Refused)) throw error;
  const { message, where, fix } = error;
  if (process.argv.includes('--json')) console.log(JSON.stringify({ ok: false, state: 'off', where, problem: message, fix }, null, 2));
  else console.error(where + ': ' + message + '\n' + fix);
  process.exitCode = 1;
}
