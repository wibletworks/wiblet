import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { post } from '../../../internal/bridge/post.ts';
import { DIGEST, FORM, KEY, LONGEST, MOST_FIELDS, type Attempt, type Fields, type Shown, type Taken, type Told } from '../../../internal/bridge/visit.ts';

// What a visitor sends with a form, passed on to this stage’s live side, and the page they get for it. These pages have no script, and no
// browser keeps them. Every one that says “try again” carries the key of the attempt, so trying again never makes a second one.

const PREFIX = '/-/forms/', RECEIVED = '/-/received/', LIMIT = 200_000, KEY_FIELD = 'wiblet-key';
/** The words of a page. The program that serves pages adds the headers that all of these have. */
export interface Reply { status: number; page: string; to?: string; allow?: string }
export interface Visit { req: IncomingMessage; path: string; origin: string; socket: string | undefined; wait?: number | undefined; /** Whoever sends it may not see this site, or not any more. Nothing is asked or passed on. */ shut?: boolean }

/** Null for an address that has nothing to do with forms. */
export async function forms({ req, path, origin, socket, wait = 5000, shut = false }: Visit): Promise<Reply | null> {
  if (path.startsWith(RECEIVED)) return req.method === 'GET' || req.method === 'HEAD' ? received(path.slice(RECEIVED.length), socket, wait) : { status: 405, allow: 'GET, HEAD', page: page('This address only shows a page.') };
  if (!path.startsWith(PREFIX)) return null;
  const [form = '', digest = '', ...more] = path.slice(PREFIX.length).split('/');
  if (!FORM.test(form) || !DIGEST.test(digest) || more.length) return { status: 404, page: page('There is no such form.') };
  if (req.method !== 'POST') return { status: 405, allow: 'POST', page: page('This is where a form is sent to. Go back to the page with the form.') };
  // Another site can have someone’s browser send a form here, with whatever that person may do.
  if (req.headers.origin !== origin) return { status: 403, page: page('This wasn’t sent from this site, so nothing was kept.') };
  const type = req.headers['content-type']?.split(';')[0]!.trim().toLowerCase();
  if (type === 'multipart/form-data') return { status: 415, page: page('Files can’t be sent here, so nothing was kept.') };
  if (type !== 'application/x-www-form-urlencoded') return { status: 415, page: page('That isn’t a form.') };
  const text = await whole(req);
  if (text === null) return { status: 413, page: page('All of it together is too long, so nothing was kept. Go back and shorten it.') };

  const sent = [...new URLSearchParams(text)].map(([name, value]): [string, string] => [name, value.replace(/\r\n?/g, '\n')].map(text => text.replaceAll('\0', '')) as [string, string]), given = sent.find(([name]) => name === KEY_FIELD)?.[1];
  const fields: Fields = Object.create(null), key = given && KEY.test(given) ? given : newKey();
  // Several with one name, as from ticked boxes, are one answer with a line for each.
  for (const [name, value] of sent) if (name !== KEY_FIELD) fields[name] = name in fields ? `${fields[name]}\n${value}` : value;
  const names = Object.keys(fields);
  if (names.length > MOST_FIELDS || names.some(n => n.length > 60)) return { status: 422, page: page('This form sent something that it doesn’t have, so nothing was kept.') };
  if (names.some(n => fields[n]!.length > LONGEST)) return { status: 413, page: page(`One of the answers has more than ${LONGEST} characters, so nothing was kept. Go back and shorten it.`) };

  // Their visit can end while they write. What they wrote is all that this page says.
  if (shut) return { status: 401, page: page('This site is private, and your visit has ended. Nothing was sent.', `<p>What you wrote is below. Open the site from Wiblet again in another tab. Then come back to this one and send it.</p>${again(path, key, fields, 'Send')}`) };
  const attempt: Attempt = { form, digest, key, from: apart(req.socket.remoteAddress), fields: { ...fields } }, told = await asked<Told>(socket, '/take', attempt, wait);
  switch (told?.is) {
    // An address of its own: loading it again, or going back to it, sends nothing.
    case 'received': return { status: 303, page: '', to: `${RECEIVED}${told.receipt}` };
    case 'wrong': return { status: 422, page: page('Something needs correcting. Nothing was kept yet.', correct(path, key, attempt.fields, told.form)) };
    case 'other': return { status: 409, page: page('Something was already received from this page, and that stays. This is something else.', again(path, newKey(), attempt.fields, 'Send this as well')) };
    default: return { status: 503, page: page('We can’t confirm that this was received.', `<p>Nothing is lost here. What you wrote is below. Try again in a moment. It arrives once, however often you try.</p>${again(path, key, attempt.fields, 'Try again')}`) };
  }
}
async function received(receipt: string, socket: string | undefined, wait: number): Promise<Reply> {
  const taken = await asked<Taken | null>(socket, '/received', { receipt }, wait);
  if (taken === null) return { status: 404, page: page('There is nothing here.') };
  if (!taken) return { status: 503, page: page('This can’t be looked up just now.', '<p>If you were sent here after a form, it was received. You don’t need to send it again.</p>') };
  return { status: 200, page: page('We have received it.', `<p>Thank you. You don’t need to do anything else.</p><p>Received <time datetime="${taken.at}">${taken.at.slice(0, 16).replace('T', ' at ')} UTC</time>. Its number is <b>${taken.receipt.slice(0, 8).toUpperCase()}</b>.</p>`) };
}

