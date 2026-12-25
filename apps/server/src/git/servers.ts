import { createHash } from 'node:crypto';
import { serverOf, type Address } from './address.ts';

// Servers that Wiblet knows. The fingerprints are from each one’s own pages, read on 25/12/2026. Nobody can add to them from an installation.

export type Host = 'github' | 'gitlab' | 'bitbucket' | 'codeberg';
const KNOWN: { [server: string]: { is: Host; keys: string[]; /** Where its deploy keys are, from the repository’s address. */ deploy: string } } = {
  'github.com': { is: 'github', deploy: 'settings/keys', keys: ['+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU', 'p2QAMXNIC1TJYWeIOttrVc98/R1BUFWu3/LiyKgUfQM', 'uNiVztksCsDhcc0u9e8BujQXVUpKZIDTMczCvj3tD2s'] },
  'gitlab.com': { is: 'gitlab', deploy: '-/settings/repository', keys: ['eUXGGm1YGsMAS7vkcx6JOJdOGHPem5gQp4taiCfCLB8', 'HbW3g8zUjNSksFbqTiUWPWg2Bq1x8xdGUrliXFzSnUw', 'ROQFvPThGrW4RuWLoL9tq9I9zJ42fK4XywyRtbOz/EQ'] },
  'bitbucket.org': { is: 'bitbucket', deploy: 'admin/access-keys/', keys: ['ybgmFkzwOSotHTHLJgHO0QN8L0xErw6vd0VhFA9m3SM', 'FC73VB6C4OQLSCrjEayhMp9UMxS97caD/Yyi2bhW/J0', '46OSHA1Rmj8E8ERTC6xkNcmGOw9oFxYr0WF6zWW8l1E'] },
  'codeberg.org': { is: 'codeberg', deploy: 'settings/keys', keys: ['mIlxA9k46MmM6qdJOdMnAQpzGxF4WIVVL+fj+wZbw0g', 'T9FYDEHELhVkulEKKwge5aVhVTbqCW0MIRwAfpARs/E', '6QQmYi4ppFS4/+zSZ5S4IU+4sa6rwvQ4PbhCtPEBekQ'] },
};
const known = (host: string) => Object.hasOwn(KNOWN, host) ? KNOWN[host] : undefined;
export const hostOf = (host: string): Host | 'other' => known(host)?.is ?? 'other';
/** What that server’s keys have to be, or nothing where someone has to say so first. */
export const keysOf = (server: string): string[] | undefined => known(server)?.keys;
/** The page of a repository where a key for it alone is added. */
export const deployKeysAt = ({ host, path }: Address): string | undefined => { const at = known(host); return at && `https://${host}/${path.replace(/\.git$/, '')}/${at.deploy}`; };
/** The same repository over SSH, where both addresses are known to lead to one. */
export const overSsh = (a: Address): Address | undefined => known(a.host) && !a.ssh && a.port === 443 ? { ...a, ssh: true, user: 'git', port: 22, path: /\.git$/.test(a.path) ? a.path : `${a.path}.git` } : undefined;

/** One key that a server showed. */
export interface Shown { kind: string; sha256: string }
const KINDS: { [type: string]: string } = { 'ssh-ed25519': 'ED25519', 'ssh-rsa': 'RSA', 'ecdsa-sha2-nistp256': 'ECDSA', 'ecdsa-sha2-nistp384': 'ECDSA 384', 'ecdsa-sha2-nistp521': 'ECDSA 521' };
/** What `ssh-keyscan` prints, each with its fingerprint. Another kind, or anything else there, is left out. */
export const scanned = (text: string): (Shown & { line: string })[] => text.split('\n').flatMap(line => {
  const [, type = '', key = ''] = /^\S+ (\S+) ([A-Za-z0-9+/]{16,4000}={0,2})$/.exec(line.trim()) ?? [];
  if (!Object.hasOwn(KINDS, type)) return [];
  return [{ kind: KINDS[type]!, sha256: createHash('sha256').update(Buffer.from(key, 'base64')).digest('base64').replace(/=+$/, ''), line: `${type} ${key}` }];
});
export { serverOf };
