import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { withInputSchema, type Binding, type Descriptor } from '../../../internal/operations/catalogue.mts';
import { resourceInventory, registeredService, type HeldResource, type ResourceScope } from '../../../internal/operations/registration.mts';
import { defineOperation, type AuthenticatedPrincipal, type OperationHost } from './mcp/dispatch.ts';

// One Test recipe. A source requests independent review of a participant, never a guessed identity.
type Target = Readonly<{ installation: string; workspace: string; site: string; stage: 'test'; instance: string; digest: string }>;
type Fact = Readonly<{ event: string; record: string; slot: string; generation: number }>;
type Rule = Readonly<{ rule: string; version: number; owner: string; grant: string; recipient: string }>;
type Item = Fact & Rule & { ref: string };
type Claim = { actor: string; sponsor: string; grant: string; client: string; request: string };
type Access = Pick<HeldResource<unknown>, 'scope' | 'saved'> & { expires: number; grant: string; client: string };
export interface ReviewPolicy {
  // Resolve the source and rule in the same transaction. Also called to check the pin before each use.
  activation(target: Target, fact: Fact): Rule | null;
  // Re-read identity, sponsor, client and action rights from the locked host. No ambient defaults.
  access(target: Target, principal: AuthenticatedPrincipal, descriptor: Descriptor): Access | null;
  // Current source, participant consent, exact assignment, rule, owner and workload grant.
  visible(target: Target, principal: AuthenticatedPrincipal, item: Item): boolean;
  // Host-owned proof for this exact intent. No caller-provided success flag.
  manage?(target: Target, principal: AuthenticatedPrincipal): boolean;
  receipt(target: Target, item: Item, claim: Readonly<Claim>, principal: AuthenticatedPrincipal): 'linked' | 'dismissed' | null;
}
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const valid = (v: unknown) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(v);
const positive = (v: number) => Number.isSafeInteger(v) && v > 0;
const labels = {
  status: 'Inspect the source contact review workflow and revision.',
  pause: 'Hold this source workflow and skip new requests until resumed.',
  resume: 'Resume previously held work after review. Skipped requests remain excluded.',
  inbox: 'List current contact review requests. Read does not mean resolved.',
  inspect: 'Check one review request and its current outcome.',
  read: 'Mark one review request read without resolving it.',
  claim: 'Reserve a contact review once. Reuse the request ID. No contact link is created.',
  reconcile: 'Check the original review receipt. Never repeat a contact change.',
};
type Action = keyof typeof labels;
const control = (action: Action) => action === 'status' || action === 'pause' || action === 'resume';
type Input = { expected?: number; ref?: string; request?: string };
type View = { ref: string; read: boolean; state: string };
type Output = { status: 'ok'; paused: boolean; revision: number } | { status: 'unavailable' } | { status: 'ok'; items: View[] };
const actions = Object.keys(labels) as Action[];
const word = { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,120}$' };
const contracts = actions.map(action => {
  const keys = control(action) ? action === 'status' ? [] : ['expected'] : action === 'inbox' ? [] : action === 'claim' ? ['ref','request'] : ['ref'];
  const inputSchema = { type: 'object' as const, additionalProperties: false as const, required: keys,
    properties: Object.fromEntries(keys.map(k => [k, k === 'expected' ? { type: 'integer', minimum: 1 } : word])) };
  const read = action === 'status' || action === 'inbox' || action === 'inspect';
  const binding: Binding = withInputSchema({
    owner: 'core', id: 'core.contact_review.' + action, major: 1, revision: hash(['contact-review', action, 1]),
    kind: read ? 'read' : control(action) ? 'settings' : action === 'reconcile' ? 'recover' : 'act', target: 'stage-record',
    purpose: labels[action], input: action + '-v1', output: control(action) ? 'workflow-setting-v1' : 'review-state-v1', errors: 'unavailable-v1',
    checks: ['source','recipient','sponsor','rule','grant'], preconditions: ['current generation','test'],
    retry: read ? 'read' : action === 'reconcile' ? 'reconcile' : 'same-key', retention: 'Through replay and restore window',
    jobs: 'durable', preview: null, verify: control(action) ? 'core.contact_review.status' : 'core.contact_review.inspect', reverse: null, guide: 'docs/plugins/contact-obligations.md',
  }, inputSchema);
  function decode(raw: unknown): Input | undefined {
    if (!raw || typeof raw !== 'object' || Object.getPrototypeOf(raw) !== Object.prototype ||
        Reflect.ownKeys(raw).length !== keys.length) return;
    const input: Record<string,string> = {};
    for (const k of keys) {
      const d = Object.getOwnPropertyDescriptor(raw, k);
      if (!d?.enumerable || !('value' in d) || (k === 'expected' ? !positive(d.value) : !valid(d.value))) return;
      input[k] = d.value;
    }
    return Object.freeze(input);
  }
  return { action, binding, inputSchema, decode };
});
export const reviewBindings = Object.freeze(contracts.filter(c => !control(c.action)).map(c => c.binding));
export const reviewControls = Object.freeze(contracts.filter(c => control(c.action)).map(c => c.binding));

