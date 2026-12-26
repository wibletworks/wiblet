import type { Body, Choice, ChoicesGateway, ChoicesResult, Draft, DraftGateway, DrawnCollection, DrawnField, Field, Option, PageTemplate, ReadResult, RecoveryStore, SaveResult } from '../src/contracts.ts';
import type { Part } from '../src/site.ts';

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
/** The server’s first addresses, from when a site had one collection. An entry of any collection has its draft there too. */
const AT = '/api/exhibitions/';
const listOf = (collection?: string) => collection === undefined ? '/api/exhibitions' : `/api/collections/${encodeURIComponent(collection)}/entries`;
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

export async function signIn(email: string, password: string, send: Send = web, authenticator = ''): Promise<'in' | 'refused' | 'wait' | 'unknown'> {
  try {
    if (authenticator !== '' && !/^[0-9]{6}$/.test(authenticator)) return 'refused';
    const credentials = authenticator ? { email, password, authenticator } : { email, password };
    const { ok, status } = await send('/api/auth/sign-in/email', options(credentials));
    return ok ? 'in' : status === 429 ? 'wait' : [400, 401, 422].includes(status) ? 'refused' : 'unknown';
  } catch { return 'unknown'; }
}

/** `installation` is its name, to compare with what the operator’s command says. */
export type Ownership = ({ claimed: true } | { claimed: false; /** Prints a code, on the computer Wiblet runs on. */ command: string }) & { installation?: string };
/** Whether an installation has an owner. Rejects when we can’t tell. */
export async function ownership(send: Send = web): Promise<Ownership> {
  const r = await send('/api/setup', options()), said: unknown = r.ok ? await r.json() : null;
  const which = plain(said) && typeof said.installation === 'string' ? { installation: said.installation } : {};
  if (plain(said) && said.claimed === true) return { claimed: true, ...which };
  if (plain(said) && said.claimed === false && typeof said.command === 'string') return { claimed: false, command: said.command, ...which };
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
  && (v.src === undefined || (typeof v.src === 'string' && v.src.startsWith('data:image/'))) && (v.about === undefined || typeof v.about === 'string');
function choicesResult(v: unknown): ChoicesResult {
  if (plain(v) && v.status === 'denied') return { status: 'denied' };
  if (plain(v) && v.status === 'ok' && Array.isArray(v.choices) && v.choices.every(isChoice) && new Set(v.choices.map(c => c.value)).size === v.choices.length)
    return { status: 'ok', choices: v.choices.map(({ value, label, src, about }) => ({ value, label, ...(src === undefined ? {} : { src }), ...(about === undefined ? {} : { about }) })) };
  throw new Error('Unexpected choices answer');
}

/** One entry in a collection’s list. The ID never changes; the title can, and need not be unique. */
export interface Entry { id: string; title: string }
/** `unknown`: it may exist. Repeating the same title with the same operation ID can’t make a second one. */
export type Created = { status: 'created'; entry: Entry } | { status: 'denied' | 'unknown'; about?: undefined }
  /** `about` says what wasn’t accepted, when it wasn’t the title: the address, which another page may have, or something else it was to begin with. */
  | { status: 'refused'; about?: 'address' | 'values' };

/** When an entry last changed in something this person may read. `by` and `agent` are left out unless they may know who did it. With `agent`, that agent did it for them. */
export interface LastChange { at: string; by?: string; mine?: true; agent?: string }
const isLast = (v: unknown): v is LastChange => plain(v) && typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at)) && ['string', 'undefined'].includes(typeof v.by) && ['string', 'undefined'].includes(typeof v.agent) && (v.mine === undefined || v.mine === true);

/** An ID becomes part of an address, so anything else is not one. */
const isEntry = (v: unknown): v is { id: string; title: string } => plain(v) && typeof v.id === 'string' && /^[\w-]{1,100}$/.test(v.id) && typeof v.title === 'string';

