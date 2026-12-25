import type { Held, Seen, Uses } from '../../../internal/bridge/need.ts';
import { fingerprintOf, LONGEST, seal, SHORTEST } from '../../../internal/bridge/seal.ts';
import type { Connection } from './connection.ts';

export type { AtStage, Held, Seen, Uses } from '../../../internal/bridge/need.ts';
export type Need = Seen['needs'][number];
export type SealingStage = Seen['stages'][number];
type Copy = { sealed: string; to: string; epoch: number; digest: string };
export type SecretChange =
  | { do: 'put'; reuse: boolean; plugin: string; name: string; stages: Record<string, Copy> }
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
const isUses = (v: unknown): v is Uses => v === 'separate' || v === 'off';
const isTyped = (v: unknown) => v === null || plain(v) && texts(v, 'typing', 'state', 'by', 'at') && typeof v.shared === 'boolean';
const isHeld = (v: unknown): v is Held | null => v === null || plain(v) && isTyped(v.now) && isTyped(v.next) && [v.allowed, v.before, v.file, v.used].every(x => x === null || typeof x === 'string');
const isAt = (v: unknown) => plain(v) && typeof v.digest === 'string' && Array.isArray(v.to) && v.to.every(t => typeof t === 'string') && isHeld(v.held) && (v.waiting === null || plain(v.waiting) && texts(v.waiting, 'what', 'by', 'at'));
const isStage = (v: unknown) => plain(v) && texts(v, 'id', 'label') && typeof v.reached === 'boolean' && (v.key === null || typeof v.key === 'string' && Number.isInteger(v.epoch));
const isNeed = (v: unknown) => plain(v) && texts(v, 'plugin', 'of', 'name', 'title', 'for') && plain(v.at) && Object.values(v.at).every(isAt);
const isLine = (v: unknown) => plain(v) && texts(v, 'id', 'at', 'stage', 'plugin', 'what') && [v.by, v.name].every(x => x === null || typeof x === 'string');
const isSeen = (v: unknown): v is Seen => plain(v) && v.status === 'ok' && typeof v.installation === 'string' && Array.isArray(v.stages) && v.stages.every(isStage) && Array.isArray(v.needs) && v.needs.every(isNeed)
  && Array.isArray(v.kept) && v.kept.every(k => plain(k) && texts(k, 'stage', 'plugin', 'name', 'of', 'title'))
  && plain(v.uses) && Object.values(v.uses).every(u => plain(u) && Object.values(u).every(isUses)) && Array.isArray(v.record) && v.record.every(isLine);

export function secretAccess(link: Pick<Connection, 'request'>): SecretAccess {
  return {
    async read() {
      const v = await link.request('/api/secrets').catch(error => { if (error?.status === 404) return null; throw error; });
      if (v === null || plain(v) && v.status === 'denied') return null;
      if (!isSeen(v)) throw new Error('Unexpected list of keys');
      return v.needs.length || v.kept.length || v.stages.some(s => s.trouble === 'needs') ? v : null;
    },
    async change(operationId, change) {
      const v = await link.request('/api/secrets', { operationId, change }).catch(() => null); // It may have arrived.
      return plain(v) && ['saved', 'denied', 'invalid', 'stale', 'mismatch', 'away'].includes(String(v.status)) ? { status: v.status as SecretSaid['status'], ...(typeof v.state === 'string' ? { state: v.state } : {}) } : { status: 'unknown' };
    },
  };
}

export function goesTo(seen: Seen, need: Need, stage: string): SealingStage[] {
  return seen.stages.filter(s => s.id === stage && need.at[stage]);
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
// Never seal the same entry for another stage, even when the owner explicitly reuses a service key.
export async function sealedFor(seen: Seen, need: Need, stages: SealingStage[], value: string, reuse = false): Promise<Extract<SecretChange, { do: 'put' }>> {
  if (stages.length !== 1) throw new Error('Choose one destination');
  const { id, key, epoch } = stages[0]!, at = need.at[id];
  if (!key || epoch === null || !at) throw new Error('Destination unavailable');
  if (reuse && (id === 'production' || at.signing || at.checks || !at.to.length)) throw new Error('Use a separate key');
  const sealed = await seal(key, value, { installation: seen.installation, stage: id, plugin: need.plugin, name: need.name, use: at.digest });
  return { do: 'put', plugin: need.plugin, name: need.name, reuse, stages: { [id]: { sealed, to: await fingerprintOf(key), epoch, digest: at.digest } } };
}
