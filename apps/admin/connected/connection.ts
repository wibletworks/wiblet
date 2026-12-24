import type { Choice, ChoicesGateway, ChoicesResult, Draft, DraftGateway, ReadResult, RecordSchema, RecoveryStore, SaveResult } from '../src/contracts.ts';

/** The admin’s same-origin server. Identity travels only in its cookie: no request names a person or a site. */
export interface Person { id: string; name: string; email: string }
export type Send = (path: string, init?: RequestInit) => Promise<Response>;
/** What clearing this browser’s kept work found. */
export type Cleared = 'none' | 'cleared' | 'failed';
/** `expired`: the server no longer knows us. `changed`: this browser is now signed in as someone else. */
export type Ending = 'expired' | 'changed';

const KEPT = 'wiblet:draft:';
/** Which requests are still unanswered. Only their IDs, so clearing them loses no work. */
const ASKED = 'wiblet:asked:';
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

export type Ownership = { claimed: true } | { claimed: false; /** Prints a code, on the computer Wiblet runs on. */ command: string };
/** Whether an installation has an owner. Rejects when we can’t tell. */
export async function ownership(send: Send = web): Promise<Ownership> {
  const r = await send('/api/setup', options()), said: unknown = r.ok ? await r.json() : null;
  if (plain(said) && said.claimed === true) return { claimed: true };
  if (plain(said) && said.claimed === false && typeof said.command === 'string') return { claimed: false, command: said.command };
  throw new Error(`Setup answered ${r.status}`);
}
export type Claimed = 'claimed' | 'closed' | 'code' | 'name' | 'email' | 'password' | 'unknown';
/** Asks once. After `unknown` it may have an owner. */
export async function claim(given: { code: string; name: string; email: string; password: string }, send: Send = web): Promise<Claimed> {
  try {
    const r = await send('/api/claim', options(given)), said: unknown = await r.json();
    if (r.status === 201) return 'claimed';
    const why = plain(said) ? said.error : undefined;
    return why === 'closed' || why === 'code' || why === 'name' || why === 'email' || why === 'password' ? why : 'unknown';
  } catch { return 'unknown'; }
}

/** False means this browser may still be signed in. */
export async function signOut(send: Send = web): Promise<boolean> {
  try { return (await send('/api/auth/sign-out', options({}))).ok; } catch { return false; }
}

const keptUnder = (storage: Storage, prefix: string) => Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k): k is string => !!k?.startsWith(prefix));
/** Remove kept drafts, all of them or all but one person’s. */
export function forget(storage: Storage, except?: string): Cleared {
  try {
    const keys = keptUnder(storage, KEPT).filter(k => !(except && k.startsWith(`${KEPT}${except}:`)));
    const asked = keptUnder(storage, ASKED).filter(k => !(except && k.startsWith(`${ASKED}${except}:`)));
    for (const k of [...keys, ...asked]) storage.removeItem(k);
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

/** Pictures come in the answer itself. An address would let a list make this browser fetch from anywhere. */
const isChoice = (v: unknown): v is Choice => plain(v) && typeof v.value === 'string' && !!v.value && typeof v.label === 'string' && !!v.label
  && (v.src === undefined || (typeof v.src === 'string' && v.src.startsWith('data:image/')));
function choicesResult(v: unknown): ChoicesResult {
  if (plain(v) && v.status === 'denied') return { status: 'denied' };
  if (plain(v) && v.status === 'ok' && Array.isArray(v.choices) && v.choices.every(isChoice) && new Set(v.choices.map(c => c.value)).size === v.choices.length)
    return { status: 'ok', choices: v.choices.map(({ value, label, src }) => ({ value, label, ...(src === undefined ? {} : { src }) })) };
  throw new Error('Unexpected choices answer');
}

/** One exhibition in the list. The ID never changes; the title can, and need not be unique. */
export interface Entry { id: string; title: string }
/** `unknown`: it may exist. Repeating the same title with the same operation ID can’t make a second one. */
export type Created = { status: 'created'; entry: Entry } | { status: 'refused' | 'denied' | 'unknown' };

/** An ID becomes part of an address, so anything else is not one. */
const isEntry = (v: unknown): v is { id: string; title: string } => plain(v) && typeof v.id === 'string' && /^[\w-]{1,100}$/.test(v.id) && typeof v.title === 'string';

/** What an installation holds. */
export interface Installation {
  owner: boolean;
  site: { id: string; name: string; digest: string; schema: RecordSchema } | null;
  /** Only for the owner: how many exhibitions there are, who can open them or not, and the plugins. */
  exhibitions?: number;
  plugins?: { id: string; name: string; version: string }[];
  /** What the operator types before a command. */
  tool: string;
}

/** One session of someone’s that began, or that ended before its time. `person.name` is absent once they aren’t here. */
export interface SignIn { id: number; at: string; what: 'signed-in' | 'signed-out' | 'ended' | 'removed'; person: { id: string; name?: string } }
export type SignIns = { status: 'ok'; signIns: SignIn[]; more: boolean } | { status: 'denied' };
const isSignIn = (v: unknown): v is SignIn => plain(v) && Number.isInteger(v.id) && typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at)) && ['signed-in', 'signed-out', 'ended', 'removed'].includes(String(v.what))
  && plain(v.person) && typeof v.person.id === 'string' && ['string', 'undefined'].includes(typeof v.person.name);

