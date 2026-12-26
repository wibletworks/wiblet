// Shared by the checks: a certificate authority of their own, and a private folder.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function scratch(t) {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'wiblet-connect-')));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

export function certificates(folder) {
  const at = name => join(folder, name);
  const openssl = (...args) => execFileSync('openssl', args, { cwd: folder, stdio: 'pipe' });
  writeFileSync(at('ca.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\nsubjectKeyIdentifier=hash\n');
  writeFileSync(at('leaf.cnf'), 'basicConstraints=CA:FALSE\nsubjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\nauthorityKeyIdentifier=keyid\n');
  const key = name => ['-newkey', 'rsa:2048', '-nodes', '-keyout', name];
  openssl('req', '-x509', '-config', 'ca.cnf', '-extensions', 'ca', ...key('ca.key'), '-subj', '/CN=Synthetic CA', '-days', '2', '-out', 'ca.crt');
  openssl('req', '-new', '-config', 'ca.cnf', ...key('leaf.key'), '-subj', '/CN=localhost', '-out', 'leaf.csr');
  openssl('x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '2', '-extfile', 'leaf.cnf', '-out', 'leaf.crt');
  const read = name => readFileSync(at(name), 'utf8');
  return { ca: read('ca.crt'), cert: read('leaf.crt'), key: read('leaf.key') };
}

/** An in-memory store with the same three calls as the real ones. */
export function memory() {
  const items = new Map();
  return { items, get: a => items.get(a) ?? null, set: (a, s) => { items.set(a, s); }, remove: a => { items.delete(a); } };
}
