import type { releases } from './gateway.ts';

type People = ReturnType<typeof releases>;
type Input = { [key: string]: unknown };

const plain = (v: unknown): v is Input => typeof v === 'object' && v !== null && !Array.isArray(v);
/** The most in one copy. A whole import goes out in one, so these only stop what none could be made of in time. */
export const LARGEST_COPY = 5_000_000;
const MANY = 10_000, PARTS = 200_000;

/** PostgreSQL holds neither NUL nor half a surrogate pair. */
const text = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max && !/[\0\p{Surrogate}]/u.test(v);
const id = (v: unknown): v is string => text(v) && v !== '';
const count = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
const only = (v: Input, ...keys: string[]) => Object.keys(v).every(k => keys.includes(k));
/** A field’s value, small and shallow, with nothing in it that can’t be stored. */
const value = (v: unknown, depth = 0): boolean => v === null || typeof v === 'boolean' || Number.isFinite(v) || text(v, LARGEST_COPY)
  || depth < 10 && (Array.isArray(v) ? v.every(x => value(x, depth + 1)) : plain(v) && Object.entries(v).every(([k, x]) => text(k) && value(x, depth + 1)));
/** How many things are in there, counted no further than needed. Each takes far more memory than its two characters say. */
function parts(v: unknown): number {
  let n = 1; // Count on discovery, including the request itself.
  for (const left = [v]; left.length;) {
    const x = left.pop();
    if (Array.isArray(x)) {
      n += x.length;
      if (n > PARTS) return n;
      for (const item of x) left.push(item);
    } else if (plain(x)) {
      for (const key in x) if (Object.hasOwn(x, key)) {
        if (++n > PARTS) return n;
        left.push(x[key]);
      }
    }
  }
  return n;
}
const change = (v: unknown) => plain(v) && only(v, 'recordId', 'fieldId', 'value', 'replaces', 'away') && id(v.recordId) && id(v.fieldId) && value(v.value) && (v.replaces === undefined || id(v.replaces)) && (v.away === undefined || v.away === true);
const list = (v: unknown, each: (x: unknown) => boolean) => Array.isArray(v) && v.length <= MANY && v.every(each);
const side = (v: unknown) => v === 'source' || v === 'target';
const choice = (v: unknown) => plain(v) && only(v, 'recordId', 'fieldId', 'take') && id(v.recordId) && (v.fieldId === null || id(v.fieldId)) && side(v.take);
const intent = (v: Input, ...more: string[]) => only(v, 'operationId', 'candidateId', 'digest', 'destinationId', 'expectedGeneration', 'policyVersion', ...more) && [v.operationId, v.candidateId, v.digest, v.destinationId, v.policyVersion].every(id) && count(v.expectedGeneration);

