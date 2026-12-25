// Host-side contract exercise only. The caller owns a single transaction and must abort on error.
import { decide, notice, request } from '../../internal/plugin/providers.mts';

function check(ok) {
  if (!ok) throw new Error('Inconsistent notice admission');
}

function authentic(input, event, authenticated) {
  check(authenticated === true && event.consumer.id === 'forms');
  check(input && typeof input === 'object' && !Array.isArray(input)
    && Object.keys(input).length === Object.keys(notice).length
    && Object.entries(notice).every(([key, value]) => Object.hasOwn(input, key) && input[key] === value));
}

// tx.one runs parameterised SQL and returns the first row, or undefined.
// "fresh" is trusted evidence from the entry operation, never an assertion from a plugin.
export async function record(tx, { registry, event, authenticated, fresh, enabled, input, render }) {
  authentic(input, event, authenticated);
  const scope = await tx.one('SELECT site, stage FROM trial_scope WHERE singleton = 1');
  check(scope && event.stage === scope.stage && event.site === scope.site
    && registry.stage === scope.stage && registry.site === scope.site);
  const inserted = fresh === true && await tx.one(
    'INSERT INTO trial_entries(event, job) VALUES ($1, $2) ON CONFLICT(event) DO NOTHING RETURNING event',
    event.event, event.job);
  if (!inserted) {
    const prior = await tx.one(
      'SELECT n.decision, n.status FROM trial_notices n JOIN trial_entries e ON n.event = e.event WHERE e.event = $1 AND e.job = $2',
      event.event, event.job);
    check(prior);
    const { decision } = decide(registry, event, enabled, input, JSON.parse(prior.decision));
    check(prior.status === decision.status);
    return { status: decision.status, intent: false };
  }

  let { decision } = decide(registry, event, enabled, input, 'new');
  let payload = null;
  if (decision.status === 'queued') {
    const selected = request(registry, event, enabled, decision);
    // A missing approved address or provider cannot produce a dispatchable intent.
    const prepared = selected && render(selected);
    if (prepared === undefined) {
      const { site, stage, event: id, job, consumer } = decision;
      decision = { site, stage, event: id, job, consumer, status: 'unavailable' };
    } else {
      check(typeof prepared === 'string' && prepared.length > 0 && Buffer.byteLength(prepared) <= 65536);
      payload = prepared;
    }
  }
  await tx.one('INSERT INTO trial_notices(event, status, decision, payload) VALUES ($1, $2, $3, $4)',
    event.event, decision.status, JSON.stringify(decision), payload);
  return { status: decision.status, intent: payload !== null };
}
