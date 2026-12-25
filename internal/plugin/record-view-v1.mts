// Synthetic, private host model. No routes, SQL, plugin execution or runtime grants.
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { FORM, LONGEST, MOST_FIELDS } from '../bridge/visit.ts';

export const formsPin = 'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341';
const states = ['new', 'open', 'handled', 'spam'] as const;
type State = typeof states[number];
type Scope = {
  site: string; stage: 'dev' | 'test' | 'production'; database: string; generation: number;
  plugin: 'forms'; pin: typeof formsPin; revision: string; candidate: string;
};
type Question = {
  id: string; label: string; required: boolean; kind: 'line' | 'email' | 'long' | 'date';
  role: 'name' | 'address' | 'longText' | 'answer';
};
type Change = { at: number; action: 'move' | 'undo' | 'note' };
type RecordData = {
  ref: string; version: number; form: string; digest: string; received: number; state: State;
  values: string[]; note: string; duplicate: string | null; history: Change[];
};
export type RecordSourceV1 = {
  v: 1; scope: Scope; directory: { form: string; name: string; address: string; digest: string }[];
  schemas: { form: string; digest: string; questions: Question[] }[]; rows: RecordData[];
};
type Permission = {
  form: string; digest: string; revision: number; rows: string[];
  rights: ('read' | 'handle' | 'delete' | 'export')[];
  operations: ('forms.read' | 'forms.sort' | 'forms.note' | 'forms.export' | 'forms.delete')[];
  columns: ('form' | 'state' | 'name' | 'message' | 'from' | 'more' | 'note' | 'like')[];
  metadata: ('received' | 'history' | 'retention' | 'counts' | 'detail')[];
  answers: { digest: string; fields: string[] }[];
};
export type ReviewV1 = {
  v: 1; kind: 'person'; mode: 'synthetic' | 'off' | 'unavailable'; scope: Scope; actor: string; session: string;
  view: string; grant: number; expires: number; forms: Permission[];
};
type Expected = { ref: string; version: number };
export type RecordRequestV1 = { v: 1 } & (
  | { action: 'directory' }
  | { action: 'list'; form: string; query: string; state: State | null; limit: number; cursor: string | null }
  | { action: 'detail' | 'export' | 'delete'; form: string; row: Expected }
  | { action: 'move'; form: string; to: State; rows: Expected[] }
  | { action: 'note'; form: string; row: Expected; value: string }
  | { action: 'undo'; form: string; row: Expected; token: string }
);

const hash = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid record view.');
}
function exact(value: object, keys: string) {
  const names = keys.split(' ');
  check(value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value, k)));
}
function str(s: string, pattern: RegExp) {
  return typeof s === 'string' && pattern.test(s);
}
function id(s: string) {
  return str(s, FORM) && !['constructor', 'prototype', 'wiblet-key'].includes(s);
}
function positive(n: number) {
  return Number.isSafeInteger(n) && n > 0 && n < Number.MAX_SAFE_INTEGER;
}
function text(s: string, max: number, long = false) {
  return typeof s === 'string' && s.length <= max && !/[\0\p{Cs}]/u.test(s) &&
    (long || !/[\p{Cc}\u2028\u2029]/u.test(s));
}
function distinct<T>(a: T[], key: (x: T) => string, limit: number) {
  check(Array.isArray(a) && a.length <= limit && new Set(a.map(key)).size === a.length);
}
function choices(a: string[], options: string[]) {
  distinct(a, x => x, options.length);
  check(a.every(x => options.includes(x)));
}
function expected(row: Expected) {
  exact(row, 'ref version');
  check(str(row.ref, uuid) && positive(row.version));
}
export function decodeRecordRequestV1(wire: string): RecordRequestV1 {
  check(typeof wire === 'string' && Buffer.byteLength(wire) <= 32768);
  const q: RecordRequestV1 = JSON.parse(wire);
  check(JSON.stringify(q) === wire && q.v === 1);
  if (q.action === 'directory') exact(q, 'v action');
  else {
    check(id(q.form));
    switch (q.action) {
      case 'list':
        exact(q, 'v action form query state limit cursor');
        check(text(q.query, 100) && (q.state === null || states.includes(q.state)) &&
          positive(q.limit) && q.limit <= 25 && (q.cursor === null || str(q.cursor, uuid)));
        break;
      case 'move':
        exact(q, 'v action form to rows');
        check(states.includes(q.to));
        distinct(q.rows, r => r.ref, 25);
        check(q.rows.length);
        q.rows.forEach(expected);
        break;
      case 'undo':
        exact(q, 'v action form row token');
        check(str(q.token, uuid));
        expected(q.row);
        break;
      case 'note':
        exact(q, 'v action form row value');
        check(text(q.value, LONGEST, true));
        expected(q.row);
        break;
      case 'detail': case 'delete': case 'export':
        exact(q, 'v action form row');
        expected(q.row);
        break;
      default: throw Error('Invalid action.');
    }
  }
  return q;
}

