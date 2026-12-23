import type { Draft, DraftGateway, ReadResult, RecoveryStore, SaveResult } from '../src/contracts.ts';

/** The admin’s same-origin server. Identity travels only in its cookie: no request names a person or a site. */
export interface Person { id: string; name: string; email: string }
export type Send = (path: string, init?: RequestInit) => Promise<Response>;
/** What clearing this browser’s kept work found. */
export type Cleared = 'none' | 'cleared' | 'failed';
/** `expired`: the server no longer knows us. `changed`: this browser is now signed in as someone else. */
export type Ending = 'expired' | 'changed';

const KEPT = 'wiblet:draft:';
const WAIT = 8000;
const web: Send = (path, init) => fetch(path, init);
const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const options = (body?: unknown, signal: AbortSignal = AbortSignal.timeout(WAIT)): RequestInit => ({
  credentials: 'same-origin', cache: 'no-store', signal,
  ...(body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
});

/** Null means nobody is signed in. Rejects when we can’t tell. */
export async function whoIsHere(send: Send = web, signal?: AbortSignal): Promise<Person | null> {
  const r = await send('/api/auth/get-session', options(undefined, signal));
  if (r.status === 401) return null;
  if (!r.ok) throw new Error(`Session answered ${r.status}`);
  const said: unknown = await r.json();
  if (said === null) return null;
  const user = plain(said) ? said.user : undefined;
  if (!plain(user) || typeof user.id !== 'string' || !user.id) throw new Error('Unexpected session answer');
  return { id: user.id, name: String(user.name ?? ''), email: String(user.email ?? '') };
}

export async function signIn(email: string, password: string, send: Send = web): Promise<'in' | 'refused' | 'wait' | 'unknown'> {
  try {
    const { ok, status } = await send('/api/auth/sign-in/email', options({ email, password }));
    return ok ? 'in' : status === 429 ? 'wait' : [400, 401, 422].includes(status) ? 'refused' : 'unknown';
  } catch { return 'unknown'; }
}

/** False means this browser may still be signed in. */
export async function signOut(send: Send = web): Promise<boolean> {
  try { return (await send('/api/auth/sign-out', options({}))).ok; } catch { return false; }
}

/** Remove kept drafts, all of them or all but one person’s. */
export function forget(storage: Storage, except?: string): Cleared {
  try {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k): k is string => !!k?.startsWith(KEPT) && !(except && k.startsWith(`${KEPT}${except}:`)));
    for (const k of keys) storage.removeItem(k);
    return keys.length ? 'cleared' : 'none';
  } catch { return 'failed'; }
}

function readResult(v: unknown): ReadResult {
  if (plain(v)) {
    if (v.status === 'missing' || v.status === 'denied') return { status: v.status };
    const d = v.draft;
    if (v.status === 'ok' && plain(d) && typeof d.draftId === 'string' && Number.isInteger(d.revision) && plain(d.body) && (d.readOnly === undefined || Array.isArray(d.readOnly))) return { status: 'ok', draft: d as unknown as Draft };
  }
  throw new Error('Unexpected draft answer');
}
function saveResult(v: unknown): SaveResult {
  if (plain(v) && (v.status === 'saved' ? Number.isInteger(v.revision) : ['stale', 'mismatch', 'invalid', 'missing', 'denied'].includes(String(v.status)))) return v as SaveResult;
  throw new Error('Unexpected save answer');
}

export interface Connection {
  gateway: DraftGateway;
  recovery: RecoveryStore;
  /** Stop everything, ignore answers still on their way and clear kept work. */
  leave(): Cleared;
}

/** One person’s connection. It ends once, and then sends, keeps and returns nothing. */
export function connect(o: { person: Person; recordId: string; onEnd(why: Ending, left: Cleared): void; send?: Send; storage?: Storage }): Connection {
  const send = o.send ?? web, storage = o.storage ?? sessionStorage;
  const stop = new AbortController();
  /** What the server calls this draft. The admin calls it by its record. */
  let name: string | null = null;
  forget(storage, o.person.id);

  const leave = () => { stop.abort(); return forget(storage); };
  const end = (why: Ending): never => {
    if (!stop.signal.aborted) o.onEnd(why, leave());
    throw new Error('This connection has ended');
  };
  const live = () => stop.signal.throwIfAborted();
  const signal = () => AbortSignal.any([stop.signal, AbortSignal.timeout(WAIT)]);
  /** Another tab can change who the cookie belongs to. */
  const stillUs = async () => {
    const now = await whoIsHere(send, signal());
    live();
    if (now?.id !== o.person.id) end(now ? 'changed' : 'expired');
  };
  const ask = async (body?: unknown): Promise<unknown> => {
    live();
    const r = await send('/api/draft', options(body, signal()));
    live();
    if (r.status === 401) end('expired');
    if (!r.ok) throw new Error(`Draft answered ${r.status}`);
    const said: unknown = await r.json();
    live();
    return said;
  };
  const key = (id: string) => `${KEPT}${o.person.id}:${name}:${id}`;

  return {
    leave,
    gateway: {
      async read() {
        const result = readResult(await ask());
        await stillUs(); // After, so an answer meant for someone else is never shown.
        if (result.status !== 'ok') return result;
        if (name !== null && result.draft.draftId !== name) throw new Error('The server answered with another draft');
        name = result.draft.draftId;
        return { status: 'ok', draft: { ...result.draft, draftId: o.recordId } };
      },
      async save(request) {
        live();
        if (name === null) throw new Error('Read the draft first');
        await stillUs(); // Before, so nothing is saved in someone else’s name.
        return saveResult(await ask({ ...request, draftId: name }));
      },
    },
    recovery: {
      load: id => stop.signal.aborted || name === null ? null : storage.getItem(key(id)),
      store: (id, value) => { if (!stop.signal.aborted && name !== null) storage.setItem(key(id), value); },
      // Access can end before we learn the draft’s name, so clear all this person keeps here.
      clear: () => { if (forget(storage) === 'failed') throw new Error('The browser kept its copy'); },
    },
  };
}
