import type { Connection, Send } from './connection.ts';

export type Job = 'editor' | 'reviewer' | 'owner';
/** What someone may do about releases, beside their job. */
export type Act = 'prepare' | 'approve' | 'publish';
export interface Member {
  id: string; name: string; email: string; you: boolean;
  /** Whoever claimed the installation. Their access can’t be changed. */
  first: boolean;
  /** Empty for someone who got their access another way. `has` then says what they can open. */
  jobs: Job[]; has?: { create: boolean; read: number; save: number }; acts: Act[];
  /** How many agents they let in that still work. */
  agents: number;
  lastSignIn?: string;
  /** A new way in that is still open. */
  link?: { id: string; endsAt: string };
}
export interface Invited { id: string; name: string; email: string; jobs: Job[]; endsAt: string; by: string }
export interface People { people: Member[]; invitations: Invited[] }
export type Deed = 'invited' | 'joined' | 'took-back' | 'changed' | 'removed' | 'made-link' | 'used-link' | 'approval' | 'recovery-made' | 'recovered';
/** `by` did it, and `about` is whose access it was. Nobody is named for `recovery-made`: that is whoever runs the installation, at its terminal. */
export interface Happened { id: number; at: string; what: Deed; by?: string; about?: string; jobs?: Job[]; was?: Job[]; /** For `approval`: whether nobody approves what they worked on, and on which stage if there are several. */ independent?: boolean; stage?: string }
export type PeopleChange =
  | { do: 'invite'; name: string; email: string; jobs: Job[] }
  | { do: 'change'; person: string; was: Job[]; jobs: Job[] }
  | { do: 'remove' | 'link'; person: string }
  | { do: 'take-back'; invitation: string }
  | { do: 'approval'; destination: string; version: number; independent: boolean };
/** Where the site is published. `private`: only for people with a part there, who are let in by Wiblet. `independent`: nobody approves what they worked on. `others` may approve there beside this person. */
export interface PublishedAt { id: string; label: string; url: string; private: boolean; version: number; independent: boolean; others: string[] }
/** `repeated`: done before, and its link can’t be shown again. `unknown`: it may have been done. */
export type PeopleSaid =
  | { status: 'saved'; link?: { code: string; endsAt: string } }
  | { status: 'stale' | 'mismatch' | 'repeated' | 'unknown' }
  | { status: 'denied'; why?: string }
  | { status: 'invalid'; issues: { [part: string]: string } };

export interface PeopleAccess {
  /** Null for someone who isn’t an owner now. Rejects when we can’t tell. */
  read(): Promise<People | null>;
  /** What was done, newest first, or before one of them. */
  events(before?: number): Promise<{ events: Happened[]; more: boolean } | null>;
  /** Where the site is published, none until someone turns that on. Null for someone who isn’t an owner now. Rejects when we can’t tell. */
  settings(): Promise<PublishedAt[] | null>;
  /** Asks once. The same change with the same operation ID can’t be done twice. */
  change(operationId: string, change: PeopleChange): Promise<PeopleSaid>;
}

const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: { [k: string]: unknown }, ...keys: string[]) => keys.every(k => typeof v[k] === 'string');
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const areJobs = (v: unknown): v is Job[] => Array.isArray(v) && v.every(j => ['editor', 'reviewer', 'owner'].includes(j));
const isMember = (v: unknown): v is Member => plain(v) && texts(v, 'id', 'name', 'email') && typeof v.you === 'boolean' && typeof v.first === 'boolean' && areJobs(v.jobs) && Array.isArray(v.acts) && Number.isInteger(v.agents)
  && (v.lastSignIn === undefined || isTime(v.lastSignIn)) && (v.link === undefined || plain(v.link) && isTime(v.link.endsAt)) && (v.jobs.length > 0 || plain(v.has) && Number.isInteger(v.has.read) && Number.isInteger(v.has.save));
const isInvited = (v: unknown): v is Invited => plain(v) && texts(v, 'id', 'name', 'email') && areJobs(v.jobs) && isTime(v.endsAt);
const isPlace = (v: unknown): v is PublishedAt => plain(v) && texts(v, 'id', 'label', 'url') && /^https?:\/\//.test(String(v.url)) && typeof v.private === 'boolean' && Number.isInteger(v.version) && typeof v.independent === 'boolean' && Array.isArray(v.others) && v.others.every(o => typeof o === 'string');
const isEvent = (v: unknown): v is Happened => plain(v) && Number.isInteger(v.id) && isTime(v.at) && typeof v.what === 'string' && [v.by, v.about, v.stage].every(x => x === undefined || typeof x === 'string') && [v.jobs, v.was].every(x => x === undefined || areJobs(x));

