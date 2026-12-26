import { whoIsHere, type Person, type Send } from './connection.ts';

/** How far an owner lets an agent go. `adds` needs `saves`, and a collection to add to. `private` is what is kept to the owners. */
export interface Reach { whole: boolean; collections: string[]; entries: string[]; saves: boolean; adds: boolean; private: boolean }
/**
 * `reach`, `lent` and `choices` hold only what this person may see. Nothing says that something was left out. One from before there
 * was a reach was lent single fields, and has none. `lastUsed` is when it last came with its token, which it may never have done.
 * For one from before that was kept it is its last stored save, until it comes again.
 *
 * `preset` is only on one that was let in as a whole kind, and stands before `reach`. A name that isn’t known here is kept, so that the
 * screen can say so and never shows less than there is. `expiresAt` is 'never' for one that goes on until someone ends it.
 */
export interface Agent { preset?: string; id: string; client: string; yours: boolean; by: string; reach?: Omit<Reach, 'entries'> & { entries: { id: string; title: string }[] }; lastUsed?: string; lent: { draftId: string; fields: string[] }[]; choices: string[]; expiresAt: string; ended: boolean }
/** With `agent`, that agent did it and `person` stands behind it. For `issued`, `renewed` and `ended`, `person` did it to the agent. */
export interface Act {
  id: string; /** 'added', 'saved', 'repeated', 'refused', 'issued', 'renewed' or 'ended'. A newer server may know more. */ what: string;
  /** Absent for an edit from before times were kept. */
  at?: string; revision?: number; reason?: string; operation?: string; /** When a renewed one ends. */ until?: string;
  /** What it was done to. Left out for what no owner can open here, or that isn’t there. */
  entry?: { id: string; collection: string | null; title: string };
  person: { id: string; name?: string }; agent?: { id: string; client: string };
}
/** Everything an owner may do on this installation, now and later. The server names it, and decides on each request what that is. */
export const OWNER = 'owner-v1';
/** `hours` is 'never' for one that goes on until someone ends it. With `preset` nothing else says how far it goes. */
export type Wish = { client: string; hours: number | 'never' } & ({ reach: Reach } | { preset: typeof OWNER });
const PARTS = ['whole', 'collections', 'entries', 'saves', 'adds', 'private'];
/** Whether a reach has a part that isn’t known here, and that says something. It may give more or hold back, so nobody can make the same again from what is known. */
export const isMore = (reach: object) => Object.entries(reach).some(([part, says]) => !PARTS.includes(part) && says !== false && says !== null && !(Array.isArray(says) && !says.length));
/** What this server says it can do for an owner. One from before it said so can do neither. */
export interface Offers { testConnection?: boolean; owner: boolean; never: boolean }
/** `unknown`: it may exist, and its token is lost. */
export type Issued = { status: 'issued'; id: string; token: string; expiresAt: string } | { status: 'refused' | 'denied' | 'unknown' };
export type Activity = { status: 'ok'; activity: Act[]; more: boolean } | { status: 'denied' };

export interface AgentAccess {
  /** Rejects when we can’t tell. */
  list(): Promise<{ owner: boolean; agents: Agent[]; offers: Offers }>;
  /** Asks once. Only `issued` holds the token, and nothing can show it again. */
  issue(wish: Wish): Promise<Issued>;
  /** `unknown`: it may still have access. Safe to repeat. */
  end(id: string): Promise<'ended' | 'denied' | 'unknown'>;
  /** Lets one that still runs go on for this long from now, with the token it has. `unknown`: it may have been done. Safe to repeat. */
  renew(id: string, hours: number): Promise<{ status: 'renewed'; expiresAt: string } | { status: 'ended' | 'denied' | 'unknown' }>;
  /** What was done on the whole site, the newest first, or what came before one. `by` is '' for everyone, 'agents', or one agent’s ID. Rejects when we can’t tell. */
  activity(by: string, before?: string): Promise<Activity>;
}

const WAIT = 8000;
const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
/** When a token ends: a time, or 'never'. */
const isEnd = (v: unknown): v is string => v === 'never' || isTime(v);
const isReach = (v: unknown): boolean => plain(v) && [v.whole, v.saves, v.adds, v.private].every(b => typeof b === 'boolean') && texts(v.collections) && Array.isArray(v.entries) && v.entries.every(e => plain(e) && typeof e.id === 'string' && typeof e.title === 'string');
const isAgent = (v: unknown): v is Agent => plain(v) && typeof v.id === 'string' && /^[\w-]{1,100}$/.test(v.id) && typeof v.client === 'string' && typeof v.yours === 'boolean' && typeof v.by === 'string'
  && Array.isArray(v.lent) && v.lent.every(l => plain(l) && typeof l.draftId === 'string' && texts(l.fields)) && texts(v.choices) && isEnd(v.expiresAt) && (v.preset === undefined || typeof v.preset === 'string') && typeof v.ended === 'boolean' && (v.reach === undefined || isReach(v.reach)) && (v.lastUsed === undefined || isTime(v.lastUsed));
