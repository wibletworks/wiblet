import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { already, flush, keep, readPolicy, receiptsIn, waiting, type Fields, type Receipt, type Step } from '../../../internal/publishing/receipts.ts';

// Takes what is sent to a stage, and keeps it before it answers. No database, no management, no drafts and nothing of what is published.

export const STAGES = { dev: 'Development', test: 'Test site', production: 'Production' } as const;
export type Stage = keyof typeof STAGES;
const LIMIT = 16_000, MOST_FIELDS = 20, LONGEST = 5_000;
const FORM = /^[a-z][a-z0-9-]{0,60}$/, KEY = /^[\w-]{4,100}$/;
const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };

/** `says` is for a person. After a `503` it is never sure that nothing was kept, so the same is sent again with the same key. */
class Refused extends Error {
  status: number; error: string;
  constructor(status: number, error: string, says: string) { super(says); this.status = status; this.error = error; }
}
interface Options { now?: () => number; at?: (step: Step) => Promise<void> | void }

/** One stage. The port decides which, and nothing in a request does. */
export async function takeFor(root: string, stage: Stage, port: number, { now = Date.now, at = () => {} }: Options = {}) {
  const folder = resolve(root, stage), receipts = receiptsIn(folder);
  const made = await fs.mkdir(receipts, { recursive: true, mode: 0o700 }), tops = [resolve(root), ...(made ? [made] : [])].map(f => dirname(f)), top = tops.sort((a, b) => a.length - b.length)[0]!;
  // The names of the folders have to be on disk too, or everything in them could go with one.
  for (let dir = receipts; ; dir = dirname(dir)) { await flush(dir); if (dir === top) break; }
  // Halves that nobody was told of. One that is being written now is younger than this.
  for (const f of await fs.readdir(receipts)) if (f.endsWith('.new') && Date.now() - (await fs.stat(join(receipts, f)).catch(() => null))?.mtimeMs! > 60_000) await fs.unlink(join(receipts, f)).catch(() => {});

  let origin = '', writing = 0, seen = { renewed: '', since: 0, age: 0 };
  /** How old a policy is. If the clock is put back meanwhile, the time that went by since it was first read still counts. */
  const ageOf = (renewed: string) => {
    const by = now() - Date.parse(renewed);
    if (seen.renewed !== renewed) seen = { renewed, since: performance.now(), age: by };
    return seen.age < 0 ? by : Math.max(by, seen.age + performance.now() - seen.since);
  };
  const server = createServer((req, res) => {
    const send = (status: number, value: object, more = {}) => { res.writeHead(status, { ...HEADERS, ...more }).end(JSON.stringify(value)); };
    take(req).then(({ receipt, status }) => send(status, { status: 'kept', receipt: receipt.id, at: receipt.at }), error => {
      if (error instanceof Refused) return send(error.status, { error: error.error, says: error.message }, error.status === 405 ? { allow: 'POST' } : {});
      if (req.destroyed && !req.complete) return; // They hung up before all of it was here.
      // Name the failure only, never what was sent.
      console.error(`${STAGES[stage]}: ${String(error?.code ?? error?.message).slice(0, 80)}`);
      send(503, { error: 'storage', says: 'This couldn’t be kept safely, so it isn’t confirmed. Send the same again later.' });
    });
  });

  async function take(req: IncomingMessage): Promise<{ receipt: Receipt; status: number }> {
    const { method, headers, url } = req;
    if (`http://${headers.host}` !== origin) throw new Refused(403, 'wrong-host', 'Wrong address.');
    if (headers.origin !== undefined && headers.origin !== origin) throw new Refused(403, 'wrong-origin', 'No page may send this.');
    if (url !== '/submissions') throw url!.split('?', 1)[0] === '/submissions' ? new Refused(400, 'query', 'Nothing may follow the address.') : new Refused(404, 'not-found', 'There is nothing here.');
    if (method !== 'POST') throw new Refused(405, 'only-post', 'This only takes submissions.');
    if (headers['content-type']?.split(';')[0]!.trim().toLowerCase() !== 'application/json') throw new Refused(415, 'json-only', 'Send JSON.');
    const sent = shaped(await body(req), Object.keys(headers));

    // Before anything that may have ended. What was confirmed stays confirmed.
    const had = await already(folder, stage, sent);
    if (had !== null) return { receipt: same(had), status: 200 };

    const policy = await readPolicy(folder, stage), age = policy ? ageOf(policy.renewed) : NaN;
    // One from the future has a wrong clock behind it, and would never end.
    if (!policy || !(age >= 0)) throw new Refused(503, 'closed', 'Nothing can be sent just now. Send the same again later.');
    const rule = Object.hasOwn(policy.forms, sent.form) ? policy.forms[sent.form]! : undefined;
    if (!rule) throw new Refused(403, 'form', 'This form isn’t open.');
    if (age > policy.fresh * 1000 && age > (rule.offline ?? 0) * 1000) throw new Refused(503, 'closed', 'This form takes nothing just now. Send the same again later.');
    if (Object.keys(sent.fields).some(name => !rule.fields.includes(name))) throw new Refused(422, 'fields', 'This form has no such field.');

    writing++;
    try {
      const there = (await waiting(folder)).length;
      if (there + writing > policy.most) throw new Refused(503, 'full', 'Too much is waiting to be looked at. Send the same again later.');
      const receipt: Receipt = { format: 1, id: randomUUID(), stage, ...sent, at: new Date(now()).toISOString(), todo: ['notify'], policy: policy.renewed };
      const kept = same(await keep(folder, receipt, at));
      return { receipt: kept, status: kept.id === receipt.id ? 201 : 200 };
    } finally { writing--; }
  }

  // So a policy’s time is counted from when it came, not from the first submission after that.
  const watch = setInterval(() => { void readPolicy(folder, stage).then(policy => policy && ageOf(policy.renewed)); }, 5_000).unref();
  server.requestTimeout = 10_000; server.maxConnections = 200;
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { stage, origin, stop: () => new Promise<void>(done => { clearInterval(watch); server.close(() => done()); server.closeIdleConnections(); }) };
}