function scope(s: Scope) {
  exact(s, 'site stage database generation plugin pin revision candidate');
  check(id(s.site) && ['dev','test','production'].includes(s.stage) && str(s.database, uuid) &&
    positive(s.generation) && s.plugin === 'forms' && s.pin === formsPin &&
    str(s.revision, hash) && str(s.candidate, /^sha256:[a-f0-9]{64}$/));
}
const roleKind = { name: 'line', address: 'email', longText: 'long', answer: null };
const column = { name: 'name', address: 'from', longText: 'message', answer: 'more' } as const;
export function validateRecordSourceV1(s: RecordSourceV1) {
  exact(s, 'v scope directory schemas rows');
  check(s.v === 1);
  scope(s.scope);
  distinct(s.directory, d => d.form, 128);
  distinct(s.schemas, d => d.digest, 512);
  distinct(s.rows, r => r.ref, 1000);
  for (const d of s.directory) {
    exact(d, 'form name address digest');
    check(id(d.form) && text(d.name, 150) && d.name.trim() && text(d.address, 256) &&
      str(d.address, /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/) &&
      s.schemas.some(x => x.digest === d.digest && x.form === d.form));
  }
  for (const x of s.schemas) {
    exact(x, 'form digest questions');
    check(str(x.digest, hash) && s.directory.some(d => d.form === x.form));
    distinct(x.questions, q => q.id, MOST_FIELDS);
    check(x.questions.length);
    distinct(x.questions.filter(q => q.role !== 'answer'), q => q.role, 3);
    for (const q of x.questions) {
      exact(q, 'id label required kind role');
      check(id(q.id) && text(q.label, 250) && q.label.trim() && typeof q.required === 'boolean' &&
        ['line','email','long','date'].includes(q.kind) && typeof q.role === 'string' &&
        Object.hasOwn(roleKind, q.role) && (!roleKind[q.role] || roleKind[q.role] === q.kind));
    }
  }
  for (const r of s.rows) {
    exact(r, 'ref version form digest received state values note duplicate history');
    const schema = s.schemas.find(x => x.digest === r.digest && x.form === r.form);
    check(schema && str(r.ref, uuid) && positive(r.version) && positive(r.received) && states.includes(r.state) &&
      (r.duplicate === null || (str(r.duplicate, uuid) && r.duplicate !== r.ref)) && text(r.note, LONGEST, true));
    check(Array.isArray(r.values) && r.values.length === schema.questions.length);
    schema.questions.forEach((q, i) => {
      const v = r.values[i]!;
      check(text(v, LONGEST, q.kind === 'long') && (!q.required || /[^\p{Z}\p{Cc}\p{Cf}]/u.test(v)));
    });
    check(Array.isArray(r.history) && r.history.length <= 50);
    let previous = r.received;
    for (const h of r.history) {
      exact(h, 'at action');
      check(positive(h.at) && h.at >= previous && ['move','undo','note'].includes(h.action));
      previous = h.at;
    }
  }
}
function validateReview(a: ReviewV1, s: RecordSourceV1) {
  exact(a, 'v kind mode scope actor session view grant expires forms');
  scope(a.scope);
  check(a.v === 1 && a.kind === 'person' && a.mode === 'synthetic' && str(a.actor, uuid) && str(a.session, uuid) &&
    str(a.view, /^[a-z][a-z0-9.-]{0,99}$/) && positive(a.grant) && positive(a.expires));
  distinct(a.forms, p => p.form, 128);
  for (const p of a.forms) {
    exact(p, 'form digest revision rows rights operations columns metadata answers');
    check(s.directory.some(d => d.form === p.form && d.digest === p.digest) &&
      Number.isSafeInteger(p.revision) && p.revision >= 0);
    distinct(p.rows, x => x, 1000);
    check(p.rows.every(x => str(x, uuid)));
    choices(p.rights, ['read','handle','delete','export']);
    choices(p.operations, ['forms.read','forms.sort','forms.note','forms.export','forms.delete']);
    choices(p.columns, ['form','state','name','message','from','more','note','like']);
    choices(p.metadata, ['received','history','retention','counts','detail']);
    distinct(p.answers, x => x.digest, 512);
    for (const x of p.answers) {
      exact(x, 'digest fields');
      const schema = s.schemas.find(d => d.form === p.form && d.digest === x.digest);
      check(schema);
      choices(x.fields, schema.questions.map(q => q.id));
    }
  }
}