const isAct = (v: unknown): v is Act => plain(v) && typeof v.id === 'string' && typeof v.what === 'string' && [v.at, v.until].every(t => t === undefined || isTime(t))
  && (v.entry === undefined || (plain(v.entry) && typeof v.entry.id === 'string' && /^[\w-]{1,100}$/.test(v.entry.id) && typeof v.entry.title === 'string'))
  && (v.revision === undefined || Number.isInteger(v.revision)) && [v.reason, v.operation].every(x => x === undefined || typeof x === 'string')
  && plain(v.person) && typeof v.person.id === 'string' && ['string', 'undefined'].includes(typeof v.person.name) && (v.agent === undefined || (plain(v.agent) && typeof v.agent.id === 'string' && typeof v.agent.client === 'string'));

/** The requests of the agents screen, by the rules of connection.ts. `lost` is told when this person is no longer the one signed in. */
export function agentAccess({ person, lost, send = (path, init) => fetch(path, init) }: { person: Person; lost(): void; send?: Send }): AgentAccess {
  const gone = (): never => { lost(); throw new Error('This session has ended'); };
  const stillUs = async () => { if ((await whoIsHere(send, AbortSignal.timeout(WAIT)))?.id !== person.id) gone(); };
  const ask = async (path: string, body?: unknown): Promise<{ status: number; said: unknown }> => {
    const r = await send(path, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(WAIT),
      ...(body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
    if (r.status === 401) gone();
    return { status: r.status, said: r.ok ? await r.json() : undefined };
  };
  return {
    async list() {
      const { said } = await ask('/api/agents');
      await stillUs(); // After a read and before a change, as for a draft.
      if (!plain(said) || typeof said.owner !== 'boolean' || !Array.isArray(said.agents) || !said.agents.every(isAgent)) throw new Error('Unexpected list answer');
      const can = plain(said.capabilities) ? said.capabilities : {};
      return { owner: said.owner, agents: said.agents, offers: { ...(said.testConnection === true ? {testConnection:true} : {}), owner: can.ownerV1 === true, never: can.neverExpires === true } };
    },
    async issue(wish) {
      try {
        await stillUs();
        // Chromium may send this again by itself if the connection drops. The ID lets the server make only one.
        const { status, said } = await ask('/api/agents', { ...wish, operationId: crypto.randomUUID() });
        if (plain(said) && typeof said.id === 'string' && typeof said.token === 'string' && /^[\w-]+$/.test(said.token) && isEnd(said.expiresAt)) return { status: 'issued', id: said.id, token: said.token, expiresAt: said.expiresAt };
        return { status: status === 400 || status === 422 ? 'refused' : status === 403 ? 'denied' : 'unknown' };
      } catch { return { status: 'unknown' }; }
    },
    async end(id) {
      try {
        await stillUs();
        const { status, said } = await ask(`/api/agents/${encodeURIComponent(id)}/end`, {});
        return plain(said) && said.status === 'ended' ? 'ended' : status === 403 ? 'denied' : 'unknown';
      } catch { return 'unknown'; }
    },
    async renew(id, hours) {
      try {
        await stillUs();
        const { status, said } = await ask(`/api/agents/${encodeURIComponent(id)}/renew`, { hours });
        if (plain(said) && said.status === 'renewed' && isTime(said.expiresAt)) return { status: 'renewed', expiresAt: said.expiresAt };
        return { status: status === 409 ? 'ended' : status === 403 ? 'denied' : 'unknown' };
      } catch { return { status: 'unknown' }; }
    },
    async activity(by, before) {
      const { said } = await ask(`/api/agents/activity?by=${encodeURIComponent(by)}${before ? `&before=${encodeURIComponent(before)}` : ''}`);
      await stillUs();
      if (plain(said) && said.status === 'denied') return { status: 'denied' };
      if (!plain(said) || said.status !== 'ok' || typeof said.more !== 'boolean' || !Array.isArray(said.activity) || !said.activity.every(isAct)) throw new Error('Unexpected activity answer');
      return { status: 'ok', activity: said.activity, more: said.more };
    },
  };
}
