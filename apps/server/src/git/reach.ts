import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';

// Which computers `fetch` may ask. Someone in a browser says where to go, so an address inside the network that Wiblet runs in, such as a router, a
// cloud’s own 169.254.169.254 or another container, must not be one of them.

const closed = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['168.63.129.16', 32] /* What Azure has in place of 169.254.169.254. */, ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.31.196.0', 24], ['192.52.193.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['192.175.48.0', 24],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) closed.addSubnet(net, bits, 'ipv4');
// Of IPv6 only what is given out to the public, without what wraps an IPv4 address (6to4, Teredo) or is for examples and tests.
const open = new BlockList(); open.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) closed.addSubnet(net, bits, 'ipv6');
export const isPublic = (ip: string): boolean => isIP(ip) === 4 ? !closed.check(ip, 'ipv4') : isIP(ip) === 6 && open.check(ip, 'ipv6') && !closed.check(ip, 'ipv6');

/** Whether it is on a network that this computer is on itself. At home every device can have a public IPv6 address. */
export function isBeside(ip: string, own = Object.values(networkInterfaces()).flatMap(all => all ?? []).flatMap(n => n.cidr ?? [])): boolean {
  const kind = isIP(ip) === 6 ? 'ipv6' : 'ipv4', here = new BlockList();
  for (const cidr of own) { const [net = '', bits] = cidr.split('/'); if (isIP(net) && Number(bits) > 0) here.addSubnet(net, Number(bits), isIP(net) === 6 ? 'ipv6' : 'ipv4'); }
  return here.check(ip, kind);
}

/** What whoever runs this computer allows by name, `git.home.example` or `git.home.example:2222`, with spaces between. Nobody can from a browser. */
export const nearby = (said = process.env.WIBLET_GIT_NEARBY ?? ''): Set<string> => new Set(said.toLowerCase().split(/[\s,]+/).filter(Boolean));

/** Every address that a name leads to, once. */
export const lookUp = async (host: string): Promise<string[]> => (await lookup(host, { all: true, verbatim: true })).map(a => a.address);
/** The one address to use, or why there is none. All that a name leads to have to be public, so that none is tried by chance. */
export async function reach(host: string, port: number, allowed = nearby(), find = lookUp): Promise<{ ip: string } | 'unreachable' | 'inside'> {
  let found: string[];
  try { found = await find(host); } catch { return 'unreachable'; }
  if (!found.length) return 'unreachable';
  if (!allowed.has(host) && !allowed.has(`${host}:${port}`) && !found.every(ip => isPublic(ip) && !isBeside(ip))) return 'inside';
  return { ip: found.find(a => isIP(a) === 4) ?? found[0]! };
}
