import { planProject, validatePlugins } from './index.mjs';

const KEY = /^[A-Za-z0-9_-]{16,64}$/;
const REF = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LONGEST = 5000, MOST = 65536;
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const pattern = rule => ({ type: 'string', pattern: rule.source });

/** A declared column in words that a page or an agent can act on. */
export function column(table, name) {
  const type = table.columns[name];
  const kind = name === 'state' ? 'state' : type.endsWith('?') ? type.slice(0, -1) : type;
  return { name, kind: ['state', 'form', 'text', 'long', 'email', 'answers'].includes(kind) ? kind : 'link',
    personal: table.personal.includes(name) };
}
export const tableOf = operation => operation.of ?? operation.in ?? operation.from;

// The same limits as the host's own operation rules. A test holds the two together.
function describe(operation, table) {
  const record = { ref: pattern(REF), version: integer(1, Number.MAX_SAFE_INTEGER), key: pattern(KEY) };
  const read = ['list', 'export'].includes(operation.do);
  const names = operation.do === 'list' ? [...new Set([...table.list, 'state'])]
    : operation.do === 'export' ? Object.keys(table.columns)
    : operation.do === 'set' ? operation.columns : operation.do === 'move' ? ['state'] : [];
  const properties = read ? {
    columns: { type: 'array', items: { type: 'string', enum: names }, minItems: 1, maxItems: names.length, uniqueItems: true },
    offset: integer(0, 100000), limit: integer(1, 50), state: { type: 'string', enum: table.columns.state },
  } : operation.do === 'move' ? { ...record, state: { type: 'string', enum: operation.to } }
    : operation.do === 'set' ? { ...record, column: { type: 'string', enum: names }, value: { type: 'string', maxLength: LONGEST } }
    : record;
  return {
    columns: names.map(name => column(table, name)),
    inputSchema: { type: 'object', properties,
      required: Object.keys(properties).filter(name => !read || name !== 'state'), additionalProperties: false },
  };
}

function fits(rule, value) {
  if (rule.type === 'integer') return Number.isSafeInteger(value) && value >= rule.minimum && value <= rule.maximum;
  if (rule.type === 'array') return Array.isArray(value) && value.length >= rule.minItems && value.length <= rule.maxItems &&
    new Set(value).size === value.length && value.every(item => fits(rule.items, item));
  return typeof value === 'string' && (!rule.enum || rule.enum.includes(value)) &&
    (!rule.pattern || new RegExp(rule.pattern).test(value)) && (!rule.maxLength || value.length <= rule.maxLength);
}

/** What a package declares, ready to read by a person or an agent. Nothing here is a tool, a grant or a running plugin. */
export function describePlugin(files, history = []) {
  const [pin] = validatePlugins([files], history);
  const manifest = JSON.parse(new TextDecoder().decode(files.get('plugin.json')));
  const visitor = [], operations = [];
  const { expected } = planProject([files], history);
  for (const planned of expected.operations) {
    if (planned.actor === 'visitor') {
      visitor.push(planned.operation);
      continue;
    }
    const declared = manifest.operations[planned.operation.slice(pin.id.length + 1)];
    const { action, right, effect, approval, major } = planned;
    operations.push({
      name: planned.operation, major, action, table: tableOf(declared), right, description: manifest.rights[right],
      effect, approval, ...describe(declared, manifest.tables[tableOf(declared)]),
      // Export changes nothing, but a client may run whatever is called read-only without asking.
      annotations: { readOnlyHint: effect === 'read', destructiveHint: effect === 'destructive' },
      permission: { plugin: pin.id, right, scope: ['site', 'stage', 'pin', 'operation', 'rows', 'columns'] },
      status: 'off', registered: false, agents: false,
    });
  }
  const known = new Map(structuredClone(operations).map(operation => [operation.name, operation]));
  function valid(name, text) {
    const operation = known.get(name);
    if (!operation || typeof text !== 'string' || text.length > MOST) return false;
    let input;
    try { input = JSON.parse(text); } catch { return false; }
    // One spelling only, so that a repeated key or a rounded number can't pass.
    if (!input || typeof input !== 'object' || Array.isArray(input) || JSON.stringify(input) !== text) return false;
    const { properties, required } = operation.inputSchema;
    if (!required.every(key => Object.hasOwn(input, key)) || !Object.entries(input).every(([key, value]) =>
      Object.hasOwn(properties, key) && fits(properties[key], value))) return false;
    if (operation.action !== 'set') return true;
    const long = operation.columns.find(item => item.name === input.column).kind === 'long';
    return !/[\p{Cs}\0]/u.test(input.value) && (long || !/[\p{Cc}\u2028\u2029]/u.test(input.value));
  }
  return { format: 2, kit: '0.5.0', pin, contract: 1, operations, visitor, valid,
    services: expected.services.map(({ role, service, major, status }) => ({ role, service, major, status })),
    state: 'off', registered: false, grants: false, provider: false };
}
