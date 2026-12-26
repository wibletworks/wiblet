// One author's own plugin in one folder. Everything here is local and off:
// it reads and writes that folder, and never runs a file of the package.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, planProject, previewRegistration, validatePlugins } from './kit/index.mjs';
import { pageProblem, declarationHint } from './hints.mjs';

/** Something the author can put right. `where` names the file, `fix` the next step. */
export class Refused extends Error {
  constructor(message, where, fix) { super(message); this.where = where; this.fix = fix; }
}

const text = bytes => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const sha = value => createHash('sha256').update(value).digest('hex');
const pretty = value => JSON.stringify(value, null, 2) + '\n';

/** The exact bytes under a folder. A link or a special file has no fixed bytes, so it is refused. */
export function readPackage(root, label = 'package') {
  const files = new Map();
  let total = 0;
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir).sort()) {
      const path = prefix + name, at = join(dir, name), info = lstatSync(at);
      const where = label + '/' + path;
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(name) || name.endsWith('.'))
        throw new Refused('A package can’t hold a file with this name.', where, 'Move it out of the package, or rename it with letters, digits, dots, dashes and underscores.');
      if (info.isDirectory()) {
        if (path.split('/').length > 8) throw new Refused('The folders go too deep.', where, 'Keep at most eight folders above a file.');
        walk(at, path + '/');
      } else {
        if (!info.isFile()) throw new Refused('A package holds ordinary files only, no links.', where, 'Put a copy of the file there.');
        total += info.size;
        if (info.size > 1048576 || total > 4194304 || files.size >= 256)
          throw new Refused('The package is too large.', where, 'Keep each file under 1 MiB, the package under 4 MiB and 256 files.');
        files.set(path, readFileSync(at));
      }
    }
  };
  if (!existsSync(root) || !lstatSync(root).isDirectory())
    throw new Refused('There is no package folder here.', label, 'Run this in a folder made by “wiblet-plugin new”, or name that folder.');
  walk(root, '');
  return files;
}

function readJson(path, name) {
  let source;
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.size > 65536) throw Error();
    source = text(readFileSync(path));
  } catch { throw new Refused('This file can’t be read.', name, 'Keep it an ordinary UTF-8 file under 64 KiB.'); }
  try { return JSON.parse(source); }
  catch (error) { throw new Refused('This isn’t valid JSON. ' + error.message, name, 'Look for a missing comma or quote.'); }
}

/** Versions kept earlier. Their pins are worked out again from the bytes and never taken from a note. */
export function keptPins(root) {
  const dir = join(root, 'kept'), info = lstatSync(dir, { throwIfNoEntry: false });
  if (!info) return [];
  // New versions are written here, so it can't lead somewhere else.
  if (!info.isDirectory()) throw new Refused('This has to be an ordinary folder, no link.', 'kept', 'Put the folder itself there.');
  return readdirSync(dir).filter(name => !name.startsWith('.')).sort().map(version => {
    const where = 'kept/' + version;
    let pin, noted;
    try {
      [pin] = validatePlugins([readPackage(join(dir, version, 'package'), where + '/package')]);
      noted = JSON.parse(readFileSync(join(dir, version, 'review.json'), 'utf8')).pin;
    } catch { /* The message below is the same whichever part is damaged. */ }
    if (!pin || pin.version !== version || JSON.stringify(noted) !== JSON.stringify(pin))
      throw new Refused('This kept version isn’t what was kept.', where, 'Restore the folder from your source control. Never edit a kept version.');
    return pin;
  });
}

function declared(files, history) {
  try { return generate(files, history); }
  catch (error) {
    const at = /^Invalid plugin declaration at (.+)\.$/.exec(error.message)?.[1];
    if (at) throw new Refused('The declaration isn’t right at “' + at + '”.', 'package/plugin.json', declarationHint(at));
    if (error.message === 'Unsupported admin.json') {
      const manifest = JSON.parse(text(files.get('plugin.json')));
      const pick = action => Object.keys(manifest.operations ?? {}).find(key => manifest.operations[key].do === action);
      const [read, move] = [pick('list'), pick('move')];
      throw new Refused('This kit reads admin.json in one exact form.', 'package/admin.json', read && move
        ? 'Write it on one line, with your own title: ' + JSON.stringify({ version: 1, icon: 'entries', place: 'visitors', pages: { all: { title: 'Entries', right: 'read', read, actions: [move] } } })
        : 'It needs one operation that lists and one that moves, on the same table. Without them, remove admin.json.');
    }
    throw new Refused(error.message, 'package', 'Compare it with the package that “wiblet-plugin new” makes.');
  }
}