export interface Connection {
  /** Rejects when we can’t tell, and on a server that isn’t an installation. */
  installation(): Promise<Installation>;
  /** The newest first, or those before one. Rejects when we can’t tell. */
  signIns(before?: number): Promise<SignIns>;
  /** Null when the server has no list, only its one draft. Rejects when we can’t tell. */
  entries(): Promise<Entry[] | null>;
  /**
   * Asks once. Only `created` means it exists. After `unknown`, ask with the same title and operation ID. A repeat
   * that is `denied` says nothing about the first one.
   */
  create(title: string, operationId: string): Promise<Created>;
  /** One entry’s draft, or with null the server’s one draft. The admin calls it `recordId`. */
  open(entry: string | null, recordId: string): { gateway: DraftGateway; recovery: RecoveryStore; choices: ChoicesGateway };
  /** One other request as this person, such as about a release. Rejects on anything but a 2xx answer, so what it asked for may still have happened. */
  request(path: string, body: unknown): Promise<unknown>;
  /** Where this tab keeps the IDs of one kind of request. They go when this person signs out. */
  keep(name: string): RecoveryStore;
  /** Whether unsent work in any entry is kept in this tab. */
  hasKept(): boolean;
  /** Stop everything, ignore answers still on their way and clear kept work. */
  leave(): Cleared;
}

