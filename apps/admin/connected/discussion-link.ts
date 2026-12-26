// Discussions on the fields of one draft, for one signed-in person. The contract is in apps/server/src/mcp/field-threads.md.
import type { Connection } from './connection.ts';

export interface Reader { id: string; name: string }
/** One discussion as the list has it. Its first six parts are what it is, and go back with everything that is done to it. */
export interface Discussion {
  fieldId: string; threadId: string; epoch: string; /** The draft’s when it was opened, which stays. */ revision: number; version: number; /** How it began, or null once that was erased. */ text: string | null; at: string; resolved: boolean;
  /** The entry was saved since. */ detached: boolean; /** The field holds something else now. */ changed: boolean;
  /** `name` is null for someone who can’t read the field now. */ assignee: { id: string; name: string | null } | null;
}
export interface Discussions { context: string; revision: number; more: boolean; fields: { [id: string]: { epoch: string; people: Reader[] } }; discussions: Discussion[] }
/** `by` and `to` are null for someone who isn’t here any more. */
export interface Said { action: Doing; mine: boolean; text: string | null; by: string | null; agent: boolean; at: string; to: string | null }
export interface Opened { version: number; resolved: boolean; detached: boolean; said: Said[] }
export type Doing = 'open' | 'reply' | 'assign' | 'resolve' | 'reopen';
/** The same one, sent again, is the same request. */
export interface Asked { action: Doing; input: { context: string; draftId: string; fieldId: string; threadId: string; epoch: string; revision: number; operationId: string; version: number; text?: string; assignee?: string } }
/** `unknown` may have been done. */
export type Done = 'saved' | 'stale' | 'denied' | 'refused' | 'unknown';
export interface DiscussionLink {
  /** Null when this person can’t read anything here now. Rejects when we can’t tell. */
  list(draftId: string): Promise<Discussions | null>;
  read(draftId: string, context: string, one: Discussion): Promise<Opened | null>;
  send(asked: Asked): Promise<Done>;
}

const AT = '/api/discussions', plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const words = (v: unknown): v is string => typeof v === 'string', count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0, yes = (v: unknown) => typeof v === 'boolean';
const time = (v: unknown) => words(v) && !Number.isNaN(Date.parse(v)), name = (v: unknown) => v === null || words(v);
const isReader = (v: unknown): v is Reader => plain(v) && words(v.id) && words(v.name);
const isDiscussion = (v: unknown): v is Discussion => plain(v) && [v.fieldId, v.threadId, v.epoch].every(words) && name(v.text) && count(v.revision) && count(v.version) && time(v.at) && [v.resolved, v.detached, v.changed].every(yes)
  && (v.assignee === null || plain(v.assignee) && words(v.assignee.id) && name(v.assignee.name));
const isList = (v: unknown): v is Discussions => plain(v) && words(v.context) && count(v.revision) && yes(v.more) && plain(v.fields) && Object.values(v.fields).every(f => plain(f) && words(f.epoch) && Array.isArray(f.people) && f.people.every(isReader))
  && Array.isArray(v.discussions) && v.discussions.every(isDiscussion) && v.discussions.every(d => Object.hasOwn(v.fields as object, d.fieldId));
const DOING = ['open', 'reply', 'assign', 'resolve', 'reopen'];
const isEvent = (v: unknown) => plain(v) && DOING.includes(v.action as string) && yes(v.mine) && name(v.text), isWritten = (v: unknown) => plain(v) && name(v.by) && yes(v.agent) && time(v.at) && name(v.to);

export function discussionLink(line: Pick<Connection, 'exchange'>): DiscussionLink {
  /** A refusal of any kind is null. */
  const ask = async (json: object) => {
    const { status, said } = await line.exchange(AT, { json });
    if (status === 403 || status === 404 || status === 200 && plain(said) && (said.status === 'denied' || said.status === 'missing')) return null;
    if (status !== 200 || !plain(said) || said.status !== 'ok') throw new Error('Unexpected discussions answer');
    return said;
  };
  return {
    async list(draftId) {
      const said = await ask({ action: 'list', draftId });
      if (said && !isList(said)) throw new Error('Unexpected discussions answer');
      return said as Discussions | null;
    },
    async read(draftId, context, { fieldId, threadId, epoch, revision }) {
      const said = await ask({ action: 'read', input: { context, draftId, fieldId, threadId, epoch, revision } });
      if (!said) return null;
      const { version, resolved, detached, events, written } = said;
      if (!count(version) || !yes(resolved) || !yes(detached) || !Array.isArray(events) || !Array.isArray(written) || events.length !== version || written.length !== version || !events.every(isEvent) || !written.every(isWritten)) throw new Error('Unexpected discussion answer');
      return { version, resolved, detached, said: events.map((e, n) => ({ ...e, ...written[n] })) } as Opened;
    },
    async send(asked) {
      let answer: { status: number; said: unknown };
      try { answer = await line.exchange(AT, { json: asked }); } catch { return 'unknown'; }
      const { status, said } = answer, word = plain(said) ? said.status : undefined;
      if (status === 403 || status === 404) return 'denied';
      if (status !== 200) return 'unknown';
      return word === 'saved' || word === 'stale' || word === 'denied' ? word : word === 'conflict' ? 'stale' : word === 'invalid' || word === 'mismatch' ? 'refused' : 'unknown';
    },
  };
}
