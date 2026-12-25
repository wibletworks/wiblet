import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import { Damaged, Full, Missing, TooLarge, type FileStore } from '../../../internal/files/files.ts';
import { named, pour } from '../../../internal/files/send.ts';
import type { Host } from '../../../internal/persistence/gateway.ts';
import { usable } from './agents.ts';
import { DOCUMENT_REASONS, DOCUMENTS, kindOf, type DocumentKind, type DocumentReason } from './documents.ts';
import { visible } from './pictures.ts';

export const LIBRARY = '/api/documents';
/** Bytes, for one document and for all of an installation together. */
export interface Limits { each: number; all: number }
export const LIMITS: Limits = { each: 20_000_000, all: 2_000_000_000 };
/** Since when nothing needs a file, by its name. */
export type Unneeded = { [hash: string]: number };
/** Where the files are. Null if that can’t be used now, which stops nothing else. */
export interface Documents {
  store: FileStore | null;
  limits: Limits;
  /** Whether the folder is still there and still this installation’s. A disk can go away while Wiblet runs, and a new, empty folder would take its place. */
  ours?(): Promise<boolean>;
  unneeded?: { read(): Promise<Unneeded>; write(now: Unneeded): Promise<void> };
}

const sized = (n: number) => n >= 1e9 ? `${Number((n / 1e9).toFixed(1))} GB` : n >= 1e6 ? `${Number((n / 1e6).toFixed(1))} MB` : `${Math.ceil(n / 1000)} kB`;
type Reason = DocumentReason | 'empty' | 'name' | 'too-large' | 'all' | 'disk' | 'away';
const wordsOf = (reason: Reason, { each, all }: Limits): string => reason in DOCUMENT_REASONS ? DOCUMENT_REASONS[reason as DocumentReason] : {
  empty: 'This file is empty.',
  name: 'Give the document a name of 200 characters or fewer, on one line.',
  'too-large': `A document can take up ${sized(each)} at most. Many programs can save a PDF smaller, for example for the web.`,
  all: `All documents together can take up ${sized(all)}, and there is no room for this one. Remove some that nothing uses, or ask whoever runs Wiblet to allow more.`,
  disk: 'The computer that Wiblet runs on is nearly full, so nothing can be added. Tell whoever runs it.',
  away: 'The folder for documents can’t be used now. Tell whoever runs Wiblet. Everything else works.',
}[reason as Exclude<Reason, DocumentReason>];
/** One server per installation. Reserve the name before the rename, through
 * registration or removal. Uploads of other files still run independently. */
const adding = new Map<string, Promise<void>>();
async function reserve(hash: string) {
  const before = adding.get(hash);
  let done!: () => void;
  const turn = new Promise<void>(resolve => { done = resolve; });
  adding.set(hash, turn);
  await before;
  return () => { if (adding.get(hash) === turn) adding.delete(hash); done(); };
}
const STATUS: { [reason: string]: number } = { denied: 403, mismatch: 409, 'too-large': 413, all: 507, disk: 507, away: 503 };

