import { whoIsHere, type Person, type Send } from './connection.ts';

/** `lent` and `choices` hold only what this person may see. Nothing says that something was left out. */
export interface Agent { id: string; client: string; yours: boolean; by: string; lent: { draftId: string; fields: string[] }[]; choices: string[]; expiresAt: string; ended: boolean }
/** With `agent`, that agent did it and `person` stands behind it. For `issued` and `ended`, `person` did it to the agent. */
export interface Act {
  id: string; what: 'saved' | 'repeated' | 'refused' | 'issued' | 'ended';
  /** Absent for an edit from before times were kept. */
  at?: string; revision?: number; reason?: string; operation?: string;
  person: { id: string; name?: string }; agent?: { id: string; client: string };
}
export interface Wish { client: string; draftId: string; fields: string[]; links: { [fieldId: string]: string[] }; hours: number }
/** `unknown`: it may exist, and its token is lost. */
export type Issued = { status: 'issued'; id: string; token: string; expiresAt: string } | { status: 'refused' | 'denied' | 'unknown' };
export type Activity = { status: 'ok'; activity: Act[]; more: boolean } | { status: 'denied' };

export interface AgentAccess {
  /** Rejects when we can’t tell. */
  list(): Promise<{ owner: boolean; agents: Agent[] }>;
  /** Asks once. Only `issued` holds the token, and nothing can show it again. */
  issue(wish: Wish): Promise<Issued>;
  /** `unknown`: it may still have access. Safe to repeat. */
  end(id: string): Promise<'ended' | 'denied' | 'unknown'>;
  /** The newest first, or those before one. Rejects when we can’t tell. */
  activity(draftId: string, before?: string): Promise<Activity>;
}

const WAIT = 8000;
const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isAgent = (v: unknown): v is Agent => plain(v) && typeof v.id === 'string' && /^[\w-]{1,100}$/.test(v.id) && typeof v.client === 'string' && typeof v.yours === 'boolean' && typeof v.by === 'string'
  && Array.isArray(v.lent) && v.lent.every(l => plain(l) && typeof l.draftId === 'string' && texts(l.fields)) && texts(v.choices) && isTime(v.expiresAt) && typeof v.ended === 'boolean';
const isAct = (v: unknown): v is Act => plain(v) && typeof v.id === 'string' && ['saved', 'repeated', 'refused', 'issued', 'ended'].includes(String(v.what)) && (v.at === undefined || isTime(v.at))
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
      return { owner: said.owner, agents: said.agents };
    },
    async issue(wish) {
      try {
        await stillUs();
        // Chromium may send this again by itself if the connection drops. The ID lets the server make only one.
        const { status, said } = await ask('/api/agents', { ...wish, operationId: crypto.randomUUID() });
        if (plain(said) && typeof said.id === 'string' && typeof said.token === 'string' && /^[\w-]+$/.test(said.token) && isTime(said.expiresAt)) return { status: 'issued', id: said.id, token: said.token, expiresAt: said.expiresAt };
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
    async activity(draftId, before) {
      const { said } = await ask(`/api/exhibitions/${encodeURIComponent(draftId)}/activity${before ? `?before=${encodeURIComponent(before)}` : ''}`);
      await stillUs();
      if (plain(said) && said.status === 'denied') return { status: 'denied' };
      if (!plain(said) || said.status !== 'ok' || typeof said.more !== 'boolean' || !Array.isArray(said.activity) || !said.activity.every(isAct)) throw new Error('Unexpected activity answer');
      return { status: 'ok', activity: said.activity, more: said.more };
    },
  };
}
