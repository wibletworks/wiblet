// Synthetic host only. The sole untrusted argument to a call is its JSON string.
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { FORM, KEY, LONGEST, MOST_FIELDS } from '../bridge/visit.ts';
import { fields, id, words } from './declarations.mts';
import { validatePlugins } from './validate.mts';

type Pin = ReturnType<typeof validatePlugins>[number];
export type Scope = { site: string; stage: string; pin: Pin };
type Right = 'read' | 'handle' | 'export' | 'delete';
type Question = { id: string; kind: 'line' | 'long' | 'date' | 'email'; required: boolean; label: string };
export type CheckedForm = {
  id: string; digest: string; to: string; fields: readonly Question[];
  initial: string; answers?: string;
};
// Supplied afresh by the host. Each approval is for one qualified operation.
type Authority = Scope & { enabled: boolean; operation: string };
export type Access = Authority & (
  | { kind: 'visitor'; digest: string; key: string; trapped: boolean }
  | { kind: 'person'; actor: string; rights: readonly Right[]; table: string;
      rows: ReadonlySet<string> | 'all'; columns: readonly string[];
      view: 'standard' | { operations: readonly string[]; columns: readonly string[] } }
);

type Operation =
  | { do: 'add'; by: 'visitor'; to: string; spam: { then: { state: string } }; same: { days: number; as: string } }
  | { do: 'list'; by: 'read'; of: string }
  | { do: 'export'; by: 'export'; of: string }
  | { do: 'move'; by: 'handle'; in: string; to: string[] }
  | { do: 'set'; by: 'handle'; in: string; columns: string[] }
  | { do: 'delete'; by: 'delete'; from: string };
type Table = { columns: Record<string, string | string[]> & { state: string[] }; list: string[] };
type Manifest = { operations: Record<string, Operation>; tables: Record<string, Table> };
type Cells = Record<string, string | { question: string; id: string; value: string }[]>;
type Row = {
  ref: string; version: number; table: string; cells: Cells;
  event: Readonly<{ operation: string; digest: string; at: number; match: string; initial: string }>;
};

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error('Operation refused.');
}
function decode(text: string) {
  requireValid(typeof text === 'string' && Buffer.byteLength(text) <= 200_000);
  let value: unknown;
  try {
    value = JSON.parse(text);
    // One representation only. In particular reject duplicate keys and rounded numbers.
    requireValid(JSON.stringify(value) === text);
  } catch { throw Error('Operation refused.'); }
  return fields(value, 'request', ['operation', 'input']);
}
function checkText(value: unknown, kind: string): asserts value is string {
  requireValid(typeof value === 'string' && value.length <= LONGEST && !/[\p{Cs}\0]/u.test(value));
  if (kind !== 'long') requireValid(!/[\p{Cc}\u2028\u2029]/u.test(value));
  if (kind === 'email' && value) {
    const [local, domain] = value.split('@');
    requireValid(value.length <= 254 && local && local.length <= 64 && domain &&
      /^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value) &&
      domain.split('.').every(part => part.length <= 63 && !part.startsWith('-') && !part.endsWith('-')));
  }
  if (kind === 'date' && value) {
    requireValid(/^\d{4}-\d\d-\d\d$/.test(value) && !value.startsWith('0000') &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value));
  }
}

function submission(input: unknown, form: CheckedForm, access: Extract<Access, { kind: 'visitor' }>,
                    op: Extract<Operation, { do: 'add' }>, table: Table, editable: Set<string>) {
  const data = fields(input, 'submission', ['form', 'digest', 'fields']);
  requireValid(typeof access.key === 'string' && KEY.test(access.key) && typeof access.trapped === 'boolean' &&
    data.form === form.id && typeof form.id === 'string' && FORM.test(form.id) &&
    data.digest === form.digest && typeof form.digest === 'string' && /^[a-f0-9]{64}$/.test(form.digest) &&
    form.to === access.operation && table.columns.state.includes(form.initial) &&
    form.initial !== op.spam.then.state && form.fields.length > 0 && form.fields.length <= MOST_FIELDS);
  const names = form.fields.map(q => id(q.id, 'field'));
  requireValid(new Set(names).size === names.length);
  const supplied = fields(data.fields, 'fields', [], names);
  const cells: Cells = { form: form.id, state: access.trapped ? op.spam.then.state : form.initial };
  const extra = [];
  const ordered = [];
  for (const q of form.fields) {
    words(q.label, 'question');
    requireValid(q.id.length <= 60 && q.id !== 'wiblet-key' && typeof q.required === 'boolean' &&
      ['line', 'long', 'email', 'date'].includes(q.kind) && !editable.has(q.id));
    const value = Object.hasOwn(supplied, q.id) ? supplied[q.id] : '';
    checkText(value, q.kind);
    requireValid(!q.required || /[^\p{Z}\p{Cc}\p{Cf}]/u.test(value));
    ordered.push([q.id, value]);
    if (Object.hasOwn(table.columns, q.id)) {
      requireValid(table.columns[q.id] === (q.kind === 'line' ? 'text?' : q.kind + '?') && q.kind !== 'date');
      cells[q.id] = value;
    } else extra.push({ id: q.id, question: q.label, value });
  }
  if (extra.length) {
    requireValid(form.answers && table.columns[form.answers] === 'answers');
    cells[form.answers] = extra;
  }
  return { cells, identity: [form.to, form.id, form.digest, ordered] };
}