function same(kept: Receipt | false): Receipt {
  if (!kept) throw new Refused(409, 'other-words', 'Something else was sent with this key already, and that stays. Use a new key.');
  return kept;
}

/** Exactly a form, a key and named texts. */
function shaped(text: string, headers: string[]): Pick<Receipt, 'form' | 'key' | 'fields'> {
  let sent: Record<string, unknown>;
  try { sent = Object(JSON.parse(text)); } catch { throw new Refused(400, 'not-json', 'That isn’t JSON.'); }
  if (Object.hasOwn(sent, 'stage') || headers.some(h => h.includes('stage'))) throw new Refused(422, 'stage', 'The address decides the stage. Leave it out.');
  const { form, key, fields } = sent, named = Object.entries(Object(fields));
  if (Object.keys(sent).length !== 3 || typeof form !== 'string' || !FORM.test(form) || typeof key !== 'string' || !KEY.test(key) || typeof fields !== 'object' || Array.isArray(fields)
    || !named.length || named.length > MOST_FIELDS || named.some(([, v]) => typeof v !== 'string' || v.length > LONGEST)) throw new Refused(422, 'shape', 'Send a form, a key and its fields, each a text.');
  return { form, key, fields: fields as Fields };
}

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []; let size = 0;
  // To the end, but nothing past the limit is kept. Stopping early breaks the connection, and a refusal would look like no answer.
  for await (const chunk of req) if ((size += chunk.length) <= LIMIT) chunks.push(chunk);
  if (size > LIMIT) throw new Refused(413, 'too-large', 'That is too long.');
  // Anything else would be changed on the way, and two different ones could become the same.
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks)); } catch { throw new Refused(400, 'not-json', 'That isn’t JSON.'); }
}

if (import.meta.main) {
  // The same folder as `wiblet start` looks in, which this program must not import.
  const root = process.argv[2] ?? fileURLToPath(new URL('../../../.wiblet-local/installation/intake/', import.meta.url)), first = Number(process.env.INTAKE_PORT ?? 4325);
  if (!Number.isInteger(first) || first < 0 || first > 65_533) { console.error('INTAKE_PORT has to be the first of three port numbers.'); process.exit(1); }
  const running = [];
  for (const [n, stage] of (Object.keys(STAGES) as Stage[]).entries()) running.push(await takeFor(root, stage, first && first + n));
  console.log(`Takes submissions for\n${running.map(r => `  ${STAGES[r.stage]}: ${r.origin}/submissions`).join('\n')}\nKept in ${resolve(root)}\nWiblet has to run and say which forms are open. If it stops, only low-risk ones stay open, for a short time. Stop this with Ctrl+C.`);
}
