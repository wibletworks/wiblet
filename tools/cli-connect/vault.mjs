// Keeps the sign-in in the operating system's own credential store. There is no file to fall back to.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { make } from './folder.mjs';

const service = 'wiblet-connect';
const fail = () => { throw Error('Credential store unavailable'); };

// Secrets go in on standard input only. Anyone on the computer can read a command line.
// A person may have to answer an unlock prompt, so allow two minutes.
function tool(file, args, input, env) {
  const { status, error, stdout, stderr } = spawnSync(file, args,
    { input: input ?? '', env, cwd: '/', timeout: 120_000, maxBuffer: 65_536, encoding: 'utf8' });
  if (error || status === null) fail();
  return { status, stdout, stderr };
}

// macOS Keychain. `keychain` names another keychain file for checks. The default is the account's own.
export function keychain({ file = '/usr/bin/security', keychain: path } = {}) {
  if (path !== undefined && !/^\/[\w./-]+$/.test(path)) fail();
  const at = path ? [path] : [];
  const env = { HOME: process.env.HOME, PATH: '/usr/bin:/bin', LANG: 'C' };
  const item = account => ['-a', account, '-s', service];
  return {
    get(account) {
      const { status, stdout } = tool(file, ['find-generic-password', ...item(account), '-w', ...at], '', env);
      if (status === 44) return null; // errSecItemNotFound
      return status === 0 ? stdout.trim() : fail();
    },
    set(account, secret) {
      const line = ['add-generic-password', '-U', ...item(account), '-w', secret, ...at].join(' ') + '\n';
      if (line.length >= 4096) fail(); // `security -i` cuts longer lines
      tool(file, ['-i'], line, env); // Its exit code doesn't report the command's. The vault reads the item back.
    },
    remove(account) {
      if (tool(file, ['delete-generic-password', ...item(account), ...at], '', env).status !== 0) fail();
    },
  };
}

// Linux Secret Service (GNOME Keyring, KWallet) through libsecret's own tool.
export function secretService({ file = '/usr/bin/secret-tool' } = {}) {
  const env = { PATH: '/usr/bin:/bin', LANG: 'C' };
  for (const name of ['HOME', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY'])
    if (process.env[name]) env[name] = process.env[name];
  const item = account => ['service', service, 'account', account];
  return {
    get(account) {
      const { status, stdout, stderr } = tool(file, ['lookup', ...item(account)], '', env);
      if (status === 1 && !stdout && !stderr) {
        // A locked item looks the same as a missing one. A search names it without unlocking it.
        const found = tool(file, ['search', ...item(account)], '', env);
        return found.status === 0 && !found.stdout && !found.stderr ? null : fail();
      }
      return status === 0 ? stdout.trim() : fail();
    },
    set(account, secret) {
      if (tool(file, ['store', '--label=Wiblet sign-in', ...item(account)], secret, env).status !== 0) fail();
    },
    remove(account) {
      if (tool(file, ['clear', ...item(account)], '', env).status !== 0) fail();
    },
  };
}

export function systemStore(platform = process.platform) {
  if (platform === 'darwin') return keychain();
  if (platform === 'linux') return secretService();
  return fail();
}

/** read and compareAndSwap for session.mjs. Every process on this account shares one lock per folder. */
export function vault(store, folder) {
  const name = key => createHash('sha256').update(key).digest('hex');
  const read = key => {
    const text = store.get(name(key));
    if (text === null) return null;
    const { revision, value } = JSON.parse(Buffer.from(text, 'base64').toString('utf8'));
    if (typeof revision !== 'string' || !revision || value?.key !== key) fail();
    return { revision, value };
  };
  return Object.freeze({
    read,
    compareAndSwap(key, revision, next) {
      // SQLite's lock ends with its process, so a crash leaves nothing to clean up. The file stays empty.
      const lock = new DatabaseSync(join(make(folder), 'lock'), { timeout: 10_000 });
      try {
        lock.exec('BEGIN EXCLUSIVE');
        if ((read(key)?.revision ?? null) !== revision) return false;
        if (next === null) {
          store.remove(name(key));
          return read(key) === null || fail();
        }
        // Either a sign-in, or the note session.mjs leaves while one process renews it.
        const { bearer, refresh, claim, until } = next;
        const text = value => typeof value === 'string' && value.length > 0;
        if (next.key !== key || !Number.isSafeInteger(until) || until <= Date.now() || until > Date.now() + 300_000 ||
            (claim === undefined ? !text(bearer) || (refresh !== undefined && !text(refresh))
              : !text(claim) || bearer !== undefined || refresh !== undefined)) fail();
        const record = { revision: randomUUID(), value: { key, bearer, refresh, claim, until } };
        store.set(name(key), Buffer.from(JSON.stringify(record)).toString('base64'));
        return read(key)?.revision === record.revision || fail();
      } finally { lock.close(); }
    },
  });
}
