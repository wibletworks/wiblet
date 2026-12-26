// Which installation, site and stage a sign-in is for. Added on purpose by the person, never found in a project.
import { X509Certificate } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { make, own } from './folder.mjs';

const fields = ['origin', 'clientId', 'callback', 'installation', 'workspace', 'site', 'stage'];
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const bad = message => { throw Object.assign(Error(message), { code: 'profile' }); };

export function check(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad('Expected one JSON object.');
  const extra = Object.keys(value).find(name => ![...fields, 'ca'].includes(name));
  if (extra !== undefined) bad('Remove the fields this version doesn’t know. It takes ' + fields.join(', ') + ' and ca.');
  for (const name of ['clientId', 'installation', 'workspace', 'site'])
    if (!id(value[name])) bad('Check ' + name + '.');
  const url = typeof value.origin === 'string' ? URL.parse(value.origin) : null;
  if (url?.protocol !== 'https:' || url.origin !== value.origin) bad('origin must be an https address with no path or final slash.');
  if (!/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])\/callback$/.test(value.callback))
    bad('callback must be http://localhost/callback, http://127.0.0.1/callback or http://[::1]/callback.');
  if (!['dev', 'test'].includes(value.stage)) bad('stage must be dev or test.');
  if (value.ca !== undefined) {
    let ca = false;
    try { ca = new X509Certificate(value.ca).ca; } catch { /* reported below */ }
    if (!ca || value.ca.match(/-----BEGIN /g)?.length !== 1) bad('ca must be one PEM certificate authority, with no private key.');
  }
  return value;
}

function load(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch { bad('Couldn’t open the profile file. Use a regular file you can read.'); }
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 65_536) bad('Use a regular file up to 64 KiB.');
    return check(JSON.parse(readFileSync(fd, 'utf8')));
  } catch (error) {
    if (error instanceof SyntaxError) bad('The file isn’t valid JSON.');
    throw error;
  } finally { closeSync(fd); }
}

const file = (folder, name) => join(folder, 'profiles', name + '.json');

export function add(folder, name, path) {
  if (!id(name)) bad('Use letters, numbers, - and _ in the profile’s name.');
  const value = load(path);
  make(folder);
  make(join(folder, 'profiles'));
  try {
    writeFileSync(file(folder, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code === 'EEXIST') bad('That profile already exists. Choose another name.');
    throw error;
  }
  return { profile: name, origin: value.origin, site: value.site, stage: value.stage };
}

export function list(folder) {
  try {
    own(folder);
    return readdirSync(own(join(folder, 'profiles'))).filter(n => n.endsWith('.json') && id(n.slice(0, -5))).map(n => n.slice(0, -5)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export function open(folder, name) {
  if (!id(name) || !list(folder).includes(name)) bad('No such profile. See wiblet-connect profile list.');
  return load(file(folder, name));
}