const readable = (p: Permission) => p.rights.includes('read') && p.operations.includes('forms.read') &&
  p.columns.includes('form') && p.columns.includes('state') && p.metadata.includes('received');
const bind = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const fold = (s: string) => s.normalize('NFC').toLowerCase().trim();
type Ticket = { expires: number; binding: string; ref: string; version: number; prior?: State };
type Failure = 'off' | 'unavailable' | 'expired' | 'stale' | 'forbidden' | 'invalid' | 'empty' | 'too-large';
const fail = (status: Failure) => ({ v: 1 as const, status });
function reply<T extends object>(body: T) {
  const result = { v: 1 as const, status: 'ok' as const, ...body };
  return Buffer.byteLength(JSON.stringify(result)) > 131072 ? fail('too-large') : structuredClone(result);
}

/** One sealed synthetic snapshot. Only wire comes from a caller. Supply fresh host review on every call. */
export function syntheticRecordViewV1(source: RecordSourceV1) {
  const s = structuredClone(source);
  validateRecordSourceV1(s);
  const cursors = new Map<string, Ticket>();
  const undos = new Map<string, Ticket>();
  let clock = 0;
  function issue(t: Ticket) {
    const tickets = t.prior ? undos : cursors;
    if (tickets.size >= 256) tickets.delete(tickets.keys().next().value!);
    const token = randomUUID();
    tickets.set(token, t);
    return token;
  }
  function visible(p: Permission) {
    const allowed = new Set(p.rows);
    return s.rows.filter(r => r.form === p.form && allowed.has(r.ref))
      .sort((a,b) => b.received - a.received || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
  }
  function project(r: RecordData, p: Permission, detail: boolean) {
    const questions = s.schemas.find(x => x.digest === r.digest)!.questions;
    const allowed = p.answers.find(x => x.digest === r.digest)?.fields ?? [];
    const answers = questions.flatMap((q,i) =>
      (detail || q.role === 'name' || q.role === 'longText') &&
      p.columns.includes(column[q.role]) && allowed.includes(q.id) ? [{ ...q, value: r.values[i]! }] : []);
    const summary: Partial<Record<'name' | 'address' | 'longText', string>> = Object.fromEntries(answers.filter(x => x.role !== 'answer').map(x => [x.role, x.value]));
    const base = { ref: r.ref, version: r.version, form: r.form, state: r.state, received: r.received, summary };
    if (!detail) return base;
    return { ...base, digest: r.digest, answers,
      ...(p.columns.includes('note') && { note: r.note }),
      ...(p.columns.includes('like') && r.duplicate && visible(p).some(x => x.ref === r.duplicate) &&
        { duplicate: r.duplicate }),
      ...(p.metadata.includes('history') && { history: r.history.filter(h => h.action !== 'note' || p.columns.includes('note')) }),
      ...(p.metadata.includes('retention') && { retentionDays: r.state === 'handled' ? 365 : r.state === 'spam' ? 30 : 730 }) };
  }
  return function request(a: ReviewV1 | null, wire: string, now: number) {
    if (!a || a.mode === 'off') return fail('off');
    if (a.mode !== 'synthetic' || !positive(now) || now < clock) return fail('unavailable');
    clock = now;
    if (!isDeepStrictEqual(a.scope, s.scope)) return fail('stale');
    try { validateReview(a, s); } catch { return fail('forbidden'); }
    if (now >= a.expires) return fail('expired');
    let q: RecordRequestV1;
    try { q = decodeRecordRequestV1(wire); } catch { return fail('invalid'); }
    if (q.action === 'directory') {
      const forms = s.directory.flatMap(d => {
        const p = a.forms.find(x => x.form === d.form);
        if (!p || !readable(p)) return [];
        const rows = visible(p);
        return [{ ...d, ...(p.metadata.includes('counts') && {
          total: rows.length, last: rows[0]?.received ?? null,
          states: Object.fromEntries(states.map(k => [k, rows.filter(r => r.state === k).length])) }) }];
      });
      return forms.length ? reply({ forms }) : fail('empty');
    }
    const p = a.forms.find(x => x.form === q.form);
    if (!p || !readable(p)) return fail('forbidden');
    const rows = visible(p);
    const expires = Math.min(now + 300000, a.expires);
    if (q.action === 'list') {
      const query = fold(q.query);
      const matches = rows.filter(r => !q.state || q.state === r.state).map(r => project(r, p, false))
        .filter(r => !query || Object.values(r.summary).some(value => fold(value).includes(query)));
      // Hash only ordered, projected matches. Never put the fingerprint on the wire.
      const snapshot = createHash('sha256');
      for (const match of matches) snapshot.update(JSON.stringify(match)).update('\n');
      const binding = bind(a, q.form, query, q.state, q.limit, snapshot.digest('hex'));
      let start = 0;
      if (q.cursor) {
        const t = cursors.get(q.cursor);
        if (!t || now >= t.expires) return fail('expired');
        if (t.binding !== binding || t.prior) return fail('stale');
        start = matches.findIndex(r => r.ref === t.ref && r.version === t.version) + 1;
        if (!start) return fail('stale');
      }
      const page = matches.slice(start, start + q.limit);
      const last = page.at(-1);
      if (!last) return fail('empty');
      const cursor = start + page.length < matches.length ?
        issue({ expires, binding, ref: last.ref, version: last.version }) : null;
      return reply({ rows: page, cursor });
    }
    if (q.action === 'delete' || q.action === 'export') {
      return fail(p.rights.includes(q.action) && p.operations.includes(`forms.${q.action}`) ? 'off' : 'forbidden');
    }
    if (q.action === 'detail') {
      if (!p.metadata.includes('detail')) return fail('forbidden');
      const r = rows.find(x => x.ref === q.row.ref);
      if (!r) return fail('unavailable');
      return r.version === q.row.version ? reply({ row: project(r, p, true) }) : fail('stale');
    }
    if (!p.rights.includes('handle')) return fail('forbidden');
    if (q.action === 'note') {
      if (!p.operations.includes('forms.note') || !p.columns.includes('note') || !p.metadata.includes('detail'))
        return fail('forbidden');
    } else if (!p.operations.includes('forms.sort')) return fail('forbidden');
    const binding = bind(a, q.form);
    function apply(row: Expected, action: 'move' | 'note' | 'undo', value: string) {
      const { ref, version } = row;
      const r = rows.find(x => x.ref === ref);
      if (!r) return { ref, result: 'unavailable' };
      if (r.version !== version || !positive(version + 1) || now < (r.history.at(-1)?.at ?? r.received))
        return { ref, result: 'stale' };
      const prior = r.state;
      if ((action === 'note' ? r.note : prior) === value) return { ref, version, result: 'unchanged' };
      if (action === 'note') r.note = value;
      else r.state = value as State;
      r.version++;
      r.history = [...r.history.slice(-49), { at: now, action }];
      return { ref, version: r.version, result: 'changed',
        ...(action === 'move' && { undo: issue({ binding, expires, ref, prior, version: r.version }) }) };
    }
    if (q.action === 'move') return reply({ results: q.rows.map(row => apply(row, 'move', q.to)) });
    if (q.action === 'note') return reply({ results: [apply(q.row, 'note', q.value)] });
    if (q.action !== 'undo') return fail('invalid');
    const t = undos.get(q.token);
    if (!t || now >= t.expires) return fail('expired');
    if (t.binding !== binding || !t.prior || t.ref !== q.row.ref || t.version !== q.row.version)
      return fail('stale');
    undos.delete(q.token);
    return reply({ results: [apply(q.row, 'undo', t.prior)] });
  };
}

export type RecordReplyV1 = ReturnType<ReturnType<typeof syntheticRecordViewV1>>;
