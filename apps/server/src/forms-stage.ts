import { isDeepStrictEqual as same } from 'node:util';
import { forms111, testFormsPin } from '../../../internal/bridge/forms-pin.ts';
import { installedOff } from '../../../internal/plugin/store.mts';
import { previewBinding } from '../../../internal/plugin/provider-preview.mts';
import { changeIntake, type IntakeApproval, changePackage, withPackageLease, type Host } from '../../../internal/plugin/stage-host.mts';
import type { PackageDecision, PackageStamp } from '../../../internal/plugin/stage-transition.mts';
import type { Value } from '../../../internal/persistence/gateway.ts';
import { formsGuideReviews } from './forms-manual-index.ts';
import { guideSeal, installedManual, type GuideRegistry } from './installed-manual.ts';

type Scope = PackageStamp['scope'];
type Preview = Parameters<typeof previewBinding>;
export interface TestFormsInstallation {
  store: string;
  scope: Scope;
  // Supplied by the authenticated Keeper, including current owner, signed SDK
  // exchange and publication checks. Never accept this object from HTTP.
  host: Host;
  selected(value: Value): Promise<PackageStamp | undefined>;
}

export function installedTestForms(input: TestFormsInstallation) {
  const { store, host } = input;
  const scope = structuredClone(input.scope);
  const review = structuredClone(formsGuideReviews.find(r => r.pin.digest === forms111)!);
  if (!testFormsPin(review.pin) || scope.stage !== 'test' || scope.id !== review.pin.id ||
      scope.publisher !== review.pin.publisher) throw Error('Invalid Forms installation');
  async function stored() {
    if (!(await installedOff(store)).some(item => same(item,{ ...review.pin, state:'off' })))
      throw Error('Reviewed package unavailable');
  }
  const registry: GuideRegistry = {
    async withCurrent(value, site, stage, use) {
      if (stage !== 'test' || site !== scope.site) return;
      const stamp = structuredClone(await input.selected(value));
      if (!stamp?.active || !same(stamp.scope,scope) || !same(stamp.active.pin,review.pin)) return;
      const { generation, bundle } = stamp.active.release;
      return withPackageLease(host,stamp,async () => {
        const result = await use({ site, stage, generation, release: bundle, state:'active',
          pin:structuredClone(review.pin), guideSeal:guideSeal(review) });
        if (!same(await input.selected(value),stamp)) throw Error('Forms selection changed');
        return result;
      });
    },
  };
  return {
    registry,
    manual: installedManual(store,[review],registry),
    // Record only a completed SDK delivery. Never install by copying a guide
    // or deriving permission from the existence of a directory.
    async record(command: PackageDecision) {
      const decision = structuredClone(command);
      if (!same(decision.scope,scope) || !same(decision.pin,review.pin)) throw Error('Forms approval mismatch');
      if (decision.action !== 'withdraw') await stored();
      return changePackage(host,decision);
    },
    async intake(input: IntakeApproval) {
      const approval = structuredClone(input);
      if (!same(approval.decision.scope,scope) || !same(approval.decision.pin,review.pin))
        throw Error('Forms intake approval mismatch');
      if (approval.action === 'open-submissions') await stored();
      return changeIntake(host,approval);
    },
    async provider(preview: Preview[0], selection: NonNullable<Preview[1]>[number]) {
      const choice = structuredClone(selection);
      const { installation,site,stage,database,epoch } = scope;
      if (preview.store !== store || !same(choice.consumer,{ ...review.pin,contract:1 }) ||
          !same(preview.scope,{ installation,site,stage,database,epoch,generation:choice.generation }))
        return { status:'unavailable' } as const;
      return previewBinding(preview,[choice]);
    },
  };
}