/** A field as the server describes it. What a choice or an image may hold is asked for each entry. */
export interface CollectionField {
  id: string; label: string; type: Field['type']; help?: string; display?: 'title'; notBefore?: string;
  /** The collection it links to, if this person can see that. */
  target?: string;
  /** What an `option` can be. */
  of?: Option[];
  /** Only for someone who may change it: whether the site’s project or an owner made it, and whether everyone with the entry’s name gets it. */
  owner?: 'project' | 'site'; shared?: boolean;
}
/** A kind of entry on this site, such as Exhibition or Artist, with the fields this person has a use for. */
export interface Collection {
  id: string; label: string; plural: string;
  /** The one the site’s project brought, whose entries have pages. */
  main?: true;
  /** Only for that one: the project says nothing of entries, so nobody hears of it while there are none, and nobody can make the first. */
  unused?: true;
  /** It is one of the parts every site can have, such as its pages. */
  part?: Part;
  /** Only for pages: the designs one can have. */
  templates?: PageTemplate[];
  /** Only for menus: the entries that the page design has a place for. One it had before can still be here. */
  menus?: string[];
  /** Left out when this person may not see what an entry is called. */
  nameField?: string;
  /** Of one with `unused` it still says whether someone makes entries here, as that decides on pictures too. */
  mayAdd: boolean;
  fields: CollectionField[];
  /** What the site’s pages show of it, for one that an owner made. The site’s own code says it, and not the server: `drawnOn` puts it here. */
  drawn?: DrawnCollection;
  /** The rest is only for someone who may change it. `ready` lists fields the page design can show once they exist. */
  owner?: 'project' | 'site'; revision?: number; seenBy?: 'everyone' | 'owners'; keptBy?: 'creators' | 'owners'; ready?: { id: string; label: string; type: Field['type'] }[];
  /** Its fields that an owner put away. */
  away?: AwayField[];
  /** Only for one that is put away: since when, and how many entries it has. */
  at?: string; entries?: number;
}
/** `with` is the collection it links to, if it went away together with that one. Then it comes back with it too. */
export interface AwayField extends CollectionField { at: string; with?: string }
export interface Structure { mayChange: boolean; /** Changes when this answer does. */ mark: string; collections: Collection[]; /** Those an owner put away. Only for someone who may bring them back. */ away?: Collection[] }
/** One change to it. `base` is the collection’s revision it was decided on. */
/** A field with the ID that the site’s code asks for. */
export type AskedField = Pick<DrawnField, 'id' | 'label' | 'type' | 'target'>;
export type StructureChange =
  | { make: 'collection'; label: string; plural: string; nameLabel: string; seenBy: 'everyone' | 'owners'; keptBy: 'creators' | 'owners'; /** Both, for one that the site’s code asks for: it gets this ID, and these fields theirs. */ id?: string; fields?: AskedField[] }
  | { make: 'field'; collection: string; base: number; label: string; help?: string; type: 'text' | 'long-text' | 'date' | 'choice' | 'image' | 'document' | 'video'; target?: string; ready?: string; shared: boolean }
  | { make: 'label'; collection: string; base: number; label: string; plural?: string; field?: string; /** With a field. Left out it stays, and an empty one takes it away. */ help?: string }
  /** What the site’s code asks for of a collection that an owner made, with the IDs it has there. */
  | { make: 'fields'; collection: string; base: number; fields: AskedField[] }
  /** Every field that was added there, but for the one that names an entry. */
  | { make: 'order'; collection: string; base: number; fields: string[] }
  /** Out of everyone’s sight, with everything in it kept. For a collection, `links` names every field elsewhere that links to it, because those go too. */
  | { make: 'away'; collection: string; base: number; field: string } | { make: 'away'; collection: string; base: number; links: string[] }
  /** A name is given if it needs another one than it had. */
  | { make: 'back'; collection: string; base: number; field?: string; label?: string; plural?: string };
