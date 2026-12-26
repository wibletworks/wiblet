// Design contract only. There is no installation adapter or authority here.
// Build from trusted application-service bindings, never directly from a plugin or request.
import { createHash } from 'node:crypto';

const effects = {
  read: ['read'], compare: ['read'], plan: ['read'],
  draft: ['draft-write'], schema: ['schema-write'], media: ['media-write'],
  prepare: ['candidate-write'], approve: ['approval'], activate: ['activation'],
  settings: ['stage-policy'], policy: ['security-policy'], key: ['credential-change'],
  request: ['review-request'], act: ['record-write'], export: ['export'], remove: ['delete'], external: ['external-effect'],
  recover: ['recovery'],
} as const;

type Kind = keyof typeof effects;
type Target = 'installation' | 'site' | 'draft' | 'collection' | 'media' | 'stage' | 'stage-record' | 'candidate';
type Retry = 'read' | 'same-key' | 'reconcile';
export type Binding = Readonly<{
  // Package owners are separate from the operation name. Pin the reviewed manifest.
  owner: string; id: string; major: number; revision: string;
  kind: Kind; target: Target; inputSchemaDigest?: string;
  purpose: string; input: string; output: string; errors: string;
  checks: readonly string[]; preconditions: readonly string[];
  retry: Retry; retention: string; jobs: 'none' | 'durable';
  preview: string | null; verify: string; reverse: string | null; guide: string;
  // A host's operation may have more than its principal effect. It cannot omit that effect.
  additional?: readonly (typeof effects[Kind][number])[];
}>;

export type Descriptor = Readonly<Omit<Binding, 'additional' | 'kind'> & {
  name: string; effects: readonly (typeof effects[Kind][number])[]; fingerprint: string;
}>;

const pattern = /^[a-z][a-z0-9_-]{0,31}(?:\.[a-z][a-z0-9_-]{0,31}){2,7}$/;
const nameOf = (id: string, major: number) => `${id.replaceAll('.', '_')}_v${major}`;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const canonical = (value: unknown): string => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value !== null && typeof value === 'object' ? `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => JSON.stringify(k) + ':' + canonical(v)).join(',')}}` : JSON.stringify(value);

function requireThat(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid operation binding.');
}
// Executable bindings pin the complete public JSON schema. Text-only catalogue
// references retain their existing fingerprints. registeredService does not refuse
// them yet, so register anything executable through defineOperation.
export function withInputSchema(binding: Binding, schema: object): Binding {
  const text = JSON.stringify(schema, (_key, value) => {
    requireThat(value === null || typeof value === 'string' || typeof value === 'boolean' ||
      Number.isFinite(value) || Array.isArray(value) || typeof value === 'object' &&
        (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null));
    return value;
  });
  const inputSchemaDigest = hash(canonical(JSON.parse(text)));
  requireThat(binding.inputSchemaDigest === undefined || binding.inputSchemaDigest === inputSchemaDigest);
  return Object.freeze({ ...binding, inputSchemaDigest });
}
const words = (v: unknown) => typeof v === 'string' && v.trim() !== '' && v.length <= 1000;
const items = (v: unknown) => Array.isArray(v) && v.length <= 32 && v.every(words);
const allowedEffects = new Set<string>(Object.values(effects).flat());

/** The host must provide real validated schemas and services for these references before registering
 * them in an executable catalogue. This helper checks their identity and effect contract only. */
export function catalogue(bindings: readonly Binding[]): readonly Descriptor[] {
  const ids = new Set<string>(), names = new Set<string>();
  const result: Descriptor[] = [];
  for (const b of bindings) {
    requireThat(pattern.test(b.id) && words(b.owner) && Number.isSafeInteger(b.major) && b.major > 0 &&
      /^[a-f0-9]{64}$/.test(b.revision) && Object.hasOwn(effects, b.kind) &&
      ['installation', 'site', 'draft', 'collection', 'media', 'stage', 'stage-record', 'candidate'].includes(b.target) &&
      [b.purpose, b.input, b.output, b.errors, b.retention, b.verify, b.guide].every(words) &&
      items(b.checks) && b.checks.length > 0 && items(b.preconditions) &&
      (b.preview === null || words(b.preview)) && (b.reverse === null || words(b.reverse)) &&
      ['none', 'durable'].includes(b.jobs) && ['read', 'same-key', 'reconcile'].includes(b.retry) &&
      (b.additional === undefined || items(b.additional) && b.additional.every(e => allowedEffects.has(e))));
    const actualEffects = Object.freeze([...new Set([...effects[b.kind], ...b.additional ?? []])].sort());
    // Planning/reading never mutates a business record; a side-effecting descriptor is not a read.
    requireThat(actualEffects.includes('read') ? actualEffects.length === 1 && b.retry === 'read' : b.retry !== 'read');
    const key = `${b.id}@${b.major}`, standard = nameOf(b.id, b.major);
    const name = standard.length <= 64 ? standard : `${standard.slice(0, 31)}_${hash(key).slice(0, 32)}`;
    requireThat(!ids.has(key) && !names.has(name)); ids.add(key); names.add(name);
    // Explicit projection, immutable lists. No extra caller metadata can become a descriptor.
    const { owner, id, major, revision, target, purpose, input, output, errors, retry, retention, jobs, preview, verify, reverse, guide } = b;
    requireThat(b.inputSchemaDigest === undefined ||
      typeof b.inputSchemaDigest === 'string' && /^[a-f0-9]{64}$/.test(b.inputSchemaDigest));
    const described = { ...(b.inputSchemaDigest === undefined ? {} : { inputSchemaDigest: b.inputSchemaDigest }), owner, id, major, revision, target, purpose, input, output, errors,
      checks: Object.freeze([...b.checks]), preconditions: Object.freeze([...b.preconditions]),
      retry, retention, jobs, preview, verify, reverse, guide, name, effects: actualEffects };
    result.push(Object.freeze({ ...described, fingerprint: hash(canonical(described)) }));
  }
  return Object.freeze(result);
}

/** Snapshot of an *explicitly approved* selection, not a wildcard over a future catalogue.
 * A host must independently check caller, scope, own/sponsor authority, live policy and target
 * before describing, calling, committing or delivering. This only prevents descriptor drift. */
export function selected(approved: ReadonlySet<string>, registered: readonly Descriptor[]): readonly Descriptor[] {
  return Object.freeze(registered.filter(d => approved.has(d.fingerprint)));
}
