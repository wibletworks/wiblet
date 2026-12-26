// One private folder in the account's own home, never in a project. It holds profiles and a lock, no credentials.
import { chmodSync, lstatSync, mkdirSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';

// userInfo reads the account record. HOME can be changed by whatever started this process.
export const home = () => join(userInfo().homedir, '.wiblet-connect');

export function own(path) {
  const info = lstatSync(path);
  if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077) throw Error('Not a private folder');
  return path;
}

export function make(path) {
  try {
    mkdirSync(path, { mode: 0o700 });
    chmodSync(path, 0o700);
  } catch (error) { if (error.code !== 'EEXIST') throw error; }
  return own(path);
}