/** Undefined when nobody answered, or not in time. It may have been kept all the same. */
async function asked<T>(socket: string | undefined, path: string, what: unknown, wait: number): Promise<T | undefined> {
  if (!socket) return undefined;
  try { const { status, text } = await post(socket, path, JSON.stringify(what), {}, wait); return status === 200 ? JSON.parse(text) as T : undefined; } catch { return undefined; }
}
const newKey = () => randomBytes(18).toString('base64url');
/**
 * Behind Docker or another program everyone seems to come from one address of this network, which says nothing about who it is. A home or an office with
 * the newer kind of address has the first half of it to itself and any number of second halves, so there that half counts.
 */
export function apart(address = ''): string | null {
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, '').toLowerCase();
  if (!plain || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cde])/.test(plain)) return null;
  if (!plain.includes(':')) return plain;
  const [head = '', tail] = plain.split('::').map(half => half.split(':').filter(Boolean)), all = tail ? [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return `${(all as string[]).slice(0, 4).join(':')}::/64`;
}

async function whole(req: IncomingMessage): Promise<string | null> {
  const parts: Buffer[] = []; let size = 0;
  // On past the limit, though nothing of that is kept: stopping there breaks the connection, and nobody would see why. But not for ever.
  for await (const part of req) { if ((size += part.length) <= LIMIT) parts.push(part); if (size > 20 * LIMIT) break; }
  return size > LIMIT ? null : Buffer.concat(parts).toString();
}

const safe = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const hidden = (name: string, value: string) => `<input type="hidden" name="${safe(name)}" value="${safe(value)}">`;
const STYLE = 'body{font:1rem/1.5 system-ui,sans-serif;max-width:38rem;margin:3rem auto;padding:0 1rem}h1{font-size:1.4rem}dt,label{font-weight:600;display:block;margin-top:1rem}dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}input:not([type=hidden]),textarea{font:inherit;width:100%;box-sizing:border-box;padding:.5rem}button{font:inherit;padding:.6rem 1.2rem;margin-top:1.5rem}.wrong{color:#a4260c;margin:.25rem 0 0}@media(prefers-color-scheme:dark){.wrong{color:#ff9d85}}';
const page = (words: string, more = '') => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${safe(words)}</title><style>${STYLE}</style><main><h1>${safe(words)}</h1>${more}</main></html>`;
/** The same once more, with what they wrote to read. */
const again = (path: string, key: string, fields: Fields, button: string) => `<form method="post" action="${safe(path)}">${hidden(KEY_FIELD, key)}${Object.entries(fields).map(([n, v]) => hidden(n, v)).join('')}<button>${button}</button></form><dl>${Object.entries(fields).filter(([, v]) => v).map(([n, v]) => `<dt>${safe(n)}</dt><dd>${safe(v)}</dd>`).join('')}</dl>`;
/** The form with what they wrote, and what to correct beside each field. What it doesn’t show goes along unseen. */
function correct(path: string, key: string, fields: Fields, form: Shown[]): string {
  const rows = form.map(({ name, label, long, wrong }, i) => {
    const about = wrong ? ` aria-invalid="true" aria-describedby="w${i}"${form.findIndex(f => f.wrong) === i ? ' autofocus' : ''}` : '', value = safe(fields[name] ?? '');
    return `<label for="f${i}">${safe(label)}</label>${long || value.includes('\n') ? `<textarea id="f${i}" name="${safe(name)}" rows="6"${about}>\n${value}</textarea>` : `<input id="f${i}" name="${safe(name)}" value="${value}"${about}>`}${wrong ? `<p class="wrong" id="w${i}">${safe(wrong)}</p>` : ''}`;
  });
  return `<form method="post" action="${safe(path)}">${hidden(KEY_FIELD, key)}${Object.entries(fields).filter(([n]) => !form.some(f => f.name === n)).map(([n, v]) => hidden(n, v)).join('')}${rows.join('')}<button>Send</button></form>`;
}
