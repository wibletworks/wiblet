import { createHmac, timingSafeEqual } from 'node:crypto';
import { lookup as ask } from 'node:dns/promises';
import type { ClientRequest } from 'node:http';
import { Agent, request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { addressOf, goesTo, mayBeHeader, type Mac, type Need } from '../../../internal/bridge/need.ts';
import { Refusal } from '../../../internal/bridge/link.ts';

// What Live does with a secret for others, who never get it. Nothing here keeps a value, says one, or passes on an answer that has it in it.

/** How far a request may go. Only a test gives anything but `wait`. */
export interface Way {
  /** For everything, in milliseconds. */
  wait?: number;
  /** Certificates to believe beside, or in place of, the usual ones. */
  ca?: string;
  /** An address on this computer or a private network that is allowed all the same. */
  near?: (address: string) => boolean;
  /** Who is asked for a name. */
  names?: (host: string) => Promise<{ address: string; family: number }[]>;
}
export interface Sent { method: string; address: string; headers?: { [name: string]: string }; body?: string }
export interface Came { status: number; headers: { [name: string]: string }; body: Buffer }

const MOST = 1_000_000, METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];

const nets = (family: 'ipv4' | 'ipv6', ...of: string[]) => { const list = new BlockList(); for (const net of of) { const [at = '', bits] = net.split('/'); list.addSubnet(at, Number(bits), family); } return list; };
const LOCAL4 = nets('ipv4', '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3');
// What is given out to the public, without the parts that stand for something else, such as an IPv4 address inside.
const GIVEN6 = nets('ipv6', '2000::/3'), OTHER6 = nets('ipv6', '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20');
/** Whether an address is on the open internet. In doubt it isn’t. */
export const isPublic = (address: string): boolean => { const family = isIP(address); return family === 4 ? !LOCAL4.check(address, 'ipv4') : family === 6 && !address.includes('%') && GIVEN6.check(address, 'ipv6') && !OTHER6.check(address, 'ipv6'); };

const no = (refused: string, says: string) => new Refusal(refused, says);
/** The bytes of a request’s own header that carries it. */
const headerOf = (value: Buffer, as: NonNullable<Need['call']>['as']): [string, string] => as === 'bearer' ? ['authorization', `Bearer ${value}`]
  : 'basic' in as ? ['authorization', `Basic ${Buffer.concat([Buffer.from(`${as.basic}:`), value]).toString('base64')}`] : [as.header, value.toString()];