export function contactObligations(db: DatabaseSync, source: Target, policy: ReviewPolicy) {
  const { installation, workspace, site, stage, instance, digest } = source;
  if (stage !== 'test' || ![installation, workspace, site, instance].every(valid) || !/^[a-f0-9]{64}$/.test(digest))
    throw Error('Invalid review target');
  const target = Object.freeze({ installation, workspace, site, stage, instance, digest });
  const tenant = hash([installation, workspace, site, stage, instance]);
  db.exec(`
    CREATE TABLE IF NOT EXISTS review_switch (
      target TEXT PRIMARY KEY, revision INTEGER NOT NULL, paused INTEGER NOT NULL, last TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS review_events (
      tenant TEXT, event TEXT, identity TEXT NOT NULL, PRIMARY KEY(tenant,event)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS review_intents (
      tenant TEXT, subject TEXT, generation INTEGER, ref TEXT UNIQUE NOT NULL,
      item TEXT, seen INTEGER NOT NULL DEFAULT 0, claim TEXT, outcome TEXT,
      PRIMARY KEY(tenant,subject,generation)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS review_claims (
      tenant TEXT, actor TEXT, request TEXT, ref TEXT UNIQUE NOT NULL, PRIMARY KEY(tenant,actor,request)
    ) STRICT;
  `);
  const switchKey = hash([tenant,digest]);
  db.prepare('INSERT OR IGNORE INTO review_switch VALUES (?,1,0,NULL)').run(switchKey);
  const setting = () => db.prepare('SELECT revision,paused,last FROM review_switch WHERE target=?').get(switchKey)!;
  // Supply only trusted, immutable IDs from the source write. Throwing aborts that write.
  function record(input: Fact) {
    if (!db.isTransaction || ![input.event,input.record,input.slot].every(valid) || !positive(input.generation))
      throw Error('Invalid source transaction');
    const { event, record, slot, generation } = input;
    const fact = Object.freeze({ event, record, slot, generation });
    const subject = hash([record, slot]);
    const identity = hash([digest,subject,generation]);
    const prior = db.prepare('SELECT identity FROM review_events WHERE tenant=? AND event=?').get(tenant,event);
    if (prior && prior.identity !== identity) throw Error('Conflicting review event');
    if (prior) return;
    db.prepare('INSERT INTO review_events VALUES (?,?,?)').run(tenant,event,identity);
    if (db.prepare('SELECT 1 FROM review_intents WHERE tenant=? AND subject=? AND generation>=?')
      .get(tenant,subject,generation)) return;
    const ref = randomUUID();
    const active = setting().paused ? null : policy.activation(target, fact);
    let item = null;
    if (active) {
      const { rule, version, owner, grant, recipient } = active;
      if (![rule,owner,grant,recipient].every(valid) || !positive(version)) throw Error('Invalid review rule');
      item = JSON.stringify({ ...fact, ref, rule, version, owner, grant, recipient, digest });
    }
    // Even an inactive generation supersedes older work. Enabling later cannot backfill it.
    db.prepare('INSERT INTO review_intents(tenant,subject,generation,ref,item) VALUES (?,?,?,?,?)')
      .run(tenant,subject,generation,ref,item);
  }

  function visible(principal: AuthenticatedPrincipal, item: Item) {
    if (item.recipient !== principal.agent || policy.visible(target,principal,item) !== true) return false;
    const { event, record, slot, generation } = item;
    const rule = policy.activation(target,Object.freeze({ event, record, slot, generation }));
    return !!rule && rule.rule === item.rule && rule.version === item.version && rule.owner === item.owner &&
      rule.grant === item.grant && rule.recipient === item.recipient;
  }

  const management = new Set(reviewControls.map(b => b.id));
  function allowedFor(principal: AuthenticatedPrincipal, descriptor: Descriptor, a: Access) {
    const { scope } = a;
    return scope.installation === installation && principal.installation === installation &&
      principal.workspace === workspace && principal.site === site && principal.stage === stage &&
      a.grant === principal.grant && a.client === principal.client &&
      principal.agent === scope.agent && principal.sponsor === scope.sponsor &&
      scope.workspace === workspace && scope.site === site && scope.stage === stage && scope.destination === stage &&
      scope.resource === 'contact-review' && scope.source.kind === 'plugin' && scope.source.binding === instance &&
      scope.source.packageDigest === digest &&
      (management.has(descriptor.id) ? policy.manage?.(target,principal) === true : setting().paused === 0) &&
      Number.isSafeInteger(a.expires) && a.expires > Date.now() && !!a.saved?.expires && a.saved.expires > Date.now();
  }

  type Tx = { principal: AuthenticatedPrincipal; checked: Item[] };
  const host: OperationHost<Tx, Input> = {
    async hold(principal, descriptor, _selector, use) {
      if (db.isTransaction) throw Error('Busy');
      db.exec('BEGIN IMMEDIATE');
      try {
        const transaction: Tx = { principal, checked: [] };
        const read = () => policy.access(target, principal, descriptor);
        const a = read();
        if (!a) throw Error('Unavailable');
        const snapshot = JSON.stringify(a);
        const { scope } = a;
        const allowed = () => {
          const current = read();
          return !!current && JSON.stringify(current) === snapshot && transaction.checked.every(item => visible(principal,item)) &&
            allowedFor(principal,descriptor,current);
        };
        const result = await use({ transaction, scope, saved: a.saved, grant: a.grant, client: a.client,
          now: Date.now, allowed: async () => allowed() });
        if (!allowed()) throw Error('Expired review authority');
        db.exec('COMMIT');
        return result;
      } finally { if (db.isTransaction) db.exec('ROLLBACK'); }
    },
  };

  function execute(action: Action, tx: Tx, input: Input): Output {
    const { principal: p } = tx;
    if (control(action)) {
      const row = setting();
      if (action !== 'status') {
        const expected = input.expected!;
        const stamp = hash([p.agent,p.sponsor,p.client,p.grant,action,expected]);
        if (row.last !== stamp) {
          const paused = action === 'pause' ? 1 : 0;
          if (row.revision !== expected || row.paused === paused || !positive(expected + 1)) return { status: 'unavailable' };
          db.prepare('UPDATE review_switch SET revision=revision+1,paused=?,last=? WHERE target=?').run(paused,stamp,switchKey);
        }
      }
      const now = setting();
      return { status: 'ok', paused: now.paused === 1, revision: Number(now.revision) };
    }
    const items: View[] = [];
    const rows = db.prepare(`SELECT * FROM review_intents i WHERE tenant=? AND item IS NOT NULL
      AND (? IS NULL OR ref=?) AND NOT EXISTS (SELECT 1 FROM review_intents newer
        WHERE newer.tenant=i.tenant AND newer.subject=i.subject AND newer.generation>i.generation)
      ORDER BY i.rowid DESC`).all(tenant,input.ref ?? null,input.ref ?? null);
    for (const row of rows) {
      const item: Item & { digest: string } = Object.freeze(JSON.parse(String(row.item)));
      if (item.digest !== digest || !visible(p,item)) continue;
      if (action === 'inbox' && row.outcome) continue;
      tx.checked.push(item);
      const ref = item.ref;
      let state = row.outcome ? String(row.outcome) : row.claim ? 'unknown' : 'pending';
      if (action === 'read') db.prepare('UPDATE review_intents SET seen=1 WHERE tenant=? AND ref=?').run(tenant,ref);
      if (action === 'claim') {
        const claim = JSON.stringify({ actor: p.agent, sponsor: p.sponsor, grant: p.grant, client: p.client, request: input.request! });
        if (row.claim && row.claim !== claim) return { status: 'unavailable' };
        if (!row.claim) {
          if (!db.prepare('INSERT INTO review_claims VALUES (?,?,?,?) ON CONFLICT DO NOTHING')
            .run(tenant,p.agent,input.request!,ref).changes) return { status: 'unavailable' };
          db.prepare('UPDATE review_intents SET claim=? WHERE tenant=? AND ref=?').run(claim,tenant,ref);
          state = 'unknown';
        }
      }
      if (action === 'reconcile' && row.claim && !row.outcome) {
        const claim: Claim = Object.freeze(JSON.parse(String(row.claim)));
        if (claim.actor !== p.agent || claim.sponsor !== p.sponsor || claim.grant !== p.grant || claim.client !== p.client)
          return { status: 'unavailable' };
        const outcome = policy.receipt(target,item,claim,p);
        if (outcome === 'linked' || outcome === 'dismissed') {
          db.prepare('UPDATE review_intents SET outcome=? WHERE tenant=? AND ref=?').run(outcome,tenant,ref);
          state = outcome;
        }
      }
      items.push({ ref, state, read: row.seen === 1 || action === 'read' });
    }
    return items.length || action === 'inbox' ? { status: 'ok', items } : { status: 'unavailable' };
  }
  const services = contracts.filter(c => !control(c.action) || policy.manage).map(({ action, ...contract }) => {
    const service = { ...contract, run: async (tx: Tx, _: ResourceScope, input: Input) => execute(action,tx,input),
      project: (output: Output) => output };
    return { action, direct: registeredService(service.binding,service), operation: defineOperation({ ...service, hold: host.hold }) };
  });
  // Only a directory provider inside the same writer transaction may use this selector.
  function claimed(p: AuthenticatedPrincipal, ref: string) {
    if (!db.isTransaction || !valid(ref)) return null;
    const row = db.prepare(`SELECT claim,item FROM review_intents i WHERE tenant=? AND ref=? AND claim IS NOT NULL
      AND outcome IS NULL AND NOT EXISTS (SELECT 1 FROM review_intents n WHERE n.tenant=i.tenant
      AND n.subject=i.subject AND n.generation>i.generation)`).get(tenant,ref);
    if (!row) return null;
    const item: Item & { digest: string } = Object.freeze(JSON.parse(String(row.item)));
    const c: Claim = JSON.parse(String(row.claim));
    if (item.digest !== digest || c.actor !== p.agent || c.sponsor !== p.sponsor || c.client !== p.client ||
      c.grant !== p.grant || !visible(p,item)) return null;
    const descriptor = services.find(s => s.action === 'claim')!.direct.descriptor;
    const a = policy.access(target,p,descriptor);
    return a && allowedFor(p,descriptor,a) &&
      resourceInventory(reviewBindings).visible(a.scope,a.saved,Date.now()).some(d => d.fingerprint === descriptor.fingerprint)
      ? item : null;
  }
  return { record, claimed, operations: services.map(s => s.operation),
    async call(principal: AuthenticatedPrincipal, action: Action, raw: unknown) {
      principal = Object.freeze({ ...principal });
      const service = services.find(s => s.action === action)?.direct;
      if (!service) return { status: 'denied' } as const;
      return service.call(use => host.hold(principal,service.descriptor,{ action: 'list' },use),raw);
    } };
}