export function peopleAccess(link: Pick<Connection, 'request'>): PeopleAccess {
  return {
    async read() {
      const v = await link.request('/api/people');
      if (plain(v) && v.status === 'denied') return null;
      if (!plain(v) || v.status !== 'ok' || !Array.isArray(v.people) || !v.people.every(isMember) || !Array.isArray(v.invitations) || !v.invitations.every(isInvited)) throw new Error('Unexpected list of people');
      return { people: v.people, invitations: v.invitations };
    },
    async events(before) {
      const v = await link.request(`/api/people/events${before === undefined ? '' : `?before=${before}`}`);
      if (plain(v) && v.status === 'denied') return null;
      if (!plain(v) || v.status !== 'ok' || typeof v.more !== 'boolean' || !Array.isArray(v.events) || !v.events.every(isEvent)) throw new Error('Unexpected list of what was done');
      return { events: v.events, more: v.more };
    },
    async settings() {
      const v = await link.request('/api/settings');
      if (plain(v) && v.status === 'denied') return null;
      if (!plain(v) || v.status !== 'ok' || !Array.isArray(v.destinations) || !v.destinations.every(isPlace)) throw new Error('Unexpected settings');
      return v.destinations;
    },
    async change(operationId, change) {
      const v = await link.request('/api/people', { operationId, change }).catch(() => null); // It may have arrived.
      if (plain(v)) switch (v.status) {
        case 'saved': return plain(v.link) && typeof v.link.code === 'string' && isTime(v.link.endsAt) ? { status: 'saved', link: { code: v.link.code, endsAt: v.link.endsAt } } : { status: 'saved' };
        case 'stale': case 'mismatch': case 'repeated': return { status: v.status };
        case 'denied': return { status: 'denied', ...(typeof v.why === 'string' ? { why: v.why } : {}) };
        case 'invalid': return { status: 'invalid', issues: Object.fromEntries(Object.entries(Object(v.issues)).filter((e): e is [string, string] => typeof e[1] === 'string')) };
      }
      return { status: 'unknown' };
    },
  };
}

/** What a link is for, as whoever opens it sees it. */
export interface LinkFor { kind: 'invitation' | 'link'; name: string; email: string; jobs: Job[]; by: string; site: string; endsAt: string;
  /** Only where every sign-in needs a code. `yours`: from the app they have. Otherwise a new key for one, and what proves that the server made it. */
  authenticator?: 'yours' | { key: string; setup: string } }
const web: Send = (path, init) => fetch(path, init);
const sent = (body: object): RequestInit => ({ method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const isSecond = (v: unknown) => v === undefined || v === 'yours' || plain(v) && texts(v, 'setup') && /^[A-Z2-7]{32}$/.test(String(v.key));
/** The code in an address such as `#/join/…`. A browser keeps that part to itself, so no server or log has it. */
export const codeIn = (hash: string) => /^#\/join\/([\w-]{20,200})$/.exec(hash)?.[1];
export const linkTo = (origin: string, code: string) => `${origin}/workbench/#/join/${code}`;
/** Null for a link that doesn’t work, or no more. Rejects when we can’t tell. */
export async function readLink(code: string, send: Send = web): Promise<LinkFor | null> {
  const r = await send('/api/join/read', sent({ code }));
  if (r.status === 403) return null;
  const v: unknown = r.ok ? await r.json() : null;
  if (plain(v) && texts(v, 'name', 'email', 'by', 'site') && (v.kind === 'invitation' || v.kind === 'link') && areJobs(v.jobs) && isTime(v.endsAt) && isSecond(v.authenticator)) return v as unknown as LinkFor;
  throw new Error(`The link answered ${r.status}`);
}
/** Asks once. After `unknown` it may have been used, and the password may already be theirs. */
export async function useCode(code: string, password: string, send: Send = web, second: { setup?: string; authenticator?: string } = {}): Promise<'joined' | 'code' | 'password' | 'authenticator' | 'wait' | 'unknown'> {
  try {
    const r = await send('/api/join', sent({ code, password, ...second })), v: unknown = await r.json();
    if (r.status === 201) return 'joined';
    const why = plain(v) ? v.error : undefined;
    return why === 'code' && r.status === 403 || why === 'password' || why === 'authenticator' || why === 'wait' ? why : 'unknown';
  } catch { return 'unknown'; }
}

/** What someone who lost their authenticator has to have: their own password, and a code from whoever runs the installation. */
export interface Recovering { email: string; password: string; code: string }
/** `refused` doesn’t say which part was wrong. `off`: sign-ins here need no authenticator, so there is none to replace. */
export async function readRecovery(given: Recovering, send: Send = web): Promise<{ key: string; setup: string } | 'refused' | 'off' | 'wait' | 'unknown'> {
  try {
    const r = await send('/api/recover/read', sent(given)), v: unknown = await r.json();
    if (r.ok) return plain(v) && isSecond(v) ? { key: String(v.key), setup: String(v.setup) } : 'unknown';
    return r.status === 403 ? 'refused' : r.status === 404 ? 'off' : r.status === 429 ? 'wait' : 'unknown';
  } catch { return 'unknown'; }
}
/** Asks once. After `unknown` the new authenticator may already count, and the old one no more. */
export async function useRecovery(given: Recovering & { setup: string; authenticator: string }, send: Send = web): Promise<'recovered' | 'refused' | 'authenticator' | 'wait' | 'unknown'> {
  try {
    const r = await send('/api/recover', sent(given)), v: unknown = await r.json(), why = plain(v) ? v.error : undefined;
    return r.status === 201 ? 'recovered' : r.status === 403 && why === 'refused' || r.status === 422 && why === 'authenticator' || r.status === 429 && why === 'wait' ? why : 'unknown';
  } catch { return 'unknown'; }
}