/** Sends one request that was allowed, with the secret in its place. It goes nowhere else, also not where the answer leads. */
export async function send(value: Buffer, call: NonNullable<Need['call']>, sent: Sent, way: Way = {}): Promise<Came & { echo: boolean }> {
  const { method, address, headers = {}, body } = sent, url = addressOf(address), { wait = 10_000, near = () => false, names = host => ask(host, { all: true, verbatim: true }) } = way;
  if (!url || !goesTo(url, call.to)) throw no('address', 'That address wasn’t allowed for this secret.');
  if (!METHODS.includes(method) || Object.entries(headers).some(([name, v]) => name === 'authorization' || typeof call.as === 'object' && 'header' in call.as && name === call.as.header || !(mayBeHeader(name) || name === 'content-type') || typeof v !== 'string' || /[^\t\x20-\x7e]/.test(v))
    || body !== undefined && (typeof body !== 'string' || Buffer.byteLength(body) > MOST || method === 'GET' || method === 'HEAD')) throw no('request', 'That request can’t be sent.');
  const late = no('late', 'The service didn’t answer in time.'), ends = performance.now() + wait;
  const [carries, credential] = headerOf(value, call.as);
  if (/[^\t\x20-\x7e]/.test(credential)) throw no('value', 'What is there isn’t something that a request can carry.');

  // Looked up once, looked at, and then used as it is. So a name can’t lead somewhere else a moment later.
  const host = url.hostname.replace(/^\[|\]$/g, ''), known = isIP(host);
  let timer: NodeJS.Timeout | undefined;
  const found = known ? [{ address: host, family: known }] : await Promise.race([names(host), new Promise<never>((_, fail) => { timer = setTimeout(fail, wait, late); })]).catch(error => { throw error === late ? late : no('away', 'The service’s name couldn’t be looked up.'); }).finally(() => clearTimeout(timer));
  if (!found.length) throw no('away', 'The service’s name leads nowhere.');
  if (!found.every(f => isIP(f.address) && (isPublic(f.address) || near(f.address)))) throw no('near', 'That name leads to this computer or a private network, where no secret is sent.');
  // Node goes on to the next address if nobody answers at one, and sends nothing before one does. Told a moment later, or what goes wrong at once is said before anyone listens.
  const pinned = ((_host, options, then) => process.nextTick(() => options.all ? then(null, found) : then(null, found[0]!.address, found[0]!.family))) as LookupFunction;

  const came = await new Promise<Came & { message: string }>((ok, fail) => {
    let asked: ClientRequest | undefined;
    const failed = (why: Refusal) => { clearTimeout(limit); asked?.destroy(); fail(why); }, limit = setTimeout(() => failed(late), Math.max(1, ends - performance.now()));
    // Only a word that Node made. Its messages can quote what was sent.
    const away = (error: unknown) => { const { code } = Object(error) as { code?: unknown }; failed(no('away', `The service couldn’t be reached (${typeof code === 'string' && /^[A-Z_0-9]{1,60}$/.test(code) ? code : 'no reason'}).`)); };
    try {
      // Its own agent, so nothing from the environment sends it through another program, and no connection is kept.
      asked = request({ agent: new Agent({ keepAlive: false, autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 1000 }), method, protocol: 'https:', host, port: url.port || 443, path: url.pathname + url.search, lookup: pinned, ...(known ? {} : { servername: host }), rejectUnauthorized: true, ...(way.ca ? { ca: way.ca } : {}), maxHeaderSize: 32_768,
        headers: { ...headers, [carries]: credential, host: url.host, 'accept-encoding': 'identity', ...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) }) } }, answer => {
        const parts: Buffer[] = []; let size = 0;
        answer.on('data', (part: Buffer) => { if ((size += part.length) > MOST) failed(no('long', 'The service’s answer was too long.')); else parts.push(part); });
        answer.on('end', () => {
          clearTimeout(limit); const said = new Map<string, string>();
          for (let n = 0; n < answer.rawHeaders.length; n += 2) { const name = answer.rawHeaders[n]!.toLowerCase(), had = said.get(name), one = answer.rawHeaders[n + 1]!; said.set(name, had === undefined ? one : `${had}, ${one}`); }
          ok({ status: answer.statusCode!, message: answer.statusMessage ?? '', headers: Object.fromEntries(said), body: Buffer.concat(parts) });
        });
        answer.on('error', () => failed(no('away', 'The service’s answer broke off.')));
      });
      asked.on('error', away); asked.end(body);
    } catch (error) { away(error); }
  });
  const { message, ...rest } = came, all = [message, ...Object.entries(rest.headers).flat()].map(s => Buffer.from(s, 'latin1'));
  // Squeezed, it couldn’t be looked through, and it was asked not to be. Some do it and don’t say so.
  if (!['', 'identity'].includes(rest.headers['content-encoding'] ?? '') || !['', 'chunked'].includes((rest.headers['transfer-encoding'] ?? '').toLowerCase()) || SQUEEZED.includes(rest.body.toString('hex', 0, 2))) throw no('squeezed', 'The service’s answer was squeezed, so it couldn’t be looked through.');
  return { ...rest, echo: [...all, rest.body].some(part => holds(part, value)) };
}

/** How gzip, zlib and Zstandard begin. */
const SQUEEZED = ['1f8b', '789c', '78da', '7801', '28b5'];

const NAMED: { [name: string]: string } = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", sol: '/', plus: '+', equals: '=', nbsp: ' ' }, SHORT: { [letter: string]: string } = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const letter = (code: number) => code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? Buffer.from(String.fromCodePoint(code)).toString('latin1') : '', hex = (digits: string) => parseInt(digits, 16);
/** Once everything that stands for something else: percent signs, what JSON and programs write behind a backslash, and what HTML writes behind an &. A letter here is a byte. */
const unwritten = (said: string): string => !/[%\\&]/.test(said) ? said : said.replace(/%([0-9a-f]{2})|\\u(d[89ab][0-9a-f]{2})\\u(d[c-f][0-9a-f]{2})|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})|\\([^ux])|&#x([0-9a-f]{1,8});|&#([0-9]{1,9});|&([a-z]{2,6});/gi,
  (all, percent?: string, high?: string, low?: string, four?: string, two?: string, one?: string, x?: string, number?: string, name?: string) => percent ?? two ? String.fromCharCode(hex((percent ?? two)!)) : high ? letter(0x10000 + ((hex(high) & 0x3ff) << 10) + (hex(low!) & 0x3ff))
    : four ? letter(hex(four)) : one !== undefined ? SHORT[one] ?? one : x ? letter(hex(x)) : number ? letter(Number(number)) : NAMED[name!.toLowerCase()] ?? all);