export type Changed = { status: 'saved'; collection: string; field?: string; /** The one it made. */ revision?: number } | { status: 'stale' | 'mismatch' | 'denied' | 'unknown' } | { status: 'invalid'; issues: { [part: string]: string } };
/** An entry that links to another one, and through which field. */
export interface Use { id: string; collection: string; field: string; title: string }
const TYPES = ['text', 'long-text', 'date', 'choice', 'image', 'address', 'option', 'colour', 'menu', 'document', 'video'];
const isOption = (v: unknown): v is Option => plain(v) && typeof v.value === 'string' && typeof v.label === 'string';
const isField = (v: unknown): v is CollectionField => plain(v) && typeof v.id === 'string' && typeof v.label === 'string' && TYPES.includes(String(v.type)) && (v.type !== 'option' || (Array.isArray(v.of) && v.of.every(isOption)));
const isTemplate = (v: unknown): v is PageTemplate => plain(v) && typeof v.id === 'string' && typeof v.label === 'string' && Array.isArray(v.fields) && v.fields.every(f => typeof f === 'string');
const isAway = (v: unknown): v is AwayField => isField(v) && !Number.isNaN(Date.parse(String((v as AwayField).at))) && ['string', 'undefined'].includes(typeof (v as AwayField).with);
const isCollection = (v: unknown): v is Collection => plain(v) && typeof v.id === 'string' && /^[\w-]{1,100}$/.test(v.id) && typeof v.label === 'string' && typeof v.plural === 'string'
  && typeof v.mayAdd === 'boolean' && ['string', 'undefined'].includes(typeof v.nameField) && Array.isArray(v.fields) && v.fields.every(isField) && (v.menus === undefined || (Array.isArray(v.menus) && v.menus.every(m => typeof m === 'string')))
  && (v.away === undefined || (Array.isArray(v.away) && v.away.every(isAway))) && (v.part === undefined || ['pages', 'menus', 'details', 'design'].includes(String(v.part))) && (v.part !== 'pages' || (Array.isArray(v.templates) && v.templates.every(isTemplate)));

const isDrawn = (v: unknown): v is DrawnCollection => plain(v) && ['id', 'label', 'plural'].every(k => typeof v[k] === 'string') && ['string', 'undefined'].includes(typeof v.path) && ['string', 'undefined'].includes(typeof v.address) && Array.isArray(v.fields) && v.fields.every(f => plain(f) && ['id', 'label', 'type'].every(k => typeof f[k] === 'string'));

/** Everything on the site that this person may read, to draw any page from. `names` are for pictures and for lists that came with the project. */
export interface SiteContent { /** Changes when anything here does. */ mark: string; entries: { [id: string]: { collection: string; revision: number; body: Body } }; names: { [fieldId: string]: { [id: string]: string } }; /** What each document that is in a field is, and how large. */ files?: { [id: string]: { type: string; bytes: number } }; /** The entries this person may change something in. A server that doesn’t say has none. */ mayChange?: string[] }
/** A picture’s name and its bytes, as a `data:image/` address. */
export interface Picture { label: string; src: string }
const siteContent = (v: unknown): v is SiteContent => plain(v) && typeof v.mark === 'string' && plain(v.entries) && plain(v.names)
  && Object.entries(v.entries).every(([id, e]) => /^[\w-]{1,100}$/.test(id) && plain(e) && typeof e.collection === 'string' && Number.isInteger(e.revision) && plain(e.body))
  && Object.values(v.names).every(n => plain(n) && Object.values(n).every(l => typeof l === 'string'))
  && (v.files === undefined || v.files === null || plain(v.files) && Object.values(v.files).every(f => plain(f) && typeof f.type === 'string' && typeof f.bytes === 'number'))
  && (v.mayChange === undefined || (Array.isArray(v.mayChange) && v.mayChange.every(id => typeof id === 'string')));

