// Only called on freshly parsed JSON. Never accept objects supplied by plugin code.
export function check(ok: unknown, at: string): asserts ok {
  if (!ok) throw new Error('Invalid plugin declaration at ' + at + '.');
}
type Fields = Record<string, unknown>;
export function fields(value: unknown, at: string, required: string[], optional: string[] = []) {
  check(value && typeof value === 'object' && !Array.isArray(value), at);
  const keys = Object.keys(value);
  check(required.every(key => keys.includes(key)) &&
    keys.every(key => required.includes(key) || optional.includes(key)), at);
  return value as Fields;
}

export function id(value: unknown, at: string): string {
  check(typeof value === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(value) &&
    value !== 'prototype' && !Object.hasOwn(Object.prototype, value), at);
  return value;
}

export function words(value: unknown, at: string) {
  check(typeof value === 'string' && value.trim() && value.length <= 500 &&
    !/[\p{Cc}\p{Cs}\p{Cf}]/u.test(value), at);
}

function dictionary(value: unknown, at: string, max: number) {
  check(value && typeof value === 'object' && !Array.isArray(value), at);
  const entries = new Map<string, unknown>(Object.entries(value));
  check(entries.size <= max, at);
  for (const key of entries.keys()) id(key, at);
  return entries;
}

function names(value: unknown, at: string, max = 32) {
  check(Array.isArray(value) && value.length && value.length <= max, at);
  const items = new Set(value.map(key => id(key, at)));
  check(items.size === value.length, at);
  return items;
}

function days(value: unknown, at: string) {
  check(typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 3650, at);
}

function table(name: string, value: unknown) {
  const at = 'tables.' + name;
  const data = fields(value, at, ['columns', 'personal', 'list', 'keep']);
  const columns = dictionary(data.columns, at + '.columns', 32);
  const states = names(columns.get('state'), at + '.state', 16);
  const personal = names(data.personal, at + '.personal');
  for (const key of [...personal, ...names(data.list, at + '.list')]) check(columns.has(key), at + '.columns');
  check(!['form', 'state', 'text', 'email', 'long', 'answers'].includes(name), at);
  for (const [key, type] of columns) {
    if (key === 'state') continue;
    if (key === 'form') check(type === 'form', at + '.form');
    else {
      check(typeof type === 'string' && ['text?', 'long?', 'email?', 'answers', name + '?'].includes(type), at + '.' + key);
      if (type !== name + '?') check(personal.has(key), at + '.personal');
    }
  }
  const remaining = new Set(states);
  check(Array.isArray(data.keep) && data.keep.length <= states.size, at + '.keep');
  for (const rule of data.keep) {
    const item = fields(rule, at + '.keep', ['in', 'days']);
    days(item.days, at + '.keep.days');
    for (const state of names(Array.isArray(item.in) ? item.in : [item.in], at + '.keep.in', 16)) {
      check(remaining.delete(state), at + '.keep.in');
    }
  }
  check(!remaining.size, at + '.keep');
  return { columns, states };
}

const capabilities = new Map([
  ['list', 'read'], ['move', 'handle'], ['set', 'handle'], ['export', 'export'], ['delete', 'delete'],
]);

