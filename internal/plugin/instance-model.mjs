// Offline host model. The catalogue, owner proof, clock and comparison digest
// come from trusted adapters. No visitor, package or project gets this object.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

function check(ok) {
  if (!ok) throw new Error('Invalid or stale instance operation');
}
function shape(value, keys) {
  check(value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k)));
}
function id(s) {
  check(typeof s === 'string' && /^[a-z][a-z0-9-]{0,60}$/.test(s));
}
function digest(s) {
  check(typeof s === 'string' && /^[a-f0-9]{64}$/.test(s));
}
function fingerprint(values) {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}
function settings(value) {
  shape(value,['rush','alerts']);
  check(Number.isInteger(value.rush) && value.rush >= 1 && value.rush <= 60 &&
    typeof value.alerts === 'boolean');
  return Object.freeze({ rush:value.rush, alerts:value.alerts });
}

export function instanceModelV1(catalogue, stageKey, clock) {
  shape(catalogue,['scope','instances','placements']);
  const { scope,instances,placements } = structuredClone(catalogue);
  shape(scope,['site','stage','installation','publisher','plugin','contract','version','pin','release','generation','candidate']);
  const { site,stage,installation,publisher,plugin,contract,version,pin,release,generation,candidate } = scope;
  [site,installation,publisher,plugin,release].forEach(id);
  check(Number.isSafeInteger(contract) && contract > 0);
  check(['dev','test','production'].includes(stage) && typeof version === 'string' &&
    /^\d+\.\d+\.\d+$/.test(version) && Number.isSafeInteger(generation) && generation > 0);
  digest(pin);
  digest(candidate);
  Object.freeze(scope);
  const binding = fingerprint(['installation/v1',site,stage,installation,publisher,plugin,contract,version,pin,release,generation,candidate]);
  check(Buffer.isBuffer(stageKey) && stageKey.length === 32);
  const key = Buffer.from(stageKey);
  let previous = 0;
  function now() {
    const time = clock();
    check(Number.isInteger(time) && time >= previous && time <= 0xffffffff);
    previous = time;
    return time;
  }

  const states = new Map(), slots = new Map(), receipts = new Map();
  const defaults = [Object.freeze({ revision:0, rush:60, alerts:false })];
  check(Array.isArray(instances) && instances.length && Array.isArray(placements) && placements.length);
  for (const item of instances) {
    shape(item,['instance','schema','operation']);
    id(item.instance);
    digest(item.schema);
    digest(item.operation);
    check(!states.has(item.instance));
    states.set(item.instance,{ item:Object.freeze(item), times:[], history:[
      Object.freeze({ revision:0, defaults:0, rush:60, alerts:false })
    ] });
  }
  const pages = new Map(), paths = new Map();
  for (const slot of placements) {
    shape(slot,['placement','page','path','file','instance']);
    const { placement,page,path,file,instance } = slot;
    id(placement);
    id(page);
    digest(file);
    check(typeof path === 'string' && /^\/(?:[a-z0-9-]+\/)*[a-z0-9-]*$/.test(path));
    check(!slots.has(placement) && states.has(instance));
    const identity = JSON.stringify([page,file]);
    check(!pages.has(path) || pages.get(path) === identity);
    check(!paths.has(page) || paths.get(page) === path);
    pages.set(path,identity);
    paths.set(page,path);
    const item = states.get(instance).item;
    const source = Object.freeze({ ...scope,...item,...slot });
    const seal = fingerprint(['placement/v1',binding,instance,item.schema,item.operation,placement,page,path,file]);
    slots.set(placement,{ source,seal });
  }

  // Owner proofs are authenticated upstream, bound to one target and exact edit.
  function edit(proof, change) {
    shape(proof,['binding','owner','expires','instance','schema','revision','defaults','value']);
    check(proof.binding === binding && proof.owner === true && Number.isSafeInteger(proof.expires)
      && proof.expires > now() && proof.defaults === defaults.at(-1).revision);
    const base = defaults.at(-1);
    const chosen = change === null ? null : settings(change);
    check(proof.value === (chosen ? fingerprint([chosen.rush,chosen.alerts]) : 'inherit'));
    if (proof.instance === null) {
      check(proof.schema === null && proof.revision === base.revision && chosen);
      defaults.push(Object.freeze({ revision:base.revision+1,...chosen }));
      return defaults.at(-1);
    }
    const state = states.get(proof.instance);
    check(state && proof.schema === state.item.schema && proof.revision === state.history.at(-1).revision);
    const { rush,alerts } = chosen ?? base;
    state.history.push(Object.freeze({ revision:proof.revision+1, defaults:base.revision,
      inherited:chosen === null, rush,alerts }));
    return state.history.at(-1);
  }

  function tag(slot, payload) {
    return createHmac('sha256',key).update('wiblet/instance-attempt/v1/').update(slot.seal)
      .update(payload).digest().subarray(0,24);
  }
  function issue(placement) {
    const slot = slots.get(placement);
    check(slot);
    const payload = Buffer.alloc(20);
    payload.writeUInt32BE(now());
    randomBytes(16).copy(payload,4);
    return 'i1_' + Buffer.concat([payload,tag(slot,payload)]).toString('base64url');
  }
  function accept(placement, token, comparison) {
    const slot = slots.get(placement);
    check(slot && typeof token === 'string' && /^i1_[A-Za-z0-9_-]{59}$/.test(token));
    const bytes = Buffer.from(token.slice(3),'base64url');
    check(bytes.toString('base64url') === token.slice(3) &&
      timingSafeEqual(tag(slot,bytes.subarray(0,20)),bytes.subarray(20)));
    const time = now(), age = time - bytes.readUInt32BE();
    check(age >= 0 && age < 86400);
    digest(comparison);
    const prior = receipts.get(token);
    if (prior) {
      check(prior.comparison === comparison);
      return { receipt:prior.receipt, fresh:false };
    }
    const state = states.get(slot.source.instance);
    const policy = state.history.at(-1);
    state.times = state.times.filter(t => time-t < 60);
    const count = state.times.push(time);
    const aside = count > policy.rush;
    // A preference can only request a separate exact-instance authority check.
    const receipt = Object.freeze({ id:randomUUID(), source:slot.source, policy, time, count, aside,
      decision:aside ? 'held' : policy.alerts ? 'check-grant' : 'off' });
    receipts.set(token,{ comparison,receipt });
    return { receipt,fresh:true };
  }
  return Object.freeze({ binding, edit, issue, accept });
}
