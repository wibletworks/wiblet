// Private Test rehearsal. One instance per independently held stage and package.
// No authority is inferred from this model. Never accept a held turn over a wire.
import { isDeepStrictEqual as same } from 'node:util';
import { validatePlugins } from './validate.mts';

type Pin = ReturnType<typeof validatePlugins>[number];
type Scope = { installation: string; site: string; stage: 'test'; database: string; epoch: number;
  owner: string; ownerSpki: string; publisher: string; id: string };
type Receipt = { job: string; request: string; generation: number; proof: string; sourcePin: string };
type Copy = { pin: Pin; receipt: Receipt };
type Release = { generation: number; bundle: string };
type Active = Copy & { release: Release };
export type PackageStamp = { scope: Scope; revision: number; active: Active | null };
export type PackageDecision = PackageStamp & Copy & (
  | { action: 'install-off' | 'withdraw' }
  | { action: 'switch' | 'rollback'; release: Release }
);

// Projection of the successful signed stageExchange read. The host must wait
// for the transaction result before exposing it, never publish from compare().
type Confirmed = {
  stage: Pick<Scope, 'site'|'stage'|'database'|'epoch'|'owner'|'ownerSpki'> &
    { generation: number; sourcePin: string; active: boolean };
  job: Pick<Receipt,'job'|'request'|'generation'> & { epoch: number; owner: string; state: string };
  receipt: Omit<Receipt,'sourcePin'> & { packages: number };
  installed: Pin & { job: string; state: string; sourcePin: string };
};
type Turn = { decision: PackageDecision; confirmed?: Confirmed; disk?: Pin & { state: 'off' } };
type Entry = Copy & { used: boolean; withdrawn: boolean };

function check(value: unknown): asserts value {
  if (!value) throw Error('Package transition unavailable');
}
const hash = (s: string) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

function confirmed({ scope, pin, receipt }: PackageDecision, turn: Turn) {
  const { site, stage, database, epoch, owner, ownerSpki } = scope;
  const { job, request, generation, proof, sourcePin } = receipt;
  const evidence = turn.confirmed;
  check(evidence && positive(generation) && [job,request,proof,sourcePin].every(hash));
  check(same(evidence.stage, { site, stage, database, epoch, owner, ownerSpki, generation, sourcePin, active: true }) &&
    same(evidence.job, { job, request, generation: generation - 1, epoch, owner, state: 'spent' }) &&
    same(evidence.receipt, { job, request, generation, proof, packages: 1 }) &&
    same(evidence.installed, { ...pin, job, sourcePin, state: 'off' }) &&
    same(turn.disk, { ...pin, state: 'off' }));
}

export function stagePackages(input: Scope, held: () => Turn | undefined,
  current: () => { stamp: PackageStamp; disk: Pin & { state: 'off' } } | undefined) {
  const scope = structuredClone(input);
  check(scope.stage === 'test' && positive(scope.epoch) &&
    [scope.installation, scope.site, scope.database, scope.owner, scope.ownerSpki, scope.publisher, scope.id]
      .every(value => typeof value === 'string' && value.trim().length > 0));
  const copies = new Map<string, Entry>();
  let revision = 0, generation = 0, acquired = 0, active: Active | null = null;
  const stamp = (): PackageStamp => structuredClone({ scope, revision, active });

  function change(request: PackageDecision) {
    const decision = structuredClone(request);
    const turn = structuredClone(held());
    check(turn && same(turn.decision, decision));
    const { pin, receipt, action } = decision;
    check(same(decision.scope, scope) && decision.revision === revision && same(decision.active, active));
    check(pin.publisher === scope.publisher && pin.id === scope.id && Number.isSafeInteger(revision + 1));
    validatePlugins([], [...copies.values()].map(copy => copy.pin).concat(pin));
    const { job, request: identity, generation: issued, proof, sourcePin } = receipt;
    check(same(receipt, { job, request: identity, generation: issued, proof, sourcePin }));
    const prior = copies.get(pin.digest);
    if (prior) check(same(prior.pin, pin) && same(prior.receipt, receipt));
    if (action === 'install-off') {
      confirmed(decision, turn);
      if (prior) {
        check(!prior.withdrawn);
        return stamp();
      }
      check(copies.size < 32 && receipt.generation > acquired &&
        ![...copies.values()].some(copy => copy.receipt.job === receipt.job));
      copies.set(pin.digest, { pin, receipt, used: false, withdrawn: false });
      acquired = receipt.generation;
    } else if (action === 'withdraw') {
      // A missing or damaged file must never prevent revocation.
      check(prior);
      if (prior.withdrawn) return stamp();
      prior.withdrawn = true;
      if (active?.pin.digest === pin.digest) active = null;
    } else {
      check((action === 'switch' || action === 'rollback') && prior && !prior.withdrawn &&
        prior.used === (action === 'rollback') && active?.pin.digest !== pin.digest);
      const { release } = decision;
      check(same(release, { generation: release.generation, bundle: release.bundle }) &&
        positive(release.generation) && release.generation > generation && hash(release.bundle));
      confirmed(decision, turn);
      active = { pin, receipt, release };
      prior.used = true;
      generation = release.generation;
    }
    revision++;
    return stamp();
  }

  // For living documentation only. The reader independently supplies the
  // current approved selection under the same stage fence. Never expose jobs.
  function selected() {
    if (!active) return undefined;
    try {
      const view = structuredClone(current());
      if (active && same(view?.stamp, stamp()) && same(view?.disk, { ...active.pin, state: 'off' })) {
        return structuredClone(active.pin);
      }
    } catch { /* No current evidence means no active guide. */ }
    return undefined;
  }
  return { change, selected };
}