function operations(data: Fields) {
  const tables = new Map<string, ReturnType<typeof table>>();
  for (const [name, value] of dictionary(data.tables, 'tables', 8)) tables.set(name, table(name, value));
  const rights = dictionary(data.rights, 'rights', 4);
  const unused = new Set(rights.keys());
  for (const [right, label] of rights) words(label, 'rights.' + right);
  const ops = dictionary(data.operations, 'operations', 32);
  check(tables.size && ops.size && rights.size, 'operations');
  let submission = false;
  for (const [name, value] of ops) {
    check(name.length <= 61, 'operations.name');
    const at = 'operations.' + name;
    const op = fields(value, at, ['by', 'do'], ['to', 'from', 'spam', 'same', 'of', 'in', 'columns']);
    const action = id(op.do, at + '.do');
    if (action === 'add') {
      submission = true;
      fields(op, at, ['by', 'do', 'to', 'from', 'spam', 'same']);
      const target = tables.get(id(op.to, at + '.to'));
      check(op.by === 'visitor' && op.from === 'form' && target && target.columns.has('form'), at);
      const spam = fields(op.spam, at + '.spam', ['trap', 'then']);
      const then = fields(spam.then, at + '.spam.then', ['state']);
      check(spam.trap === true && target.states.has(id(then.state, at)), at + '.spam');
      const same = fields(op.same, at + '.same', ['days', 'as']);
      days(same.days, at + '.same.days');
      check(target.columns.get(id(same.as, at)) === op.to + '?', at + '.same.as');
      continue;
    }
    const right = capabilities.get(action);
    check(right && right === op.by && rights.has(right), at + '.by');
    unused.delete(right);
    if (action === 'set' || action === 'move') {
      const key = action === 'move' ? 'to' : 'columns';
      fields(op, at, ['by', 'do', 'in', key]);
      const target = tables.get(id(op.in, at + '.in'));
      check(target, at + '.in');
      for (const field of names(op[key], at + '.' + key)) {
        if (action === 'move') check(target.states.has(field), at + '.to');
        else check(target.columns.get(field) === 'long?' || target.columns.get(field) === 'text?', at + '.columns');
      }
    } else {
      const key = action === 'delete' ? 'from' : 'of';
      fields(op, at, ['by', 'do', key]);
      check(tables.has(id(op[key], at + '.' + key)), at + '.' + key);
    }
  }
  check(!unused.size, 'rights');
  check(!Object.hasOwn(data, 'uses') || submission, 'uses');
}

function service(value: unknown, at: string, keys: string[]) {
  check(Array.isArray(value) && value.length === 1, at);
  const declaration = fields(value[0], at, ['service', 'major', ...keys]);
  check(declaration.service === 'email.transactional' && declaration.major === 1, at);
  return declaration;
}

export function declarations(data: Fields) {
  const provider = Object.hasOwn(data, 'provides');
  if (provider) check(!['tables', 'operations', 'rights', 'uses', 'site'].some(key => Object.hasOwn(data, key)), 'provides');
  else {
    operations(data);
    check(!Object.hasOwn(data, 'addresses') && !Object.hasOwn(data, 'secrets'), 'secrets');
    if (!Object.hasOwn(data, 'uses')) {
      check(!Object.hasOwn(data, 'settings'), 'settings');
      return;
    }
  }
  // An offline service offer only. Selection, consent and authority belong to the host.
  if (provider && Array.isArray(data.provides) && data.provides[0]?.service === 'analytics.events') {
    check(data.provides.length === 1, 'provides');
    const offer = fields(data.provides[0], 'provides', ['service', 'major']);
    check(offer.major === 1 && Array.isArray(data.needs) && data.needs.length === 0, 'provides');
    check(!['settings', 'secrets', 'addresses'].some(key => Object.hasOwn(data, key)), 'provides');
    return;
  }
  const role = provider ? service(data.provides, 'provides', ['secret', 'sender'])
    : service(data.uses, 'uses', ['purpose', 'recipient', 'template']);
  const settings = dictionary(data.settings, 'settings', 1);
  const setting = fields(settings.get(id(provider ? role.sender : role.recipient, 'settings')), 'settings', ['type', 'required']);
  check(setting.type === 'email' && setting.required === true, 'settings');
  if (!provider) {
    check(role.recipient === 'office', 'uses.recipient');
    check(role.template === 'submission.notice.v1', 'uses.template');
    check(role.purpose === 'submission.notice', 'uses.purpose');
    return;
  }
  const secrets = dictionary(data.secrets, 'secrets', 1);
  const key = id(role.secret, 'provides.secret');
  check(!settings.has(key), 'provides.secret');
  const secret = fields(secrets.get(key), 'secrets', ['purpose', 'required', 'use', 'address']);
  words(secret.purpose, 'secrets.purpose');
  check(secret.required === true && secret.use === 'bearer', 'secrets');
  const addresses = dictionary(data.addresses, 'addresses', 1);
  const endpoint = fields(addresses.get(id(secret.address, 'secrets.address')), 'addresses', ['method', 'url']);
  // Literal HTTPS endpoint only. No URL normalisation, credentials, ports, queries or redirects.
  check(endpoint.method === 'POST' && typeof endpoint.url === 'string' && endpoint.url.length <= 256 &&
    /^https:\/\/(?=.{1,253}\/)(?:[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?:\/[a-z0-9_-]+)+$/.test(endpoint.url), 'addresses.url');
}