/** Check a workspace. The kit decides. This only reads the files for it and says what to do about a no. */
export function inspect(root) {
  const files = readPackage(join(root, 'package'));
  const history = keptPins(root);
  const made = declared(files, history), { report } = made, { pin } = report;
  const manifest = JSON.parse(text(files.get('plugin.json')));
  let registration = null, pages = null, view = null;
  if (existsSync(join(root, 'pages.json'))) {
    const input = readJson(join(root, 'pages.json'), 'pages.json');
    const descriptor = JSON.stringify({ version: 1, pin, table: input?.table, exports: input?.exports, pages: input?.pages });
    const refuse = (name, data, extra) => { throw new Refused(pageProblem(manifest, report, input, data, extra), name, 'See “Pages” in the guide. Nothing else in the workspace was refused.'); };
    if (!input || Object.keys(input).sort().join() !== 'exports,pages,table') throw new Refused('It has exactly three parts: table, exports and pages.', 'pages.json', 'The command adds the version and the pin itself.');
    try { pages = previewRegistration(files, history, descriptor); }
    catch { refuse('pages.json', input.pages, false); }
    registration = JSON.parse(descriptor);
    if (existsSync(join(root, 'site-view.json'))) {
      view = readJson(join(root, 'site-view.json'), 'site-view.json');
      const file = JSON.stringify(view);
      // A placeholder revision. Which project revision is approved is the owner’s host to say.
      const project = { revision: '0'.repeat(40), file, digest: sha(file), registration: pages.registration };
      try { pages = previewRegistration(files, history, descriptor, project); }
      catch { refuse('site-view.json', view?.pages, view); }
    }
  }
  return { root, files, manifest, pin, made, registration, view, pages, kept: history,
    already: history.some(old => old.version === pin.version) };
}

/** Write a folder whole or not at all, and never over another one. */
function writeFolder(to, entries) {
  if (existsSync(to)) throw new Refused('This folder already exists.', to, 'Choose another name. Nothing was changed.');
  mkdirSync(dirname(to), { recursive: true });
  const temporary = mkdtempSync(join(dirname(to), '.wiblet-'));
  try {
    for (const [path, bytes] of entries) {
      mkdirSync(dirname(join(temporary, path)), { recursive: true });
      writeFileSync(join(temporary, path), bytes, { flag: 'wx' });
    }
    renameSync(temporary, to);
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}

export function create(to, { id, publisher, name }) {
  if (!/^[A-Za-z][A-Za-z0-9 ]{0,39}$/.test(name) || name.trim() !== name)
    throw new Refused('The name can have letters, digits and spaces, up to 40.', '--name', 'It can be changed in plugin.json and the guides later.');
  const template = readPackage(fileURLToPath(new URL('./kit/template/', import.meta.url)), 'template');
  const files = new Map([...template].map(([path, bytes]) => {
    let source = text(bytes).replaceAll('Guestbook', name);
    if (path === 'plugin.json') source = source.replace('"id": "guestbook", "publisher": "example"', JSON.stringify({ id, publisher }).slice(1, -1));
    return [path, Buffer.from(source)];
  }));
  const [pin] = (() => {
    try { return validatePlugins([files]); }
    catch { throw new Refused('The ID or the publisher can’t be used.', '--publisher', 'Each starts with a small letter and has only small letters, digits and dashes, up to 61. “site” is taken.'); }
  })();
  const columns = [{ field: 'form', label: 'Form' }];
  const pages = { table: 'entry', exports: ['browse'], pages: [{
    version: 1, id: id + '.entries', title: 'Messages', read: 'browse', right: 'read',
    blocks: [{ kind: 'text', words: 'What visitors sent.' }, { kind: 'table', columns, size: 20 }],
    move: { operation: 'mark', right: 'handle' },
  }] };
  const view = { version: 1, plugin: id, pages: [{
    version: 1, id: 'site.' + id + '.queue', title: 'Inbox', read: 'browse', right: 'read',
    blocks: [{ kind: 'text', words: 'Choose a form to review its entries.' }, { kind: 'list', columns, size: 10 }],
  }] };
  writeFolder(resolve(to), [...[...files].map(([path, bytes]) => ['package/' + path, bytes]),
    ['pages.json', pretty(pages)], ['site-view.json', pretty(view)], ['.gitignore', 'preview.html\n']]);
  return pin;
}

/** Keep the exact bytes of this version, with what a reviewer needs. The files say off, because nothing here can turn anything on. */
export function keep(state) {
  const { root, files, pin, made, registration, view, pages, already } = state;
  const to = join(root, 'kept', pin.version);
  const review = pretty({ ...made.report, pages });
  if (already) {
    // The pages are reviewed with a version too, so they can't change under it.
    if (readFileSync(join(to, 'review.json'), 'utf8') !== review)
      throw new Refused('The pages or the site view changed after this version was kept.', 'kept/' + pin.version, 'Raise “version” in package/plugin.json, or restore them.');
    return { to, fresh: false };
  }
  const lock = planProject([files], state.kept).lock;
  writeFolder(to, [
    ...[...files].map(([path, bytes]) => ['package/' + path, bytes]),
    ['review.json', review],
    ['wiblet.plugins.json', JSON.stringify(lock)],
    ['inputs.d.mts', made.declarations], ['inputs.mjs', made.validator],
    ...(registration ? [['registration.json', JSON.stringify(registration)]] : []),
    ...(view ? [['site-view.json', JSON.stringify(view)]] : []),
  ]);
  return { to, fresh: true };
}