/** What is in every long run of base64, wherever in it that may begin. */
const unbase64 = (said: string): string => (said.match(/[\w+/-]{11,}/g) ?? []).map(run => [0, 1, 2, 3].map(from => Buffer.from(run.slice(from), 'base64').toString('latin1')).join(' ')).join(' ');
/** Base64 of this wherever it stands in something longer: the letters that depend on it alone, for each of three places to begin. */
const inBase64 = (value: Buffer): string[] => [0, 1, 2].map(before => Buffer.concat([Buffer.alloc(before), value]).toString('base64').replace(/=+$/, '').slice([0, 2, 3][before]!, (before + value.length) % 3 ? -1 : undefined));

/** How much is looked through in all, for one answer. A service that wants to get past this can: it knows the value. This is for one that repeats what it was sent. */
const ENOUGH = 12_000_000;
/** Whether the value is in there: as it is, or in the usual encodings, also one inside another. Not pieces of it. README.md has the list. */
export function holds(answer: Buffer, value: Buffer): boolean {
  if (!value.length) return false;
  const low = (latin: string) => Buffer.from(latin, 'latin1').toString().toLowerCase(), wide = Buffer.from(value.toString(), 'utf16le'), other = Buffer.from(wide).swap16();
  // What is undone in the answer is undone in the value too, so one that looks like something encoded is found all the same.
  const plain = new Set<string>(); for (let n = 0, now = value.toString('latin1'); n < 4 && now.length >= 8 || !n; n++, now = unwritten(now)) { plain.add(low(now)); plain.add(low(now).replaceAll(' ', '+')); }
  const digits = value.toString('hex'), bytes = `,${[...value].join()},`, wrapped = [value, Buffer.from(digits), Buffer.from(digits.toUpperCase())].flatMap(inBase64);
  const has = (said: string) => {
    const small = low(said);
    if ([...plain].some(p => small.includes(p)) || small.replace(/0x|[^0-9a-f]+/g, '').includes(digits) || said.includes(wide.toString('latin1')) || said.includes(other.toString('latin1')) || /\d\D+\d/.test(said) && `,${said.replace(/\D+/g, ',')},`.includes(bytes)) return true;
    const letters = said.replaceAll('-', '+').replaceAll('_', '/');
    // Mail breaks base64 into lines.
    return wrapped.some(w => letters.includes(w)) || /\s/.test(letters) && ((l: string) => wrapped.some(w => l.includes(w)))(letters.replace(/\s+/g, ''));
  };
  let now = [answer.toString('latin1')], left = ENOUGH;
  for (let deep = 0; deep < 3 && now.length; deep++) {
    const inside: string[] = [];
    for (let said of now) for (let n = 0; n < 5 && left > 0; n++) {
      left -= said.length;
      if (has(said)) return true;
      const under = unbase64(said); if (under) inside.push(under);
      const more = unwritten(said); if (more === said) break;
      said = more;
    }
    now = inside;
  }
  return false;
}

export const sign = (value: Buffer, { hash, as }: Mac, text: string | Buffer) => createHmac(hash, value).update(text).digest(as);
/** Whether one of these made it. All are tried, so the time it takes doesn’t say which. */
export function isBy(values: Buffer[], { hash, as }: Mac, text: string | Buffer, signature: unknown): boolean {
  // Whole, and written in the one way that there is. Node would read past whatever isn’t part of it.
  const bytes = typeof signature === 'string' && signature.length < 200 ? Buffer.from(signature, as) : Buffer.alloc(0), given = bytes.toString(as) === (as === 'hex' ? String(signature).toLowerCase() : signature) ? bytes : Buffer.alloc(0); let is = false;
  for (const value of values) { const wants = createHmac(hash, value).update(text).digest(); if (given.length === wants.length && timingSafeEqual(given, wants)) is = true; }
  return is;
}
