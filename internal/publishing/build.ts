import { FORM, MOST_FIELDS } from '../bridge/visit.ts';
import { canonical, digestOf, sha256, type Manifest } from './delivery.ts';

// Private compiler output. Only derived form addresses go in the page.
export interface Plugin { id: string; publisher: string; version: string; digest: string }
export interface Field { id: string; kind: 'line' | 'long' | 'email' | 'date'; required: boolean }
const staff = { list: 'read', move: 'handle', set: 'handle', export: 'export', delete: 'delete' } as const;
type StaffAction = keyof typeof staff;
export type Operation = { id: string; effect: 'read' | 'act'; output: Field[] } & (
  | { by: 'visitor' | 'member'; input: Field[] }
  | { by: 'visitor'; input: 'form' }
  | { by: typeof staff[StaffAction]; do: StaffAction; input: Field[] }
);
export interface Form { id: string; to: string; fields: Field[]; presentation: string }
export interface Build {
  format: 1; compiler: string; contract: number; draw: string; live: string | null;
  plugins: Plugin[]; operations: Operation[]; forms: Form[];
}

export interface Inventory {
  contracts: readonly number[];
  enabled: readonly Plugin[];
  operations: readonly string[];
  forms: readonly string[];
  bundles: readonly string[];
}

const HASH = /^[a-f0-9]{64}$/;
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const hash = (value: unknown) => sha256(canonical(value));
const matches = (value: unknown, pattern: RegExp) => typeof value === 'string' && pattern.test(value);

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function exact(value: object, keys: string) {
  const names = keys.split(' ');
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === names.length && names.every(key => Object.hasOwn(value, key)),
    'Missing or unexpected build property');
}

function unique(items: { id: string }[], limit: number) {
  check(Array.isArray(items) && items.length <= limit, 'Invalid list or too many items');
  check(new Set(items.map(item => item?.id)).size === items.length, 'Duplicate identifier');
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && FORM.test(value) && value !== 'prototype' && !Object.hasOwn(Object.prototype, value);
}

function fields(items: Field[]) {
  unique(items, MOST_FIELDS);
  for (const field of items) {
    exact(field, 'id kind required');
    check(identifier(field.id) && field.id.length <= 60 && field.id !== 'wiblet-key' &&
      ['line', 'long', 'email', 'date'].includes(field.kind) && typeof field.required === 'boolean', 'Invalid field');
  }
}

function plugin(pin: Plugin) {
  exact(pin, 'id publisher version digest');
  check(identifier(pin.id) && pin.id !== 'site' && identifier(pin.publisher) &&
    matches(pin.version, VERSION) && matches(pin.digest, HASH), 'Invalid plugin pin');
}

function freeze(value: object) {
  for (const item of Object.values(value)) if (item && typeof item === 'object') freeze(item);
  Object.freeze(value);
}