/** What an installation holds. */
export interface Installation {
  owner: boolean;
  site: { id: string; name: string; digest: string; /** What its code asks for of collections that an owner makes. */ draws?: DrawnCollection[] } | null;
  /** Only for the owner: how many entries each collection has, whoever can open them, and the plugins. */
  collections?: { id: string; label: string; plural: string; entries: number; /** It was put away. */ away?: true }[];
  plugins?: { id: string; name: string; version: string }[];
  /** What the operator types before a command. */
  tool: string;
  /** It runs in Docker. */
  contained?: boolean;
  /** Something on a stage needs a key for a service. */
  secrets?: boolean;
  /** What is there for this person on Test beside the drafts. Read with test-tools.ts, and shown to nobody before that. */
  testTools?: unknown;
  /** The fields of a draft can be discussed. */
  discussions?: boolean;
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
  /** The collections and fields this person has a use for. Null when the server has none to give. Rejects when we can’t tell. */
  structure(): Promise<Structure | null>;
  /** Asks once. After `unknown` it may have been done, and the same change with the same operation ID can’t do it twice. */
  change(operationId: string, change: StructureChange): Promise<Changed>;
  /** Without a collection, the one the site’s project brought. Null when the server has no list, only its one draft. Rejects when we can’t tell. */
  entries(collection?: string): Promise<Entry[] | null>;
  /** When each entry of a collection last changed, by its ID. One without a time isn’t in it. Null when the server has no such answer. Rejects when we can’t tell. */
  lastChanges(collection: string): Promise<{ [id: string]: LastChange } | null>;
  /** What every page is drawn from. With the mark of what is on screen, `same` when nothing in it has changed. Null when the server has no such answer. Rejects when we can’t tell. */
  site(mark?: string): Promise<SiteContent | 'same' | null>;
  /** One picture, which never changes, so it is asked for once. Null when this person may not see it, or there is none. Rejects when we can’t tell. */
  picture(id: string): Promise<Picture | null>;
  /** What links to this entry now, in fields this person can read. Null when they can’t see this one. Rejects when we can’t tell. */
  uses(entry: string): Promise<Use[] | null>;
  /**
   * Asks once. Only `created` means it exists. After `unknown`, ask with the same title, values and operation ID. A repeat
   * that is `denied` says nothing about the first one. `values` are what else it begins with, by field.
   */
  create(title: string, operationId: string, collection?: string, values?: Body): Promise<Created>;
  /** One entry’s draft, or with null the server’s one draft. The admin calls it `recordId`. */
  open(entry: string | null, recordId: string): { gateway: DraftGateway; recovery: RecoveryStore; choices: ChoicesGateway };
  /** One other request as this person, such as about a release. Without a body it only reads. Rejects on anything but a 2xx answer, so what it asked for may still have happened. */
  request(path: string, body?: unknown): Promise<unknown>;
  /** One request with whatever status it gets, for a part of the admin that knows its answers. `file` goes as it is. Rejects when there was no answer. */
  exchange(path: string, sent?: { json: unknown } | { file: Blob }): Promise<{ status: number; said: unknown }>;
  /** Where this tab keeps the IDs of one kind of request. They go when this person signs out. */
  keep(name: string): RecoveryStore;
  /** Whether unsent work in any entry is kept in this tab. */
  hasKept(): boolean;
  /** Which entries those are. */
  keptIn(): string[];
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
  const pictures = new Map<string, Picture>();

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
  /** `why` is the server’s one word for a refusal. */
  const ask = async (path: string, body?: unknown): Promise<{ status: number; said: unknown; why?: unknown }> => {
    live();
    const r = await send(path, options(body, signal()));
    live();
    if (r.status === 401) end('expired');
    const said: unknown = r.ok ? await r.json() : undefined, refusal: unknown = [413, 422, 503].includes(r.status) ? await r.json().catch(() => null) : null;
    live();
    return { status: r.status, said, ...(plain(refusal) ? { why: refusal.error } : {}) };
  };
  const answered = async (path: string, body?: unknown): Promise<unknown> => {
    const { status, said, why } = await ask(path, body);
    if (said === undefined) throw Object.assign(new Error(`${path} answered ${status}`), { status, why });
    return said;
  };

