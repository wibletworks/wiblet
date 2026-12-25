// Offline host policy. Inputs other than the notice come from the host, never a plugin.
export type Scope = Readonly<{ site: string; stage: string }>;
export type Pin = Readonly<{
  publisher: string; id: string; version: string; digest: string; contract: 1;
}>;
const capability = { service: 'email.transactional', major: 1 } as const;
const purpose = { purpose: 'submission.notice', recipient: 'office', template: 'submission.notice.v1' } as const;
const use = { ...capability, ...purpose };
export const notice = Object.freeze({ uses: capability.service, major: capability.major, ...purpose });
export type Notice = typeof notice;
type Offer = typeof capability & { secret: string; sender: string };

// Project the role from the same validated snapshot as pin. No settings values or endpoints.
export type Registration = Scope & Readonly<{
  pin: Pin; installed: boolean; enabled: boolean;
}> & (
  | { uses: readonly [typeof use]; provides?: never }
  | { provides: readonly [Offer]; uses?: never }
);
export type Binding = Scope & typeof capability & Readonly<{ provider: Pin; generation: number }>;
export type Grant = Binding & typeof purpose & Readonly<{
  consumer: Pin; right: 'notify'; sender: string; secret: string;
}>;
export type Registry = Scope & Readonly<{
  generation: number;
  registrations: readonly Registration[];
  bindings: readonly Binding[];
  ownerGrants: readonly Grant[];
}>;

// One trusted, globally unique job UUID per accepted event and notice. Never supplied by a visitor.
export type Event = Scope & Readonly<{ event: string; job: string; consumer: Pin }>;
export type Intent = Event & Readonly<{
  status: 'queued'; provider: Pin; generation: number; notice: Notice;
}>;
export type Decision = Intent | (Event & Readonly<{ status: 'off' | 'unavailable' }>);
export type DispatchRequest = Omit<Intent, 'status'>;

const name = (s: string) => typeof s === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(s)
  && s !== 'constructor' && s !== 'prototype';
const opaque = (s: string) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(s);
const sameScope = (a: Scope, b: Scope) => a.site === b.site && a.stage === b.stage;
const matches = (a: Pin, b: Pin) => a.publisher === b.publisher && a.id === b.id
  && a.version === b.version && a.digest === b.digest && a.contract === b.contract;

function valid(pin: Pin) {
  return pin.contract === 1 && name(pin.publisher) && pin.publisher.length <= 61
    && name(pin.id) && pin.id.length <= 61 && pin.id !== 'site'
    && typeof pin.version === 'string' && /^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(pin.version)
    && typeof pin.digest === 'string' && /^[a-f0-9]{64}$/.test(pin.digest);
}

function copy({ publisher, id, version, contract, digest }: Pin): Pin {
  return Object.freeze({ publisher, id, version, contract, digest });
}

// Closed, flat JSON vocabulary. Never forward the caller's object.
function exact(input: unknown, expected: object) {
  return !!input && typeof input === 'object' && !Array.isArray(input)
    && Object.keys(input).length === Object.keys(expected).length
    && Object.entries(expected).every(([key, value]) =>
      Object.hasOwn(input, key) && (input as Record<string, unknown>)[key] === value);
}

function active(registry: Registry, pin: Pin) {
  const candidates = registry.registrations.filter(r => sameScope(r, registry) && r.pin.id === pin.id);
  const [r] = candidates;
  if (candidates.length === 1 && r && r.installed === true && r.enabled === true
    && valid(pin) && matches(pin, r.pin)) return r;
}

// This profile admits a single major. Count duplicates before checking compatibility or readiness.
function resolve(registry: Registry, event: Event, input: unknown) {
  if (!sameScope(registry, event) || !exact(input, notice)
    || !Number.isSafeInteger(registry.generation) || registry.generation < 1) return;
  const consumer = active(registry, event.consumer);
  if (consumer?.provides || consumer?.uses?.length !== 1 || !exact(consumer.uses[0], use)) return;

  const bindings = registry.bindings.filter(b => sameScope(b, event) && b.service === capability.service);
  const [binding] = bindings;
  if (bindings.length !== 1 || !binding || binding.generation !== registry.generation
    || binding.major !== capability.major) return;
  const provider = active(registry, binding.provider);
  if (provider?.uses || provider?.provides?.length !== 1) return;
  const [offer] = provider.provides;
  if (!offer || !name(offer.sender) || !name(offer.secret) || offer.sender === offer.secret
    || !exact(offer, { ...capability, sender: offer.sender, secret: offer.secret })) return;

  const grants = registry.ownerGrants.filter(g => sameScope(g, event) && g.consumer.id === event.consumer.id
    && g.service === capability.service && g.purpose === purpose.purpose);
  const [grant] = grants;
  if (grants.length !== 1 || !grant || grant.right !== 'notify' || grant.generation !== binding.generation
    || grant.major !== capability.major || grant.recipient !== purpose.recipient || grant.template !== purpose.template
    || grant.sender !== offer.sender || grant.secret !== offer.secret
    || !matches(grant.consumer, event.consumer) || !matches(grant.provider, binding.provider)) return;
  return binding;
}

function checkEvent(event: Event) {
  if (!opaque(event.site) || !opaque(event.stage) || !opaque(event.event) || !valid(event.consumer)
    || typeof event.job !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(event.job)) {
    throw new Error('Invalid host event');
  }
}

// Call under the future event transaction. Only a fresh insert permits "new". Replays never enqueue.
export function decide(registry: Registry, event: Event, enabled: boolean, input: unknown, prior: Decision | 'new') {
  checkEvent(event);
  if (prior !== 'new') {
    if (!prior || !sameScope(prior, event) || prior.event !== event.event || prior.job !== event.job
      || !matches(prior.consumer, event.consumer)) throw new Error('Conflicting event');
    return { decision: prior, enqueue: false };
  }
  const { site, stage, event: id, job } = event;
  const source = { site, stage, event: id, job, consumer: copy(event.consumer) };
  const binding = enabled === true && resolve(registry, event, input);
  const decision: Decision = binding
    ? Object.freeze({ ...source, status: 'queued', provider: copy(binding.provider), generation: binding.generation, notice })
    : Object.freeze({ ...source, status: enabled === true ? 'unavailable' : 'off' });
  return { decision, enqueue: decision.status === 'queued' };
}

// Only for a claimed, still-pending job. The worker supplies its independently loaded event.
export function request(registry: Registry, event: Event, enabled: boolean, decision: Decision): DispatchRequest | undefined {
  checkEvent(event);
  if (enabled !== true || decision.status !== 'queued' || !sameScope(event, decision) || event.event !== decision.event
    || event.job !== decision.job || !matches(event.consumer, decision.consumer)) return;
  const binding = resolve(registry, event, decision.notice);
  if (!binding || decision.generation !== binding.generation || !matches(binding.provider, decision.provider)) return;
  return Object.freeze({
    site: event.site, stage: event.stage, event: event.event, job: event.job, consumer: copy(event.consumer),
    provider: copy(binding.provider), generation: binding.generation, notice,
  });
}
