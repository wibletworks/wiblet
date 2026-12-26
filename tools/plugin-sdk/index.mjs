import { readFileSync } from 'node:fs';
import { validatePlugins } from './validate.mjs';
import { accepts } from './inputs.mjs';

export { validatePlugins };
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const pattern = value => ({ type: 'string', pattern: value });
function schema(operation, tables) {
  if (!['list', 'move'].includes(operation.do)) return null;
  const table = tables[operation.do === 'list' ? operation.of : operation.in];
  // This profile can describe public metadata only, never self-links or answers.
  const allowed = table.list.filter(key => ['form', 'state'].includes(key) && !table.personal.includes(key));
  if (operation.do === 'list' ? !allowed.length : table.personal.includes('state')) return null;
  const properties = operation.do === 'list' ? {
    columns: { type: 'array', items: { type: 'string', enum: allowed },
      minItems: 1, maxItems: allowed.length, uniqueItems: true },
    offset: integer(0, 100000), limit: integer(1, 50),
  } : {
    ref: pattern('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
    version: integer(1, Number.MAX_SAFE_INTEGER), key: pattern('^[A-Za-z0-9_-]{16,64}$'),
    state: { type: 'string', enum: operation.to },
  };
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

function type(rule) {
  if (rule.enum) return rule.enum.map(x => JSON.stringify(x)).join(' | ');
  if (rule.type === 'array') {
    const names = rule.items.enum.map(name => JSON.stringify(name));
    return names.flatMap(first => ['[' + first + ']', ...names.filter(next => next !== first)
      .map(next => '[' + first + ', ' + next + ']')]).join(' | ');
  }
  return rule.type === 'integer' ? 'number' : 'string';
}

function admin(bytes, operations) {
  if (!bytes) return null;
  if (bytes.length > 65536) throw Error('Oversize admin.json');
  const source = new TextDecoder('utf8', { fatal: true }).decode(bytes).trim();
  const page = JSON.parse(source)?.pages?.all;
  const read = page?.read, action = page?.actions?.[0], title = page?.title;
  const expected = { version: 1, icon: 'entries', place: 'visitors', pages: {
    all: { title, right: 'read', read, actions: [action] },
  } };
  // A deliberately small canonical subset of the navigation sidecar.
  if (typeof title !== 'string' || !/^[A-Za-z][A-Za-z0-9 ]{0,39}$/.test(title) || title.trim() !== title ||
      typeof read !== 'string' || typeof action !== 'string' || !Object.hasOwn(operations, read) ||
      !Object.hasOwn(operations, action) || operations[read].do !== 'list' || operations[action].do !== 'move' ||
      operations[read].of !== operations[action].in || JSON.stringify(expected) !== source) throw Error('Unsupported admin.json');
  return expected;
}

export function generate(files, history = []) {
  const [pin] = validatePlugins([files], history);
  const manifest = JSON.parse(new TextDecoder().decode(files.get('plugin.json')));
  const operations = manifest.operations ?? {};
  const rules = Object.create(null), candidates = [], excluded = [];
  for (const path of files.keys()) {
    if (path.split('/')[0].toLowerCase() === 'admin.json' && path !== 'admin.json') throw Error('Invalid admin.json path');
  }
  const supported = Object.create(null);
  for (const key of Object.keys(operations).sort()) {
    const operation = operations[key], id = pin.id + '.' + key;
    const inputSchema = schema(operation, manifest.tables);
    if (!inputSchema) {
      excluded.push({ id, reason: operation.by === 'visitor' ? 'visitor' : 'unsupported' });
      continue;
    }
    supported[key] = operation;
    rules[id] = structuredClone(inputSchema);
    candidates.push({
      name: id, inputSchema, annotations: { readOnlyHint: operation.do === 'list' },
      permission: { plugin: pin.id, right: operation.by, scope: ['site', 'stage', 'pin', 'operation', 'rows', 'columns'] },
      registered: false, agents: false,
    });
  }
  const navigation = admin(files.get('admin.json'), supported);
  const types = Object.entries(rules).map(([id, rule]) => {
    const fields = Object.entries(rule.properties).map(([key, value]) => key + ': ' + type(value));
    return '  ' + JSON.stringify(id) + ': { ' + fields.join('; ') + ' };';
  });
  const declarations = ['export interface Inputs {', ...types, '}',
    'export function valid(operation: keyof Inputs, text: string): boolean;', ''].join('\n');
  const validator = readFileSync(new URL('./inputs.mjs', import.meta.url), 'utf8').replace('export function accepts', 'function accepts') +
    '\nconst rules = ' + JSON.stringify(rules) + ';\nexport const valid = (id, text) => accepts(rules, id, text);\n';
  return {
    report: { format: 1, sdk: '0.4.0', pin, contract: 1, navigation,
      lifecycle: { initial: 'off', activation: false, migration: false, removal: false },
      mcp: { tools: [], candidates, excluded } },
    declarations, validator, valid: (id, text) => accepts(rules, id, text),
  };
}

export { planProject, checkRegistration } from './plan.mjs';
export { reviewStage } from './stage.mjs';
export { previewRegistration } from './registration.mjs';
