// Host-only inspection of a proposed binding. Never enable a registration or grant a send.
import { isDeepStrictEqual } from 'node:util';
import { installedOff } from './store.mts';
import { notice, type Pin, type Registry } from './providers.mts';
import { validatePlugins } from './validate.mts';

type Stage = Readonly<{
  installation: string; site: string; stage: 'dev' | 'test' | 'production';
  database: string; epoch: number; generation: number;
}>;
type Selection = Stage & Readonly<{
  actor: string; creator: string; service: typeof notice.uses; major: typeof notice.major;
  consumer: Pin; provider: Pin;
}>;
type Files = ReadonlyMap<string, Uint8Array>;
type Held = {
  scope: Stage; actor: string; creator: string; right: 'email.transactional.review';
  current: () => boolean;
};
type Host = {
  scope: Stage;
  // Authenticate the exact selection and the entire issuer chain. The hold must latch withdrawal.
  hold: (choice: Selection) => Held | undefined;
  // The paired host supplies the private folder and the two reviewed snapshots, never a visitor.
  store: string;
  snapshots: (consumer: Pin, provider: Pin) => readonly [Files, Files];
};
type Result = { status: 'off' | 'unavailable' } | { status: 'matched'; registry: Registry };
const opaque = (value: string) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const positive = (value: number) => Number.isSafeInteger(value) && value > 0;

export async function previewBinding(host: Host, choices: readonly Selection[] = []): Promise<Result> {
  if (Array.isArray(choices) && choices.length === 0) return { status: 'off' };
  const denied = { status: 'unavailable' } as const;
  if (!Array.isArray(choices) || choices.length !== 1) return denied;
  try {
    const choice: Selection = structuredClone(choices[0]!);
    const { actor, creator, service, major, consumer, provider, ...scope } = choice;
    const { installation, site, stage, database, epoch, generation } = scope;
    if (!isDeepStrictEqual(scope, host.scope) || !['dev','test','production'].includes(stage)
      || ![installation, site, database, actor, creator].every(opaque) || !positive(epoch) || !positive(generation)
      || service !== notice.uses || major !== notice.major) return denied;
    Object.freeze(consumer);
    Object.freeze(provider);
    const held = host.hold(Object.freeze(choice));
    const authorized = () => held !== undefined && held.actor === actor && held.creator === creator
      && isDeepStrictEqual(held.scope, scope) && held.right === 'email.transactional.review' && held.current() === true
      && isDeepStrictEqual(scope, host.scope);
    if (!authorized()) return denied;

    const inventory = await installedOff(host.store);
    if (!authorized()) return denied;
    const [buyer, seller] = structuredClone(host.snapshots(consumer, provider));
    // The validator sorts a set by dependency and ID. Check each standalone role against its own bytes.
    const [a] = validatePlugins([buyer]);
    const [b] = validatePlugins([seller]);
    if (!a || !b || a.id === b.id || !isDeepStrictEqual(consumer, { ...a, contract: 1 })
      || !isDeepStrictEqual(provider, { ...b, contract: 1 })
      || ![a,b].every(pin => inventory.some(item => isDeepStrictEqual(item, { ...pin, state: 'off' })))) return denied;

    // Only project the validated service references. Never return the manifest, endpoint or settings.
    const manifest = (files: Files) => JSON.parse(new TextDecoder().decode(files.get('plugin.json')!));
    const { uses } = manifest(buyer), { provides } = manifest(seller);
    if (!uses || !provides || !authorized()) return denied;
    const local = { site, stage };
    const off = { ...local, installed: true, enabled: false };
    return { status: 'matched', registry: {
      ...local, generation,
      registrations: [{ ...off, pin: consumer, uses }, { ...off, pin: provider, provides }],
      bindings: [{ ...local, generation, service, major, provider }], ownerGrants: [],
    } };
  } catch {
    // A missing snapshot, invalid inventory or failed authority read must not reveal private paths.
    return denied;
  }
}
