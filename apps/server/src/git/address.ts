// Where a repository is. An address is taken apart here and put together again, so nothing that someone typed reaches Git or SSH as it was.

export interface Address { ssh: boolean; /** Of SSH only. */ user: string; host: string; port: number; /** Without a slash at its start, unless SSH means a whole path by it. */ path: string }
export type Unread = 'password' | 'kind' | 'form';

const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;
const USER = /^[a-z0-9_][a-z0-9_.-]{0,63}$/i;
/** Each part of a path starts with a letter, a digit, a dot, a dash after something else, or `~` for someone’s home on a server. */
const PATH = /^(?!.*(?:^|\/)\.\.?(?:\/|$))\/?[a-z0-9_.~][a-z0-9_.~+-]*(\/[a-z0-9_.~][a-z0-9_.~+-]*)*$/i;
/** Whether every part is one that Git and SSH can be given. Asked again by the program that gives them. */
export const isAddress = (a: unknown): a is Address => {
  const { ssh, user, host, port, path } = Object(a) as { [key: string]: unknown };
  return typeof ssh === 'boolean' && typeof host === 'string' && HOST.test(host) && Number.isInteger(port) && (port as number) > 0 && (port as number) < 65536
    && typeof path === 'string' && path.length <= 500 && PATH.test(path) && (ssh ? typeof user === 'string' && USER.test(user) : user === '' && !path.startsWith('/'));
};

/** `https://…`, `ssh://…` or `git@host:path`, as a host shows it. */
export function readAddress(typed: string): Address | Unread {
  const said = typed.trim(), url = /^([a-z][a-z0-9+.-]*):\/\/(?:([^/@]*)@)?([^/:@]+)(?::(\d{1,5}))?\/(.*)$/i.exec(said), short = url ? null : /^(?:([^@:/\s]+)@)?([^@:/\s]+):(?!\/\/)(.+)$/.exec(said);
  let found: Address;
  if (url) {
    const [, kind = '', who = '', host = '', port, path = ''] = url, ssh = kind.toLowerCase() === 'ssh';
    if (!ssh && kind.toLowerCase() !== 'https') return 'kind';
    // Never kept or sent on, not even to say what is wrong.
    if (who.includes(':') || !ssh && who) return 'password';
    found = { ssh, user: ssh ? who || 'git' : '', host, port: Number(port ?? (ssh ? 22 : 443)), path: ssh && !path.startsWith('~') && !KNOWN_HERE.test(host) ? `/${path}` : path };
  } else if (short) found = { ssh: true, user: short[1] ?? 'git', host: short[2]!, port: 22, path: short[3]! };
  else return 'form';
  found = { ...found, host: found.host.toLowerCase(), path: found.path.replace(/\/+$/, '') };
  return isAddress(found) ? found : 'form';
}
/** There `ssh://host/a/b` and `git@host:a/b` are the same. Elsewhere the first is a path from the top of the server’s disk. */
const KNOWN_HERE = /^(?:github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)$/i;

/** For Git. Over SSH the port goes to SSH itself, and a path without a slash at its start is from the home of that user, as the short form means it. */
export const urlOf = ({ ssh, user, host, port, path }: Address): string => ssh ? `${user}@${host}:${path}` : `https://${host}:${port}/${path}`;
/** For people, as they would copy it. */
export const shown = ({ ssh, user, host, port, path }: Address): string => !ssh ? `https://${host}${port === 443 ? '' : `:${port}`}/${path}` : port === 22 ? `${user}@${host}:${path}` : `ssh://${user}@${host}:${port}/${path.replace(/^\//, '')}`;
/** A server is a name with its port, for its keys and for ours. */
export const serverOf = ({ ssh, host, port }: Pick<Address, 'ssh' | 'host' | 'port'>): string => port === (ssh ? 22 : 443) ? host : `${host}:${port}`;
