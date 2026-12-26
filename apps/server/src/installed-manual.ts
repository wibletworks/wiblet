// The central host owns the stage lock, registry and consent. This module
// can materialise a held release but cannot select, persist or activate one.
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { isDeepStrictEqual } from 'node:util';
import type { Value } from '../../../internal/persistence/gateway.ts';
import { captureStoredPackage, installedOff } from '../../../internal/plugin/store.mts';
import type { ManualCatalogue, ManualPin, PackageGuideReview } from '../../../internal/plugin/installation-manual.mts';
import { coreCatalogue } from './manual-core.ts';
import type { ManualAgentReview, ManualToolHost } from './mcp/manual-tools.ts';

// Include titles, audience, contracts, links and asset digests as well as package bytes.
export const guideSeal = (review: PackageGuideReview) => sha256(canonical(['wiblet-guide-v1', review]));
// Trusted host registrations only. Compact registrations let the package supply
// the topic list without letting its manifest select the pin, seal or audience.
export type GuideRegistration = PackageGuideReview | {
  pin: ManualPin; manifestDigest: string; guideSeal: string;
};

async function resolveReview(store: string, registration: GuideRegistration, seal: string) {
  if ('topics' in registration) return guideSeal(registration) === seal ? registration : undefined;
  const { pin, manifestDigest } = registration;
  if (registration.guideSeal !== seal || !/^[a-f0-9]{64}$/.test(seal)) return;
  const snapshot = await captureStoredPackage(store, pin.digest);
  if (!isDeepStrictEqual(snapshot.pin, pin)) return;
  const bytes = snapshot.files.get('manual.json');
  if (!bytes || bytes.length > 65536 || sha256(bytes) !== manifestDigest) return;
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
  const { contract, topics } = JSON.parse(text);
  if (contract !== 1 || !Array.isArray(topics) || topics.length < 2 || topics.length > 32 ||
      text !== JSON.stringify({ contract, topics })) return;
  const review: PackageGuideReview = { pin, manifestDigest, contract, topics };
  // prepare() independently captures and checks declarations, contracts, body
  // and asset hashes, canonical metadata and the full package digest again.
  return guideSeal(review) === seal ? review : undefined;
}

export type GuideBinding = {
  guideSeal: string;
  state: 'active'; site: string; stage: string; generation: number; release: string; pin: ManualPin;
};
export interface GuideRegistry {
  // Under the caller's management transaction, hold the authenticated current
  // release through use(). A disabled, unverified or absent release returns
  // undefined. Recheck delivery, writer and expiry before releasing the result.
  withCurrent<T>(value: Value, site: string, stage: string,
    use: (binding: GuideBinding) => Promise<T>): Promise<T | undefined>;
}
export type GuideView = { catalogue: ManualCatalogue; pin: ManualPin };
export type Consent = { agent: string; access: ManualAgentReview['access']; binding: GuideBinding };
export interface HeldManualGrants {
  // The same transaction must check the stage, delegation, sponsor and exact
  // owner decision before and after the asynchronous read. No decision carry.
  hold<T>(use: (review: ManualAgentReview, now: number, value: Value, approval?: Consent) =>
    Promise<T | undefined>): Promise<T | undefined>;
}

export function installedManual(store: string, reviews: readonly GuideRegistration[], registry: GuideRegistry) {
  const index = structuredClone(reviews);
  if (index.length > 32 || new Set(index.map(({ pin }) =>
    JSON.stringify([pin.publisher, pin.id, pin.version]))).size !== index.length) throw Error('Ambiguous guide registration');

  async function read<T>(value: Value, site: string, stage: string, expected: GuideBinding | undefined,
      use: (view: GuideView) => T) {
    return registry.withCurrent(value, site, stage, async held => {
      const binding = structuredClone(held);
      const { pin, generation, release } = binding;
      if (binding.state !== 'active' || binding.site !== site || binding.stage !== stage || !Number.isSafeInteger(generation) || generation < 1 ||
          !/^[a-f0-9]{64}$/.test(release) || (expected && !isDeepStrictEqual(binding, expected))) return;
      const registration = index.find(item => isDeepStrictEqual(item.pin, pin));
      if (!registration) return;
      const review = await resolveReview(store, registration, binding.guideSeal).catch(() => undefined);
      if (!review) return;
      const catalogue = coreCatalogue(store);
      const prepared = await catalogue.prepare({ site, stage, release, siteVersion: '1', siteGuides: [],
        siteContracts: [], packages: [{ pin, review, state: 'active' }] }).catch(() => undefined);
      if (!prepared) return;
      // This commit is local to one read and never writes the installed registry.
      catalogue.commit(prepared);
      if (!isDeepStrictEqual(binding, held)) return;
      return use({ catalogue, pin });
    });
  }

  function agents(grants: HeldManualGrants): ManualToolHost {
    return {
      withManual(use) {
        return grants.hold(async (review, now, value, approval) => {
          const core = () => use(review, now);
          if (!approval || approval.agent !== review.agent || approval.access !== review.access ||
              !approval.binding) return core();
          const expected = structuredClone(approval.binding);
          const answer = await read(value, review.site, review.stage, expected, view => use(review, now, view));
          return answer ?? core();
        });
      },
    };
  }
  return {
    agents,
    async owner<T>(value: Value, site: string, stage: string, actor: string, use: (view: GuideView) => T) {
      const owns = async () => await value('SELECT releases.owns($1,$2)', [site, actor]) === 't';
      if (!await owns()) return;
      const answer = await read(value, site, stage, undefined, use);
      return await owns() ? answer : undefined;
    },
    async recovery(value: Value, actor: string) {
      const owner = async () => await value("SELECT installation.inventory($1) ->> 'owner'", [actor]) === 'true';
      if (!await owner()) return;
      const copies = await installedOff(store);
      const text = copies.map(p => p.publisher + '/' + p.id + ' ' + p.version + ' — stored OFF').join('\n');
      return await owner() ? coreCatalogue('', text || 'No copies stored OFF.') : undefined;
    },
  };
}
export type InstalledManual = ReturnType<typeof installedManual>;