  return {
    leave,
    hasKept: () => { try { return keptUnder(storage, mine).length > 0; } catch { return false; } },
    keptIn: () => { try { return [...new Set(keptUnder(storage, mine).map(k => k.slice(mine.length).split(':')[0]!))]; } catch { return []; } },
    async installation() {
      const said = await answered('/api/installation');
      await stillUs();
      const site = plain(said) ? said.site : undefined;
      if (plain(said) && typeof said.owner === 'boolean' && typeof said.tool === 'string' && (!said.owner || (Array.isArray(said.collections) && Array.isArray(said.plugins)))
        && (site === null || (plain(site) && ['id', 'name', 'digest'].every(k => typeof site[k] === 'string') && (site.draws === undefined || (Array.isArray(site.draws) && site.draws.every(isDrawn)))))) return said as unknown as Installation;
      throw new Error('Unexpected installation answer');
    },
    async signIns(before) {
      const said = await answered(`/api/sign-ins${before === undefined ? '' : `?before=${before}`}`);
      await stillUs();
      if (plain(said) && said.status === 'denied') return { status: 'denied' };
      if (!plain(said) || said.status !== 'ok' || typeof said.more !== 'boolean' || !Array.isArray(said.signIns) || !said.signIns.every(isSignIn)) throw new Error('Unexpected sign-in list');
      return { status: 'ok', signIns: said.signIns, more: said.more };
    },
    async structure() {
      const { status, said } = await ask('/api/schema');
      await stillUs();
      if (status === 404) return null;
      if (!plain(said) || typeof said.mayChange !== 'boolean' || typeof said.mark !== 'string' || !Array.isArray(said.collections) || !said.collections.every(isCollection)
        || (said.away !== undefined && !(Array.isArray(said.away) && said.away.every(c => isCollection(c) && !Number.isNaN(Date.parse(String(c.at))) && Number.isInteger(c.entries))))) throw new Error('Unexpected structure answer');
      return { mayChange: said.mayChange, mark: said.mark, collections: said.collections, ...(said.away ? { away: said.away as Collection[] } : {}) };
    },
    async change(operationId, change) {
      live();
      try {
        await stillUs(); // Before, so nothing is changed in someone else’s name.
        const said = await answered('/api/schema', { operationId, change });
        if (plain(said)) switch (said.status) {
          case 'saved': if (typeof said.collection === 'string') return { status: 'saved', collection: said.collection, ...(typeof said.field === 'string' ? { field: said.field } : {}), ...(Number.isInteger(said.revision) ? { revision: said.revision as number } : {}) }; break;
          case 'stale': case 'mismatch': case 'denied': return { status: said.status };
          case 'invalid': return { status: 'invalid', issues: Object.fromEntries(Object.entries(Object(said.issues)).filter((e): e is [string, string] => typeof e[1] === 'string')) };
        }
        return { status: 'unknown' };
      } catch { live(); return { status: 'unknown' }; }
    },
    async uses(entry) {
      const said = await answered(`/api/entries/${encodeURIComponent(entry)}/uses`);
      await stillUs();
      if (plain(said) && said.status === 'denied') return null;
      if (!plain(said) || !Array.isArray(said.uses) || !said.uses.every((u: unknown) => isEntry(u) && typeof (u as unknown as Use).collection === 'string' && typeof (u as unknown as Use).field === 'string')) throw new Error('Unexpected list of uses');
      return said.uses as Use[];
    },
    async entries(collection) {
      const { status, said } = await ask(listOf(collection));
      await stillUs();
      if (status === 404) return null;
      const list = plain(said) ? said.entries : undefined;
      if (!Array.isArray(list) || !list.every(isEntry) || new Set(list.map(e => e.id)).size !== list.length) throw new Error('Unexpected list answer');
      return list.map(({ id, title }) => ({ id, title }));
    },
    async lastChanges(collection) {
      const { status, said } = await ask(`/api/collections/${encodeURIComponent(collection)}/changes`);
      await stillUs();
      if (status === 404) return null;
      if (!plain(said) || !plain(said.changes)) throw new Error('Unexpected list of changes');
      return Object.fromEntries(Object.entries(said.changes).filter((e): e is [string, LastChange] => isLast(e[1])));
    },
    async site(mark) {
      const { status, said } = await ask(`/api/site${mark === undefined ? '' : `?mark=${encodeURIComponent(mark)}`}`);
      await stillUs();
      if (status === 404) return null;
      if (mark !== undefined && plain(said) && said.mark === mark) return 'same';
      if (!siteContent(said)) throw new Error('Unexpected site answer');
      return { mark: said.mark, entries: said.entries, names: said.names, ...(said.files ? { files: said.files } : {}), mayChange: said.mayChange ?? [] };
    },
    async picture(id) {
      live();
      const had = pictures.get(id);
      if (had) return had;
      const { status, said } = await ask(`/api/pictures/${encodeURIComponent(id)}`);
      await stillUs();
      if (status === 404) return null;
      if (!plain(said) || said.id !== id || typeof said.label !== 'string' || typeof said.src !== 'string' || !said.src.startsWith('data:image/')) throw new Error('Unexpected picture answer');
      const picture = { label: said.label, src: said.src };
      pictures.set(id, picture);
      return picture;
    },
    async create(title, operationId, collection, values) {
      live();
      try {
        await stillUs();
        const { status, said, why } = await ask(listOf(collection), { title, operationId, ...(values ? { values } : {}) });
        if (isEntry(said)) return { status: 'created', entry: { id: said.id, title: said.title } };
        if ([400, 409, 422].includes(status)) return { status: 'refused', ...(why === 'address' || why === 'values' ? { about: why } : {}) };
        return { status: status === 403 ? 'denied' : 'unknown' };
      } catch { live(); return { status: 'unknown' }; }
    },
    async request(path, body) {
      live();
      await stillUs(); // Before, so nothing is done in someone else’s name.
      const said = await answered(path, body);
      await stillUs(); // After, so an answer meant for someone else is never shown.
      return said;
    },
    async exchange(path, sent) {
      live();
      if (sent) await stillUs(); // Before, so nothing is sent in someone else’s name.
      const r = await send(path, sent && 'file' in sent ? { ...options(undefined, AbortSignal.any([stop.signal, AbortSignal.timeout(Math.max(20_000, sent.file.size / 50))])), method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: sent.file } : options(sent?.json, signal()));
      live();
      if (r.status === 401) end('expired');
      const said: unknown = await r.json().catch(() => undefined);
      await stillUs(); // After, so an answer meant for someone else is never shown.
      return { status: r.status, said };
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
      const path = entry === null ? '/api/draft' : `${AT}${encodeURIComponent(entry)}/draft`;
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
            const { status, said } = await ask(`${AT}${encodeURIComponent(entry)}/choices/${encodeURIComponent(fieldId)}`);
            await stillUs();
            if (status === 404 && !hasList.has(fieldId)) return { status: 'unlisted' };
            const result = choicesResult(said);
            hasList.add(fieldId);
            return result;
          },
          async picture(id) {
            const { status, said } = await ask(`/api/pictures/${encodeURIComponent(id)}`);
            await stillUs();
            if (status === 404) return null;
            if (!plain(said) || said.id !== id || typeof said.src !== 'string' || !said.src.startsWith('data:image/')) throw new Error('Unexpected picture answer');
            return said.src;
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
