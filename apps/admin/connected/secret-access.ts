import type { Held, Seen, Uses } from '../../../internal/bridge/need.ts';
import { fingerprintOf, LONGEST, seal, SHORTEST } from '../../../internal/bridge/seal.ts';
import type { Connection } from './connection.ts';

export type { AtStage, Held, Seen, Uses } from '../../../internal/bridge/need.ts';
export type Need = Seen['needs'][number];
export type SealingStage = Seen['stages'][number];
export type SecretChange =
  | { do: 'put'; plugin: string; name: string; stages: { [stage: string]: { sealed: string; to: string; epoch: number; digest: string } }; overlap?: number }
  | { do: 'use'; plugin: string; stage: string; uses: Uses }
  | { do: 'allow' | 'try'; plugin: string; name: string; stage: { id: string; digest: string } }
  | { do: 'remove'; plugin: string; name: string; stages: string[] };
/** `unknown`: it may have been done. The same change with the same operation ID can’t be done twice. */
export interface SecretSaid { status: 'saved' | 'denied' | 'invalid' | 'stale' | 'mismatch' | 'away' | 'unknown'; state?: string }
export interface SecretAccess {
  /** Null for someone who isn’t an owner now, and where nothing needs a secret. Rejects when we can’t tell. */
  read(): Promise<Seen | null>;
  change(operationId: string, change: SecretChange): Promise<SecretSaid>;
}

const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: { [k: string]: unknown }, ...keys: string[]) => keys.every(k => typeof v[k] === 'string');
const isUses = (v: unknown): v is Uses => v === 'separate' || v === 'same' || v === 'off';
const isTyped = (v: unknown) => v === null || plain(v) && texts(v, 'typing', 'state', 'by', 'at') && typeof v.shared === 'boolean';
const isHeld = (v: unknown): v is Held | null => v === null || plain(v) && isTyped(v.now) && isTyped(v.next) && [v.allowed, v.before, v.file, v.used].every(x => x === null || typeof x === 'string');
const isAt = (v: unknown) => plain(v) && typeof v.digest === 'string' && Array.isArray(v.to) && v.to.every(t => typeof t === 'string') && isHeld(v.held) && (v.waiting === null || plain(v.waiting) && texts(v.waiting, 'what', 'typing', 'by', 'at'));
const isStage = (v: unknown) => plain(v) && texts(v, 'id', 'label') && typeof v.reached === 'boolean' && (v.key === null || typeof v.key === 'string' && Number.isInteger(v.epoch));
const isNeed = (v: unknown) => plain(v) && texts(v, 'plugin', 'of', 'name', 'title', 'for') && plain(v.at) && Object.values(v.at).every(isAt);
const isLine = (v: unknown) => plain(v) && texts(v, 'id', 'at', 'stage', 'plugin', 'what') && [v.by, v.name].every(x => x === null || typeof x === 'string');
const isSeen = (v: unknown): v is Seen => plain(v) && v.status === 'ok' && typeof v.installation === 'string' && Array.isArray(v.stages) && v.stages.every(isStage) && Array.isArray(v.needs) && v.needs.every(isNeed)
  && plain(v.uses) && Object.values(v.uses).every(u => plain(u) && Object.values(u).every(isUses)) && Array.isArray(v.record) && v.record.every(isLine);

export function secretAccess(link: Pick<Connection, 'request'>): SecretAccess {
  return {
    async read() {
      const v = await link.request('/api/secrets').catch(error => { if (error?.status === 404) return null; throw error; });
      if (v === null || plain(v) && v.status === 'denied') return null;
      if (!isSeen(v)) throw new Error('Unexpected list of keys');
      return v.needs.length ? v : null;
    },
    async change(operationId, change) {
      const v = await link.request('/api/secrets', { operationId, change }).catch(() => null); // It may have arrived.
      return plain(v) && ['saved', 'denied', 'invalid', 'stale', 'mismatch', 'away'].includes(String(v.status)) ? { status: v.status as SecretSaid['status'], ...(typeof v.state === 'string' ? { state: v.state } : {}) } : { status: 'unknown' };
    },
  };
}

/** Where a value goes that is typed for this stage: there, or to Production and everyone who uses the same one. The server refuses any other set. */
export function goesTo(seen: Seen, need: Need, stage: string): SealingStage[] {
  const shares = (id: string) => id === 'production' || seen.uses[need.plugin]?.[id] === 'same';
  return seen.stages.filter(s => need.at[s.id] && (s.id === stage || shares(stage) && shares(s.id)));
}
/** What is wrong with a value, before it is sealed. After that nobody can look at it but the stage. */
export function wrongWith(value: string): string {
  if (!value) return 'Paste or type it first.';
  if (/\p{Cc}/u.test(value)) return 'It has to be on one line.';
  return [...value].length < SHORTEST ? `It is too short. A key has at least ${SHORTEST} letters.` : new TextEncoder().encode(value).length > LONGEST ? 'It is too long to be a key.' : '';
}
/** A question first if a key looks like one for testing where it is real, or the other way round. */
export function oddFor(need: Need, value: string, stages: SealingStage[]): string {
  if (!need.test) return '';
  const real = stages.some(s => s.id === 'production'), tests = value.startsWith(need.test);
  return real && tests ? `This begins with ${need.test}, like this service’s keys for testing, and Production would use it.` : !real && !tests ? `This doesn’t begin with ${need.test}, as this service’s keys for testing do. If it is a real one, what happens there is real.` : '';
}
/** Closes it for each stage, here in the browser. What comes out can be sent and kept, because nobody but that stage can open it. */
export async function sealedFor(seen: Seen, need: Need, stages: SealingStage[], value: string): Promise<Extract<SecretChange, { do: 'put' }>> {
  const all = await Promise.all(stages.map(async ({ id, key, epoch }) => {
    if (!key || epoch === null) throw new Error(`${id} has no key yet`);
    return [id, { sealed: await seal(key, value, { installation: seen.installation, stage: id, plugin: need.plugin, name: need.name }), to: await fingerprintOf(key), epoch, digest: need.at[id]!.digest }] as const;
  }));
  return { do: 'put', plugin: need.plugin, name: need.name, stages: Object.fromEntries(all) };
}
