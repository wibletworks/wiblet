import { isDeepStrictEqual } from 'node:util';
import { validatePlugins } from './validate.mjs';

const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const byOperation = (a, b) => order(a.operation, b.operation);
const byPin = (a, b) => order(a.pin.id, b.pin.id);

// Expected declaration metadata for an isolated, complete discovery fixture.
// There is deliberately no actor identity, grant, enabled state or dispatch.
export function planProject(packages, history = []) {
  if (!Array.isArray(packages) || !packages.length) throw Error('Supply a package set.');
  const pins = validatePlugins(packages, history);
  const manifests = new Map(packages.map(files => {
    const data = JSON.parse(new TextDecoder().decode(files.get('plugin.json')));
    return [data.id, data];
  }));
  const operations = [], services = [];
  const prepare = pins.map(pin => {
    const data = manifests.get(pin.id);
    for (const [name, op] of Object.entries(data.operations ?? {})) {
      const effect = { list: 'read', add: 'write', move: 'write', set: 'write',
        delete: 'destructive', export: 'disclosure' }[op.do];
      if (!effect) throw Error('Unsupported operation.');
      const visitor = op.by === 'visitor';
      operations.push({
        operation: pin.id + '.' + name, major: 1, pin, action: op.do, right: op.by, effect,
        actor: visitor ? 'visitor' : 'delegable',
        approval: visitor ? 'checked-visitor-attempt' :
          ['export', 'delete'].includes(op.do) ? 'separate-review' : 'current-grant',
        status: 'off',
      });
    }
    for (const [role, entries] of [['consumer', data.uses], ['provider', data.provides]]) {
      for (const { service, major } of entries ?? []) services.push({ role, service, major, pin, status: 'off' });
    }
    return { pin, needs: data.needs.map(need => pins.find(item => item.id === need.id)), state: 'off' };
  });
  // A selected local set is mandatory as a whole. Optional services are
  // independent of needs and never cause package selection.
  const plugins = pins.map(pin => ({ ...pin, required: true,
    source: { kind: 'local', path: 'plugins/' + pin.id } })).sort((a, b) => order(a.id, b.id));
  return { format: 1, lock: { format: 1, plugins }, prepare,
    expected: { v: 1, status: 'ok', operations: operations.sort(byOperation), services: services.sort(byPin) } };
}

export function checkRegistration(packages, history, lock, catalogue) {
  const plan = planProject(packages, history);
  if (!isDeepStrictEqual(lock, plan.lock)) throw Error('Project lock differs.');
  // Compare parsed host results only. Reordering declarations is immaterial.
  if (!Array.isArray(catalogue?.operations) || !Array.isArray(catalogue?.services) ||
      catalogue.operations.length !== plan.expected.operations.length ||
      catalogue.services.length !== plan.expected.services.length ||
      !isDeepStrictEqual({ ...catalogue, operations: [...catalogue.operations].sort(byOperation),
        services: [...catalogue.services].sort(byPin) }, plan.expected)) {
    throw Error('Incomplete or incompatible offline catalogue.');
  }
  return { format: 1, compatible: true, registered: false };
}
