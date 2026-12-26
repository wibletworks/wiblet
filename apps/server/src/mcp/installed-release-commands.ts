import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import type { Descriptor } from '../../../../internal/operations/catalogue.mts';
import { canonical, sha256 } from '../../../../internal/publishing/delivery.ts';
import type { Session } from '../identity.ts';
import { heldCommandAccess, type Publishing } from '../releases/gateway.ts';
import type { AuthenticatedPrincipal } from './dispatch.ts';
import { adminReleaseCommands, releaseCommandOperation } from './release-commands.ts';
import type { InstalledStage, StageHost } from './stage-operations.ts';

export type CommandMount = {
  installation: string; site: string; epoch: number; publishing: Publishing; signal: AbortSignal;
};

type Access = NonNullable<Awaited<ReturnType<typeof heldCommandAccess>>>;
function permits(access: Access | null, command: Descriptor) {
  if (!access || command.owner !== 'core' || !command.id.startsWith('core.test.release.')) return false;
  switch (command.id.slice('core.test.release.'.length)) {
    case 'approve': return access.rights.includes('approve');
    case 'activate': return access.rights.includes('publish');
    case 'compare': case 'freeze': case 'restore': return access.rights.includes('prepare');
    case 'history': case 'destinations': case 'waiting': case 'candidate': case 'page': case 'served_page':
      return access.rights.length > 0;
    default: return false;
  }
}

function lease(mount: CommandMount, value: Value, actor: string, identity: string) {
  const { installation, site, epoch, publishing, signal } = mount;
  if (signal.aborted || !publishing.folder || publishing.destination !== 'test' || !publishing.testOwnerReleases ||
      !Number.isSafeInteger(epoch) || epoch < 1) throw Error('Unavailable Test release');
  let access: Access | null = null;
  return {
    folder: publishing.folder,
    async current() {
      signal.throwIfAborted();
      access = await heldCommandAccess(value, site, actor, publishing);
      signal.throwIfAborted();
      return access && { activation: access.activation,
        epoch: sha256(canonical([installation, site, epoch, identity, access.epoch])) };
    },
    allowed: async (d: Descriptor) => !signal.aborted && permits(access, d),
  };
}

export function installedAdminCommands(host: Host, session: Session, mount: CommandMount, input: unknown) {
  const { installation, site } = mount;
  return adminReleaseCommands(run => host.transact(async value => {
    const result = await run({ ...lease(mount, value, session.actor, session.id),
      viewer: { installation, site, workspace: 'main', stage: 'test', actor: session.actor, session: session.id } });
    mount.signal.throwIfAborted();
    return result;
  }), input);
}

// The existing stage host must grant the search descriptor separately. Its
// inner discovery uses the original stage inventory, in the same transaction.
export function installedReleaseCommands(host: Host, stage: InstalledStage,
    inventory: Parameters<InstalledStage['holdFor']>[1], mount: CommandMount,
    current: (value: Value, p: AuthenticatedPrincipal) => Promise<boolean>, lineage: string) {
  const commands = releaseCommandOperation('test', {
    hold(p, descriptor, _target, use) {
      return host.transact(async value => {
        if (!await current(value, p)) throw Error('Unavailable issuer');
        const commandHost = stage.holdFor(value, commands.inventory);
        return commandHost.hold(p, descriptor, { action: 'list' }, async held => {
          const tx = held.transaction;
          if (tx.destination !== 'test' || !tx.gateway || canonical(tx.principal) !== canonical(p))
            throw Error('Unavailable stage');
          const access = lease(mount, value, p.agent, sha256(canonical([lineage, held.scope])));
          const inner = stage.holdFor(value, inventory);
          const stageHost: StageHost = { hold(principal, d, target, run) {
            return inner.hold(principal, d, target, resource => run({ ...resource,
              allowed: async op => await access.allowed(op) && await resource.allowed(op) }));
          } };
          const result = await use({ ...held, transaction: { ...access, stageHost },
            allowed: async op => await current(value, p) && await held.allowed(op) && !mount.signal.aborted });
          if (!await current(value, p)) throw Error('Issuer changed');
          mount.signal.throwIfAborted();
          return result;
        });
      });
    },
  });
  return commands.module;
}