/** Each address, the only shape it takes, and what it asks. A field nobody expects is refused, so a request can’t name a person or a right. */
const ADDRESSES: { [name: string]: [(v: Input) => boolean, (people: People, v: any) => Promise<unknown>] } = {
  destinations: [v => only(v), p => p.destinations()],
  compare: [v => only(v, 'recordId', 'destinationId') && (v.recordId === undefined || id(v.recordId)) && id(v.destinationId), (p, v) => p.compare(v)],
  freeze: [v => only(v, 'operationId', 'destinationId', 'expectedGeneration', 'changes', 'note', 'design', 'removes') && id(v.operationId) && id(v.destinationId) && count(v.expectedGeneration) && list(v.changes, change) && text(v.note, 5000) && (v.design === undefined || id(v.design)) && (v.removes === undefined || list(v.removes, id)), (p, v) => p.freeze(v)],
  restore: [v => only(v, 'operationId', 'destinationId', 'expectedGeneration', 'releaseId', 'part', 'removes', 'note') && id(v.operationId) && id(v.destinationId) && count(v.expectedGeneration) && id(v.releaseId) && (v.part === 'all' || v.part === 'design') && list(v.removes, id) && text(v.note, 5000), (p, v) => p.restore(v)],
  between: [v => only(v, 'from', 'to', 'choices', 'design') && id(v.from) && id(v.to) && (v.choices === undefined || list(v.choices, choice)) && (v.design === undefined || side(v.design)), (p, v) => p.between(v)],
  bring: [v => only(v, 'operationId', 'from', 'releaseId', 'to', 'expectedGeneration', 'choices', 'design', 'drops', 'removes', 'note') && [v.operationId, v.from, v.releaseId, v.to].every(id) && count(v.expectedGeneration) && list(v.choices, choice) && (v.design === undefined || side(v.design)) && list(v.drops, id) && list(v.removes, id) && text(v.note, 5000), (p, v) => p.bring(v)],
  candidate: [v => only(v, 'candidateId') && id(v.candidateId), (p, v) => p.candidate(v.candidateId)],
  approve: [v => intent(v, 'also') && (v.also === undefined || plain(v.also) && intent(v.also)), (p, v) => p.approve(v)],
  activate: [v => intent(v), (p, v) => p.activate(v)],
  check: [v => only(v, 'candidateId', 'generation') && id(v.candidateId) && count(v.generation), async (p, v) => { await p.check(v); return {}; }],
  operation: [v => only(v, 'operationId') && id(v.operationId), (p, v) => p.operation(v.operationId)],
  history: [v => only(v, 'destinationId') && id(v.destinationId), async (p, v) => ({ releases: await p.releases(v.destinationId) })],
  waiting: [v => only(v, 'destinationId') && id(v.destinationId), async (p, v) => ({ copies: await p.waiting(v.destinationId) })],
  served: [v => only(v, 'recordId') && id(v.recordId), async (p, v) => ({ served: await p.served(v.recordId) })],
  still: [v => only(v, 'collection', 'field') && id(v.collection) && (v.field === undefined || id(v.field)), async (p, v) => ({ stages: await p.still(v) })],
  page: [v => only(v, 'candidateId', 'side', 'path') && id(v.candidateId) && (v.side === 'before' || v.side === 'after') && id(v.path), async (p, v) => ({ html: await p.page(v.candidateId, v.side, v.path) })],
  'served-page': [v => only(v, 'path', 'destinationId') && id(v.path) && (v.destinationId === undefined || id(v.destinationId)), async (p, v) => ({ html: await p.servedPage(v.path, v.destinationId) })],
  preview: [v => only(v, 'candidateId', 'hours') && id(v.candidateId) && (v.hours === undefined || count(v.hours) && (v.hours as number) >= 1 && (v.hours as number) <= 24), (p, v) => p.preview(v)],
  'end-preview': [v => only(v, 'candidateId') && id(v.candidateId), async (p, v) => { await p.endPreview(v); return {}; }],
  visit: [v => only(v, 'destinationId') && id(v.destinationId), async (p, v) => ({ url: await p.visit(v.destinationId) })],
};

export const RELEASES = '/api/release/';
/** The one address that takes more than a save does, from someone who may prepare a copy somewhere. */
export const mayBeLarge = async (people: People, path: string) => path === `${RELEASES}freeze` && (await people.destinations()).some(d => d.may.includes('prepare'));
/** Null: there is no such address. `invalid`: the request could never work. A limit names what exceeded it. Otherwise the answer, as the admin expects it. */
export async function askReleases(people: People, path: string, input: unknown): Promise<{ answer: unknown } | 'invalid' | 'too-many-values' | 'too-many-items' | null> {
  const name = path.slice(RELEASES.length), found = path.startsWith(RELEASES) && Object.hasOwn(ADDRESSES, name) ? ADDRESSES[name] : undefined;
  if (!found) return null;
  const [fits, ask] = found;
  if (plain(input) && parts(input) > PARTS) return 'too-many-values';
  if (plain(input) && Object.values(input).some(v => Array.isArray(v) && v.length > MANY)) return 'too-many-items';
  return plain(input) && fits(input) ? { answer: await ask(people, input) } : 'invalid';
}