/** The documents of one site, for one signed-in person. Who may do what is decided in the database, never here. */
export function documentsOf(host: Host, actor: string, site: string, { store, limits, ours }: Documents) {
  const one = async (id: string): Promise<{ label: string; type: DocumentKind; bytes: number; sha256: string } | null> => host.transact(async value => JSON.parse(await value('SELECT find_document($1, $2, $3)', [site, id, actor]) ?? 'null'));
  return {
    limits,
    list: (): Promise<object> => host.transact(async value => JSON.parse((await value('SELECT list_documents($1, $2)', [site, actor]))!)),
    /** Keeps what comes as a new document. The same request again gets the same one. */
    async add(from: AsyncIterable<Uint8Array>, given: unknown, operationId: unknown): Promise<{ id: string; label: string; type: DocumentKind; bytes: number } | Reason | 'denied' | 'mismatch' | 'operation'> {
      const label = typeof given === 'string' ? given.trim() : '';
      // Before anything is written to the disk.
      if (!await host.transact(async value => await value('SELECT may_add_document($1, $2)', [site, actor]) === 't')) return 'denied';
      if (label.length > 200 || !visible(label)) return 'name';
      if (!usable(operationId)) return 'operation';
      if (!store) return 'away';
      if (await ours?.() === false) return 'away';
      let release: (() => void) | undefined;
      try {
        let hash: string, size: number;
        try { ({ hash, size } = await store.put(from, limits.each, async key => { release = await reserve(key); })); }
        catch (error) { if (error instanceof TooLarge) return 'too-large'; if (error instanceof Full) return 'disk'; throw error; }
        const made = await this.know(store, hash, size, label, operationId as string);
        if (typeof made === 'string' && await host.transact(value => value("SELECT kept_files(ARRAY[$1]) = '{}'", [hash])) === 't') await store.remove(hash, 0);
        else if (typeof made !== 'string' && !await store.has(hash)) throw new Missing(`${hash} went while it was added`);
        return made;
      } finally { release?.(); }
    },
    /** Looks at a file that has arrived, and makes it a document. */
    async know(store: FileStore, hash: string, size: number, label: string, operationId: string): Promise<{ id: string; label: string; type: DocumentKind; bytes: number } | Reason | 'denied' | 'mismatch'> {
      const kind = !size ? 'empty' : await kindOf({ size, read: async (at, length) => {
        if (at >= size) return Buffer.alloc(0);
        const parts: Uint8Array[] = [];
        for await (const part of (await store.open(hash)).read(at, Math.min(size, at + length) - 1)) parts.push(part);
        return Buffer.concat(parts);
      } });
      if (!(kind in DOCUMENTS)) return kind as Reason;
      return host.transact(async value => {
        await value("SELECT set_config('transaction_timeout', '6s', true)", []);
        const said = await value('SELECT add_document($1, $2, $3, $4, $5, $6::bigint, $7, $8::bigint)', [site, actor, operationId, label, kind, String(size), hash, String(limits.all)]) ?? '';
        if (said === 'denied' || said === 'mismatch') return said;
        if (said === 'full') return 'all';
        const [, id] = /^(?:new|again) (\S+)$/.exec(said) ?? [];
        if (!id) throw new Error('add_document gave an unexpected reply');
        return { id, label, type: kind as DocumentKind, bytes: size };
      });
    },
    async rename(id: string, sent: unknown): Promise<object> {
      const { base, label, ...more } = Object(sent) as { [part: string]: unknown }, name = typeof label === 'string' ? label.trim() : null;
      if (Object.keys(more).length || !Number.isSafeInteger(base) || name === null || /[\0\p{Surrogate}]/u.test(name)) return { status: 'invalid' };
      if (!visible(name)) return { status: 'invalid', issues: { label: 'Give this a name.' } };
      return host.transact(async value => JSON.parse((await value('SELECT name_document($1, $2, $3, $4::bigint, $5)', [site, actor, id, String(base), name]))!));
    },
    /** Out of the library for good, if nothing uses it. Its bytes go later, once nothing has them any more: `sweep`. */
    remove: (id: string): Promise<object> => host.transact(async value => {
      await value("SELECT set_config('transaction_timeout', '6s', true)", []);
      return JSON.parse((await value('SELECT remove_document($1, $2, $3)', [site, actor, id]))!);
    }),
    /** Sends the file itself. False if there is none that this person may see. A PDF opens in the browser, and nothing else does. */
    async send(id: string, res: ServerResponse): Promise<boolean> {
      const found = await one(id);
      if (!found) return false;
      if (!store) throw new Missing('there is no folder for documents');
      const file = await store.open(found.sha256);
      if (file.size !== found.bytes) { await file.close(); throw new Damaged(`${found.sha256} has another size`); }
      res.writeHead(200, { 'content-type': DOCUMENTS[found.type].type, 'content-length': String(file.size), 'content-disposition': named(found.type === 'pdf' ? 'inline' : 'attachment', found.label, found.type),
        'cache-control': 'no-store', 'x-content-type-options': 'nosniff', // A program that shows a PDF in the browser may need more than a policy of nothing.
        'content-security-policy': `${found.type === 'pdf' ? '' : "default-src 'none'; sandbox; "}frame-ancestors 'none'`, 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin' });
      await pour(file.read(), res);
      return true;
    },
  };
}

export interface Asked { req: IncomingMessage; res: ServerResponse; path: string; query: URLSearchParams; json(): Promise<unknown>; /** Lets this request take so many milliseconds from now, or as long as any other. */ allow(time?: number): void }
/** Answers the list, a new document, a corrected name, a removal and the file itself. Null for any other address, and `sent` where the answer has gone out. */
export async function askDocuments(documents: ReturnType<typeof documentsOf>, { req, res, path, query, json, allow }: Asked): Promise<{ status: number; answer: unknown } | 'sent' | null> {
  const [, id, part] = /^\/api\/documents(?:\/([\w-]{1,100})(?:\/(file|remove))?)?$/.exec(path) ?? [], get = req.method === 'GET';
  if (!get && req.method !== 'POST') return null;
  if (path === LIBRARY && get) return { status: 200, answer: { ...await documents.list(), limits: documents.limits } };
  if (path === LIBRARY) {
    // Time to arrive only once it is wanted, and as much as its size needs. The rest of a refused one has the time of any request.
    const says = Number(req.headers['content-length']), made = says > documents.limits.each ? 'too-large' : await documents.add(whole(req, () => allow(slowest(says || documents.limits.each))), query.get('name'), query.get('operationId'));
    if (typeof made !== 'string') return { status: 201, answer: made };
    allow(); req.resume(); // A browser that is still sending hears the answer, and not a broken connection.
    return { status: STATUS[made] ?? 422, answer: { error: made, ...(made === 'denied' || made === 'mismatch' || made === 'operation' ? {} : { message: wordsOf(made, documents.limits) }) } };
  }
  if (!id) return null;
  if (part === 'file') try { return get && await documents.send(id, res) ? 'sent' : null; } catch (error) {
    if (res.headersSent || !(error instanceof Missing || error instanceof Damaged)) throw error;
    console.error(`A document can’t be opened: ${error.message}`);
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end('This document can’t be opened now. Its file is missing or damaged. Tell whoever runs Wiblet.');
    return 'sent';
  }
  if (get) return null;
  return { status: 200, answer: part === 'remove' ? (await json(), await documents.remove(id)) : await documents.rename(id, await json()) };
}
/** Leaves the rest of the request there when whoever reads it stops, so that it can still be answered. */
const whole = (req: IncomingMessage, begins: () => void): AsyncIterable<Buffer> => ({ [Symbol.asyncIterator]: () => { begins(); return req.iterator({ destroyOnReturn: false }) as AsyncIterator<Buffer>; } });
/** What every request has, and what a file has that comes at 50 kB a second. The admin waits as long. */
export const USUAL = 15_000, slowest = (bytes: number) => Math.max(USUAL, bytes / 50);

const DAY = 86_400_000, WEEK = 7 * DAY;
/**
 * Takes away the files that nothing has needed for a week, and says how many. The week begins when this first finds that, and is written down beside them:
 * after an earlier copy of the database was put back, everything added since looks unneeded, and the right one may still come. A file that someone is
 * adding now is a day too young for all this.
 */
export async function sweep(pool: Pick<Pool, 'query'>, { store, ours, unneeded }: Documents, clock = Date.now): Promise<number> {
  if (!store || !unneeded || await ours?.() === false) return 0;
  const before = await unneeded.read(), now: Unneeded = {};
  let gone = 0, some: string[] = [];
  const ask = async () => {
    // The files as they are now, and only then what they are for.
    const { rows: [{ kept }] } = await pool.query('SELECT array_to_json(drafts.kept_files($1::text[]))::text AS kept', [some]), stay = new Set<string>(JSON.parse(kept));
    for (const hash of some) if (!stay.has(hash)) {
      const since = Math.min(before[hash] ?? clock(), clock());
      if (clock() - since < WEEK) now[hash] = since;
      else {
        const release = await reserve(hash);
        try { if (await store.remove(hash, DAY)) gone++; } finally { release(); }
      }
    }
    some = [];
  };
  for await (const { hash, at } of store.list()) if (Date.now() - at.getTime() >= DAY && some.push(hash) >= 500) await ask();
  if (some.length) await ask();
  await unneeded.write(now);
  return gone;
}
/** Clears what a crash left, sweeps now and once a day. What goes wrong is said and tried again. */
export function keepDocuments(pool: Pick<Pool, 'query'>, documents: Documents) {
  let turn: Promise<void> = Promise.resolve();
  const run = () => { turn = turn.then(async () => { if (await documents.ours?.() === false) return; await documents.store?.clear(); await sweep(pool, documents); }).catch(error => { console.error(`Files that nothing needs any more couldn’t be removed (${String(error?.code ?? error?.name).slice(0, 40)}). They are tried again tomorrow.`); }); };
  const timer = setInterval(run, DAY).unref();
  run();
  return { async stop() { clearInterval(timer); await turn; } };
}