/** One person’s connection. It ends once, and then sends, keeps and returns nothing. */
export function connect(o: { person: Person; onEnd(why: Ending, left: Cleared): void; send?: Send; storage?: Storage }): Connection {
  const send = o.send ?? web, storage = o.storage ?? sessionStorage;
  const mine = `${KEPT}${o.person.id}:`;
  const stop = new AbortController();
  forget(storage, o.person.id);
  /** Fields that have had an answer about choices. For them a 404 is a fault, not a server without a list. */
  const hasList = new Set<string>();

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
  const ask = async (path: string, body?: unknown): Promise<{ status: number; said: unknown }> => {
    live();
    const r = await send(path, options(body, signal()));
    live();
    if (r.status === 401) end('expired');
    const said: unknown = r.ok ? await r.json() : undefined;
    live();
    return { status: r.status, said };
  };
  const answered = async (path: string, body?: unknown): Promise<unknown> => {
    const { status, said } = await ask(path, body);
    if (said === undefined) throw Object.assign(new Error(`${path} answered ${status}`), { status });
    return said;
  };

  return {
    leave,
    hasKept: () => { try { return keptUnder(storage, mine).length > 0; } catch { return false; } },
    async installation() {
      const said = await answered('/api/installation');
      await stillUs();
      const site = plain(said) ? said.site : undefined;
      if (plain(said) && typeof said.owner === 'boolean' && typeof said.tool === 'string' && (!said.owner || (Number.isInteger(said.exhibitions) && Array.isArray(said.plugins)))
        && (site === null || (plain(site) && ['id', 'name', 'digest'].every(k => typeof site[k] === 'string') && plain(site.schema)))) return said as unknown as Installation;
      throw new Error('Unexpected installation answer');
    },
    async signIns(before) {
      const said = await answered(`/api/sign-ins${before === undefined ? '' : `?before=${before}`}`);
      await stillUs();
      if (plain(said) && said.status === 'denied') return { status: 'denied' };
      if (!plain(said) || said.status !== 'ok' || typeof said.more !== 'boolean' || !Array.isArray(said.signIns) || !said.signIns.every(isSignIn)) throw new Error('Unexpected sign-in list');
      return { status: 'ok', signIns: said.signIns, more: said.more };
    },
    async entries() {
      const { status, said } = await ask('/api/exhibitions');
      await stillUs();
      if (status === 404) return null;
      const list = plain(said) ? said.entries : undefined;
      if (!Array.isArray(list) || !list.every(isEntry) || new Set(list.map(e => e.id)).size !== list.length) throw new Error('Unexpected list answer');
      return list.map(({ id, title }) => ({ id, title }));
    },
    async create(title, operationId) {
      live();
      try {
        await stillUs();
        const { status, said } = await ask('/api/exhibitions', { title, operationId });
        if (isEntry(said)) return { status: 'created', entry: { id: said.id, title: said.title } };
        return { status: [400, 409, 422].includes(status) ? 'refused' : status === 403 ? 'denied' : 'unknown' };
      } catch { live(); return { status: 'unknown' }; }
    },
    async request(path, body) {
      live();
      await stillUs(); // Before, so nothing is done in someone else’s name.
      const said = await answered(path, body);
      await stillUs(); // After, so an answer meant for someone else is never shown.
      return said;
    },
    keep(name) {
      const key = (id: string) => `${ASKED}${o.person.id}:${name}:${id}`;
      return {
        load: id => stop.signal.aborted ? null : storage.getItem(key(id)),
        store: (id, value) => { if (!stop.signal.aborted) storage.setItem(key(id), value); },
        clear: id => { if (!stop.signal.aborted) storage.removeItem(key(id)); },
      };
    },
    open(entry, recordId) {
      const path = entry === null ? '/api/draft' : `/api/exhibitions/${encodeURIComponent(entry)}/draft`;
      const here = `${mine}${entry ?? ''}:`;
      /** What the server calls this draft. */
      let name: string | null = null;
      const key = (id: string) => `${here}${name}:${id}`;
      return {
        gateway: {
          async read() {
            const result = readResult(await answered(path));
            await stillUs(); // After, so an answer meant for someone else is never shown.
            if (result.status !== 'ok') return result;
            if (name !== null && result.draft.draftId !== name) throw new Error('The server answered with another draft');
            name = result.draft.draftId;
            return { status: 'ok', draft: { ...result.draft, draftId: recordId } };
          },
          async save(request) {
            live();
            if (name === null) throw new Error('Read the draft first');
            await stillUs(); // Before, so nothing is saved in someone else’s name.
            return saveResult(await answered(path, { ...request, draftId: name }));
          },
        },
        choices: {
          async read(fieldId) {
            live();
            if (entry === null) return { status: 'unlisted' };
            const { status, said } = await ask(`/api/exhibitions/${encodeURIComponent(entry)}/choices/${encodeURIComponent(fieldId)}`);
            await stillUs();
            if (status === 404 && !hasList.has(fieldId)) return { status: 'unlisted' };
            const result = choicesResult(said);
            hasList.add(fieldId);
            return result;
          },
        },
        recovery: {
          load: id => stop.signal.aborted || name === null ? null : storage.getItem(key(id)),
          store: (id, value) => { if (!stop.signal.aborted && name !== null) storage.setItem(key(id), value); },
          // Access can end before we learn the draft’s name, so clear all that is kept for this entry, and only this one.
          clear: () => { for (const k of keptUnder(storage, here)) storage.removeItem(k); },
        },
      };
    },
  };
}
