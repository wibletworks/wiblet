import { FORM, LONGEST, MOST_FIELDS } from '../bridge/visit.ts';
import { readBuild, type Field, type Operation, type Plugin } from './build.ts';
import { canonical, sha256 } from './delivery.ts';

type Question = { label: string; kind: Field['kind']; required: boolean };
type Options = { to: string; privacy: string; fields: Record<string, Question> };
type Declaration = Options & { id: string };

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}

function words(text: string) {
  check(typeof text === 'string' && text.length <= 500 && text.trim() &&
    !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(text), 'Expected visible plain text of at most 500 characters');
  return text;
}

function keys(record: object, expected?: string[]) {
  check(record && Object.getPrototypeOf(record) === Object.prototype, 'Expected a plain declaration');
  const names = Object.keys(record);
  check(Reflect.ownKeys(record).length === names.length &&
    names.every(name => Object.hasOwn(Object.getOwnPropertyDescriptor(record, name)!, 'value')) &&
    (!expected || (names.length === expected.length && expected.every(name => names.includes(name)))),
    'Unexpected form properties');
  return names;
}

const question = (kind: Question['kind']) => (label: string, required = true): Question => {
  check(typeof required === 'boolean', 'Expected a required flag');
  return Object.freeze({ kind, label: words(label), required });
};
export const line = question('line'), email = question('email'), long = question('long'), date = question('date');

function name(id: string) {
  return typeof id === 'string' && FORM.test(id) && id !== 'prototype' && !Object.hasOwn(Object.prototype, id);
}

/** Proposed site syntax. Copy only known data. The compiler checks again after transport. */
export function form(id: string, options: Options): Declaration {
  keys(options, ['to', 'fields', 'privacy']);
  const { to, fields, privacy } = options;
  check(name(id) && typeof to === 'string' && to.length <= 123 && to.split('.').length === 2 &&
    to.split('.').every(name), 'Expected a form name and plugin action');
  const ids = keys(fields);
  check(ids.length && ids.length <= MOST_FIELDS, 'Expected 1 to 50 fields');
  const copy: Options['fields'] = {};
  for (const key of ids) {
    check(name(key) && key.length <= 60 && key !== 'wiblet-key', 'Invalid field name');
    const field = fields[key]!;
    keys(field, ['label', 'kind', 'required']);
    check(['line', 'email', 'long', 'date'].includes(field.kind) && typeof field.required === 'boolean', 'Invalid field');
    copy[key] = question(field.kind)(field.label, field.required);
  }
  return Object.freeze({ id, to, privacy: words(privacy), fields: Object.freeze(copy) });
}

type Host = { compiler: string; draw: string; pin: Plugin; files: ReadonlyMap<string, Uint8Array> };

// The host already validated the stationary map. Recheck its identity before reading the declaration.
function pinned({ pin, files }: Host) {
  check(files.size <= 256 && files.has('plugin.json'), 'Missing or oversized package');
  const manifestBytes = Buffer.from(files.get('plugin.json')!);
  const hashes = [...files.keys()].sort().map(path =>
    [path, sha256(path === 'plugin.json' ? manifestBytes : Buffer.from(files.get(path)!))]);
  check(sha256(JSON.stringify(hashes)) === pin.digest, 'Package bytes changed');
  const manifest = JSON.parse(manifestBytes.toString());
  check(manifest.id === pin.id && manifest.publisher === pin.publisher && manifest.version === pin.version &&
    manifest.contract === 1, 'Wrong package identity');
  return manifest;
}

function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function markup(item: Declaration, address: string | null) {
  const privacy = 'privacy-' + item.id;
  const controls = Object.entries(item.fields).map(([id, field]) => {
    const attrs = (address ? ` name="${id}"` : ' disabled') + (field.required ? ' required' : '');
    const limit = ` maxlength="${LONGEST}"`;
    const control = field.kind === 'long' ? `<textarea${attrs}${limit}></textarea>` :
      `<input type="${field.kind === 'line' ? 'text' : field.kind}"${attrs}${field.kind === 'date' ? '' : limit}>`;
    return `<p><label>${escape(field.label)}${field.required ? '' : ' (optional)'} ${control}</label></p>`;
  }).join('');
  const body = controls + `<p id="${privacy}">${escape(item.privacy)}</p>` +
    `<button aria-describedby="${privacy}" ${address ? 'type="submit"' : 'type="button" disabled'}>Send</button>`;
  return address ? `<form method="post" action="${address}">${body}</form>` :
    `<div><p>Preview. Sending is off.</p>${body}</div>`;
}

/** Offline compiler fixture for one validated data plugin. No code loading or submission. */
export function compileForms(host: Host, declarations: readonly Declaration[], mode: 'preview' | 'release' = 'preview') {
  check(mode === 'preview' || mode === 'release', 'Unknown rendering mode');
  check(Array.isArray(declarations) && declarations.length > 0 && declarations.length <= 128, 'Expected 1 to 128 forms');
  const manifest = pinned(host);
  const actions = new Map<string, Operation>();
  const items = declarations.map(raw => {
    keys(raw, ['id', 'to', 'privacy', 'fields']);
    const { id, ...options } = raw;
    return form(id, options);
  });
  const forms = items.map(({ id, to, fields, privacy }) => {
    const [plugin, action] = to.split('.');
    const op = manifest.operations?.[action!];
    check(plugin === host.pin.id && op?.by === 'visitor' && op.do === 'add' && op.from === 'form',
      'Expected a declared visitor add from a form');
    const columns = manifest.tables[op.to].columns;
    const staff = new Set(Object.values<{ do: string; in: string; columns: string[] }>(manifest.operations)
      .filter(other => other.do === 'set' && other.in === op.to).flatMap(other => other.columns));
    const extras = Object.values(columns).filter(type => type === 'answers').length === 1;
    const schema = Object.entries(fields).map(([key, { kind, required }]) => {
      const column = kind === 'line' ? 'text?' : kind + '?';
      check(!staff.has(key) && (Object.hasOwn(columns, key) ? columns[key] === column : extras),
        'Field does not fit the visitor schema');
      return { id: key, kind, required };
    });
    actions.set(to, { id: to, by: 'visitor', effect: 'act', input: 'form', output: [] });
    const labels = Object.values(fields).map(field => field.label);
    return { id, to, fields: schema, presentation: sha256(canonical({ labels, privacy })) };
  });
  const snapshot = readBuild(JSON.stringify({ format: 1, compiler: host.compiler, contract: 1, draw: host.draw,
    live: null, plugins: [host.pin], operations: [...actions.values()], forms }));
  const html = items.map((item, i) => markup(item, mode === 'release' ? snapshot.forms[i]!.address : null));
  return Object.freeze({ snapshot, html: Object.freeze(html) });
}