/** One private synthetic repository per destination and pin. No durable acknowledgement. */
export function syntheticOperations(scope: Scope, packages: Parameters<typeof validatePlugins>[0],
                                    checked: readonly CheckedForm[]) {
  const { site, stage, pin } = structuredClone(scope);
  requireValid(site?.trim() && stage?.trim());
  const copies = structuredClone(packages);
  const installed = validatePlugins(copies).find(p => p.id === pin.id);
  function matches(p: Pin) {
    return installed && installed.publisher === p.publisher && installed.id === p.id &&
      installed.version === p.version && installed.digest === p.digest;
  }
  requireValid(matches(pin));
  // Dependency order differs from input order. Parse only the verified private copies.
  const manifest: Manifest = copies.map(files =>
    JSON.parse(new TextDecoder().decode(files.get('plugin.json')))).find(p => p.id === pin.id);
  requireValid(manifest.operations);
  const operations = new Map(Object.entries(manifest.operations).map(([key, op]) => [pin.id + '.' + key, op]));
  const forms = new Map(structuredClone(checked).map(form => [form.digest, form]));
  requireValid(forms.size === checked.length);
  const rows = new Map<string, Row>();
  const attempts = new Map<string, string>();
  const changes = new Set<string>();
  const secret = randomBytes(32);
  const fingerprint = (value: unknown) => createHmac('sha256', secret).update(JSON.stringify(value)).digest('hex');

  return function execute(access: Access, text: string) {
    const { operation, input } = decode(text);
    requireValid(access.enabled === true && access.site === site && access.stage === stage &&
      matches(access.pin) && operation === access.operation);
    const op = operations.get(access.operation);
    requireValid(op);
    const target = op.do === 'add' ? op.to : 'in' in op ? op.in : 'of' in op ? op.of : op.from;
    const table = manifest.tables[target]!;
    if (op.do === 'add') {
      requireValid(access.kind === 'visitor');
      const form = forms.get(access.digest);
      requireValid(form);
      const editable = new Set([...operations.values()].flatMap(item =>
        item.do === 'set' && item.in === target ? item.columns : []));
      const { cells, identity } = submission(input, form, access, op, table, editable);
      const match = fingerprint(identity);
      const attempt = 'visitor/' + access.key;
      if (attempts.has(attempt)) {
        requireValid(attempts.get(attempt) === match);
        return { result: 'replay' } as const;
      }
      const at = Date.now();
      for (const row of rows.values()) {
        if (row.table === target && row.event.match === match && at - row.event.at < op.same.days * 86400000) {
          cells[op.same.as] = row.ref;
          break;
        }
      }
      const ref = randomUUID();
      const event = Object.freeze({ operation: form.to, digest: form.digest, at, match,
        initial: access.trapped ? op.spam.then.state : form.initial });
      rows.set(ref, { ref, version: 1, table: target, cells, event });
      attempts.set(attempt, match);
      return { result: 'added' } as const;
    }

    requireValid(access.kind === 'person' && typeof access.actor === 'string' && access.actor.trim() && access.table === target &&
      Array.isArray(access.rights) && access.rights.includes(op.by) && Array.isArray(access.columns));
    const { view } = access;
    requireValid(view === 'standard' || (Array.isArray(view.operations) && Array.isArray(view.columns) &&
      view.operations.includes(access.operation) && access.rights.includes('read')));
    const allowed = (name: string) => Object.hasOwn(table.columns, name) && access.columns.includes(name) &&
      (view === 'standard' || view.columns.includes(name));
    const visible = (row: Row) => row.table === target && (access.rows === 'all' || access.rows.has(row.ref));

    if (op.do === 'list' || op.do === 'export') {
      const { columns, offset, limit, state } = fields(input, 'page', ['columns', 'offset', 'limit'], ['state']);
      requireValid(Array.isArray(columns) && columns.length && columns.length <= 32 &&
        new Set(columns).size === columns.length && columns.every(c => typeof c === 'string' && allowed(c) &&
          (op.do === 'export' || c === 'state' || table.list.includes(c))));
      requireValid(typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 && offset <= 100000 &&
        typeof limit === 'number' && Number.isInteger(limit) && limit > 0 && limit <= 50);
      requireValid(state === undefined || (typeof state === 'string' && allowed('state') && table.columns.state.includes(state)));
      const page = [];
      let skipped = 0;
      for (const row of rows.values()) {
        if (!visible(row) || (state !== undefined && row.cells.state !== state) || skipped++ < offset) continue;
        const values = Object.fromEntries(columns.map(c => {
          const value = row.cells[c];
          if (table.columns[c] === target + '?') {
            const linked = typeof value === 'string' && rows.get(value);
            return [c, linked && visible(linked) ? value : null];
          }
          return [c, structuredClone(value ?? null)];
        }));
        page.push({ ref: row.ref, version: row.version, values });
        if (page.length === limit) break;
      }
      return { result: 'page', rows: page } as const;
    }

    const params = fields(input, 'change', ['ref', 'version', 'key',
      ...(op.do === 'move' ? ['state'] : op.do === 'set' ? ['column', 'value'] : [])]);
    const { ref, version, key, state, column, value } = params;
    requireValid(typeof ref === 'string' && typeof key === 'string' && KEY.test(key) &&
      typeof version === 'number' && Number.isSafeInteger(version) && version > 0);
    const row = rows.get(ref);
    requireValid(row && visible(row) && row.version === version);
    const attempt = JSON.stringify([access.actor, key]);
    requireValid(!changes.has(attempt));
    if (op.do === 'move') {
      requireValid(allowed('state') && typeof state === 'string' && op.to.includes(state) && row.cells.state !== state);
      row.cells.state = state;
    } else if (op.do === 'set') {
      requireValid(typeof column === 'string' && allowed(column) && op.columns.includes(column));
      checkText(value, table.columns[column] === 'long?' ? 'long' : 'line');
      row.cells[column] = value;
    } else {
      requireValid(op.do === 'delete');
      rows.delete(ref);
    }
    row.version++;
    changes.add(attempt);
    return { result: 'changed' } as const;
  };
}