/** Accept a bounded JSON snapshot, never executable objects supplied by a site. */
export function readBuild(text: string) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= 256 * 1024, 'Build exceeds 256 KiB');
  let build: Build;
  try { build = JSON.parse(text); } catch { throw new Error('Invalid build JSON'); }
  exact(build, 'format compiler contract draw live plugins operations forms');
  check(build.format === 1 && matches(build.compiler, VERSION) && Number.isSafeInteger(build.contract) &&
    build.contract > 0 && matches(build.draw, HASH) && (build.live === null || matches(build.live, HASH)), 'Invalid build header');
  unique(build.plugins, 32);
  unique(build.operations, 128);
  unique(build.forms, 128);
  build.plugins.forEach(plugin);

  const versions = { format: build.format, compiler: build.compiler, contract: build.contract };
  const counts = new Map<string, number>();
  const operations = build.operations.map(op => {
    const declared = op && Object.hasOwn(op, 'do');
    exact(op, declared ? 'id effect by input output do' : 'id effect by input output');
    check(typeof op.id === 'string' && ['read', 'act'].includes(op.effect), 'Invalid operation');
    const parts = op.id.split('.');
    const owner = parts[0]!;
    check(parts.length >= 2 && parts.length <= (owner === 'site' ? 3 : 2) &&
      parts.every(identifier), 'Invalid operation name');
    if (owner !== 'site') {
      const count = (counts.get(owner) ?? 0) + 1;
      check(count <= 32, 'Too many operations for one plugin');
      counts.set(owner, count);
    }
    if ('do' in op) {
      check(owner !== 'site' && typeof op.do === 'string' && Object.hasOwn(staff, op.do) &&
        staff[op.do] === op.by, 'Missing or incorrect staff right');
      check(op.do === 'export' || op.effect === (op.do === 'list' ? 'read' : 'act'), 'Incorrect staff effect');
      fields(op.input);
    } else if (op.input === 'form') {
      // The action accepts only the exact schemas pinned below. It has no free-form input.
      check(owner !== 'site' && op.by === 'visitor' && op.effect === 'act' &&
        build.forms.some(form => form?.to === op.id), 'Expected a visitor action with declared forms');
    } else {
      check(op.by === 'visitor' || (owner === 'site' && op.by === 'member'), 'Invalid operation audience');
      fields(op.input);
    }
    fields(op.output);
    const source = owner === 'site' ? build.live : build.plugins.find(pin => pin.id === owner);
    check(source, 'Missing operation provider');
    return { id: op.id, digest: hash({ ...versions, source, op }) };
  });

  const forms = build.forms.map(form => {
    exact(form, 'id to fields presentation');
    check(identifier(form.id) && matches(form.presentation, HASH), 'Invalid form');
    fields(form.fields);
    const index = build.operations.findIndex(op => op.id === form.to);
    const target = build.operations[index];
    check(target?.by === 'visitor' && target.effect === 'act' && form.fields.length &&
      (target.input === 'form' || canonical(form.fields) === canonical(target.input)), 'Form needs a matching visitor action');
    const digest = hash({ form, target: operations[index]!.digest });
    return { id: form.id, digest, address: `/-/forms/${form.id}/${digest}` };
  });

  // Every accepted key and string is plain ASCII without spaces. Refuse duplicate keys
  // and alternate spellings before any other reader can interpret the bytes differently.
  check(text.replace(/[ \r\n\t]/g, '') === JSON.stringify(build), 'Use unambiguous build JSON');
  const result = { build, digest: hash(build), operations, forms };
  freeze(result);
  return result;
}

/** One optional opaque server bundle. Never copy its bytes to the delivery manifest. */
export function bundleDigest(bytes: Buffer) {
  check(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 4 * 1024 * 1024, 'Invalid live bundle size');
  return sha256(bytes);
}

/** Bind the existing validated page manifest to the exact private build for review. */
export function candidate(text: string, pages: Manifest, bytes: Buffer | null) {
  const snapshot = readBuild(text);
  const { build } = snapshot;
  check(build.live === (bytes === null ? null : bundleDigest(bytes)), 'Live bundle changed');
  check(matches(pages.content, HASH) && pages.design === build.draw, 'Pages do not match build');
  check(snapshot.forms.length || !pages.pages.some(page => page.sends), 'Sending page needs a form');
  const digest = hash({ format: 1, build: snapshot.digest, content: pages.content, delivery: digestOf(pages) });
  return Object.freeze({ snapshot, digest });
}

/** Final compatibility check only. Approval authority and stage binding belong to the caller. */
export function checkCandidate(text: string, pages: Manifest, bytes: Buffer | null, approvedDigest: string, stage: Inventory | null) {
  const copy = candidate(text, pages, bytes);
  check(copy.digest === approvedDigest, 'Candidate differs from approval');
  const { build, forms, operations } = copy.snapshot;
  if (!build.live && !build.plugins.length && !operations.length && !forms.length) return copy;
  check(stage && Array.isArray(stage.contracts) && stage.contracts.includes(build.contract), 'Stage lacks build contract');
  check([stage.enabled, stage.bundles, stage.operations, stage.forms].every(Array.isArray), 'Invalid stage inventory');
  for (const pin of build.plugins) {
    const installed = stage.enabled.filter(item => item.id === pin.id);
    check(installed.length === 1, `Expected one enabled plugin: ${pin.id}`);
    plugin(installed[0]!);
    check(canonical(installed[0]) === canonical(pin), `Plugin differs: ${pin.id}`);
  }
  check(!build.live || stage.bundles.includes(build.live), 'Stage lacks live bundle');
  for (const op of operations) check(stage.operations.includes(op.digest), `Stage lacks operation: ${op.id}`);
  for (const form of forms) check(stage.forms.includes(form.digest), `Stage lacks form: ${form.id}`);
  return copy;
}
