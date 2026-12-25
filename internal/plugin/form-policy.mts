// Offline host model. All authority, schema, receipt and routing inputs come from
// independently verified host snapshots. Only the settings edit comes from UI.
type Stage = 'dev' | 'test' | 'production';
type Scope = Readonly<{ site: string; stage: Stage; plugin: string; pin: string }>;
type Form = Readonly<{ form: string; digest: string; fields: readonly string[] }>;
type Target = Scope & Pick<Form, 'form' | 'digest'>;
type Owner = Scope & { person: string; owner: boolean };
type Route = Target & { generation: number; approval: string };
type Edit = { form: string; digest: string; revision: number; alerts: boolean; fields: readonly string[] };
type Settings = Readonly<Edit>;
type Saved = Settings & { route?: Readonly<Route> };
type Event = Target & { receipt: string; eligible: boolean };
type Decision = Readonly<Event & { revision: number; status: 'off' | 'unavailable' | 'requested' }>;

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Form policy unavailable or changed.');
}
function id(s: string) {
  return typeof s === 'string' && /^[a-z][a-z0-9-]{0,60}$/.test(s) && !['constructor', 'prototype'].includes(s);
}
function hash(s: string) {
  return typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
}
function same(a: Scope, b: Scope) {
  return a.site === b.site && a.stage === b.stage && a.plugin === b.plugin && a.pin === b.pin;
}
function matches(a: Target, b: Target) {
  return same(a, b) && a.form === b.form && a.digest === b.digest;
}
function validRoute(target: Target, route?: Route): route is Route {
  return !!route && matches(target, route) && Number.isSafeInteger(route.generation)
    && route.generation > 0 && hash(route.approval);
}
function selection(keys: readonly string[], allowed?: readonly string[]) {
  check(Array.isArray(keys) && keys.length <= 50 && new Set(keys).size === keys.length);
  for (const key of keys) check(id(key) && key.length <= 60 && key !== 'wiblet-key' && (!allowed || allowed.includes(key)));
  return Object.freeze([...keys]);
}

/** One current, reviewed stage snapshot. In-memory only, no persistent authority. */
export function formPolicy(source: Scope, reviewed: readonly Form[]) {
  const { site, stage, plugin, pin } = source;
  const scope = Object.freeze({ site, stage, plugin, pin });
  check(id(scope.site) && id(scope.plugin) && ['dev', 'test', 'production'].includes(scope.stage) && hash(scope.pin));
  check(reviewed.length > 0 && reviewed.length <= 128);
  const forms = new Map<string, Form>();
  const settings = new Map<string, Saved>();
  const decisions = new Map<string, Decision>();
  for (const { form, digest, fields } of reviewed) {
    check(id(form) && hash(digest) && !forms.has(form) && fields.length > 0);
    forms.set(form, { form, digest, fields: selection(fields) });
    settings.set(form, { form, digest, revision: 0, alerts: false, fields: Object.freeze([]) });
  }
  check(new Set(reviewed.map(item => item.digest)).size === forms.size);

  function current(target: Target) {
    const item = settings.get(target.form);
    check(item && same(scope, target) && item.digest === target.digest);
    return item;
  }
  function read(owner: Owner, form: string): Settings {
    const item = settings.get(form);
    check(same(scope, owner) && owner.owner === true && typeof owner.person === 'string' && owner.person.trim() && item);
    const { digest, revision, alerts, fields } = item;
    return Object.freeze({ form, digest, revision, alerts, fields });
  }
  function save(owner: Owner, edit: Edit, approved?: Route): Settings {
    check(Object.keys(edit).length === 5 && ['alerts', 'digest', 'fields', 'form', 'revision'].every(key => Object.hasOwn(edit, key)));
    const { form, digest, revision, alerts } = edit;
    const before = read(owner, form);
    check(before.digest === digest && before.revision === revision && typeof alerts === 'boolean'
      && Number.isSafeInteger(revision + 1));
    const fields = selection(edit.fields, forms.get(form)!.fields);
    const target = { ...scope, form, digest };
    let route: Route | undefined;
    if (alerts) {
      check(validRoute(target, approved));
      route = Object.freeze({ ...target, generation: approved.generation, approval: approved.approval });
    }
    settings.set(form, { form, digest, revision: revision + 1, fields, alerts, route });
    return read(owner, form);
  }
  // A ceiling on requested field IDs only. Never an authorisation or row reader.
  function projection(target: Target, revision: number, granted: readonly string[]) {
    const item = current(target);
    check(item.revision === revision);
    return Object.freeze(item.fields.filter(key => granted.includes(key)));
  }
  function ready(item: Saved, target: Target, route?: Route) {
    return !!item.route && validRoute(target, route) && route.generation === item.route.generation
      && route.approval === item.route.approval;
  }
  // Call only at first acceptance or with a previously recorded receipt.
  function accept(event: Event, route?: Route) {
    const item = current(event);
    const { form, digest, receipt, eligible } = event;
    check(typeof receipt === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(receipt) && typeof eligible === 'boolean');
    const prior = decisions.get(receipt);
    if (prior) {
      check(matches(prior, event) && prior.eligible === eligible);
      return { decision: prior, enqueue: false };
    }
    const status = !eligible || !item.alerts ? 'off' : ready(item, event, route) ? 'requested' : 'unavailable';
    const decision: Decision = Object.freeze({ ...scope, form, digest, receipt, eligible, revision: item.revision, status });
    decisions.set(receipt, decision);
    return { decision, enqueue: status === 'requested' };
  }
  // Necessary condition only. The worker still needs a pending job and current service grant.
  function stillApproved(event: Event, route?: Route) {
    const prior = decisions.get(event.receipt);
    const item = current(event);
    return !!prior && prior.status === 'requested' && matches(prior, event) && event.eligible === true
      && prior.revision === item.revision && ready(item, event, route);
  }
  return { read, save, projection, accept, stillApproved };
}
