// What an agent may hear of the components that a site’s code declares. Nothing calls this yet: README.md says what an installation has to connect.
import type { Host } from '../../../../internal/persistence/gateway.ts';
import { catalogueOf, componentsFor, type ComponentCatalogue, type ComponentList, type KnownCollection } from '../../../admin/src/components.ts';
import { ask } from '../room/ask.ts';
import type { SITE_TOOLS } from './site-tools.ts';

/** Its address is `/api/agent/components`. It is described and answered as the other tools for a site are. */
export const COMPONENTS_TOOL: typeof SITE_TOOLS[number] = {
  name: 'core_components_read_v1', path: '/api/agent/components', takes: {},
  description: 'Read which components the site’s own code declares: their variants, the design settings that each follows, and the templates that each was seen on. Use it to find out what a change to a design setting can reach. `edits` names page fields that change a component in one place only. `more` means that a variant also follows something you weren’t told of. `partial` means that there can be more components than these. A place that the code draws only now and then can be missing, so never call one unused. It changes nothing.',
};
type Refusal = { status: 'denied' | 'invalid' | 'fields-only' | 'unavailable'; next: string };
export type ComponentsAnswer = { status: 'ok' } & ComponentList | Refusal;

const refusals = {
  invalid: 'Nothing was done. This takes no arguments.',
  denied: 'You can’t read this now. If you need it, stop and tell the person who let you in.',
  'fields-only': 'You were let in for some fields of one draft, and no more. To read this, an owner has to let you in again.',
  unavailable: 'The site’s components can’t be read just now. Asking again in a minute is safe. Nothing else depends on it.',
} as const;
const refused = (status: keyof typeof refusals): Refusal => ({ status, next: refusals[status] });

/** The site’s code gets so long, in seconds, and is left alone for so long after it failed, in milliseconds. An agent can ask as often as it likes. */
const SECONDS = 10, REST = 60_000, KEPT = 4;
type Lines = (code: string) => Promise<unknown>;
const inRoom: Lines = async code => (await ask<unknown>('components', [code], null, SECONDS)).value;

/** One for the whole server. It keeps what the code of each version declares, so that code runs once for a version and never beside itself. */
export function componentCatalogues(lines: Lines = inRoom, now: () => number = Date.now) {
  const kept = new Map<string, { all: Promise<ComponentCatalogue | null>; failed?: number }>();
  return {
    /** Undefined if that version’s code has yet to be read, or may be tried again. */
    get(digest: string) { const its = kept.get(digest); return its && !(its.failed !== undefined && now() - its.failed >= REST) ? its.all : undefined; },
    read(digest: string, code: string) {
      const its = { all: lines(code).then(catalogueOf) } as { all: Promise<ComponentCatalogue | null>; failed?: number };
      its.all.catch(() => { its.failed = now(); });
      kept.delete(digest); kept.set(digest, its);
      for (const old of kept.keys()) { if (kept.size <= KEPT) break; kept.delete(old); }
      return its.all;
    },
  };
}

interface Reach { whole: boolean; collections: KnownCollection[] }
/**
 * `host` is the agent’s own (`agentDraftHost`), so its proof, its creator and its time are checked in every transaction here. The site’s code runs in
 * the room between two of them and never inside one. What the agent may reach is read again afterwards, and only that decides what it hears.
 */
export function componentReader(host: Host, agent: string, site: string, catalogues: ReturnType<typeof componentCatalogues>) {
  const look = () => host.transact(async value => {
    const reach = await value('SELECT agent_site($1, $2)', [site, agent]);
    if (!reach) return refused(await value('SELECT EXISTS (SELECT FROM agent_reaches WHERE actor = $1)', [agent]) === 't' ? 'denied' : 'fields-only');
    const version = JSON.parse(await value('SELECT installation.version()', []) ?? 'null') as { id: string; digest: string } | null;
    if (version?.id !== site) return refused('denied');
    const known = catalogues.get(version.digest);
    return { reach: JSON.parse(reach) as Reach, digest: version.digest, known, code: known ? null : await value('SELECT installation.template($1)', [version.digest]) };
  });
  return async (sent: unknown): Promise<ComponentsAnswer> => {
    if (typeof sent !== 'object' || sent === null || Array.isArray(sent) || Object.keys(sent).length) return refused('invalid');
    // Once for the code, and once for what may be said of it. A site that was updated in between is read again.
    let read: { digest: string; all: ComponentCatalogue | null } | undefined;
    for (let turn = 0; turn < 3; turn++) {
      const now = await look();
      if ('status' in now) return now;
      if (read?.digest === now.digest) return { status: 'ok', ...(read.all ? componentsFor(read.all, now.reach.collections, now.reach.whole) : { components: [], partial: !now.reach.whole }) };
      try { read = { digest: now.digest, all: await (now.known ?? (now.code == null ? Promise.reject(new Error('no code')) : catalogues.get(now.digest) ?? catalogues.read(now.digest, now.code))) }; }
      catch { return refused('unavailable'); } // What the site’s code said when it stopped goes nowhere.
    }
    return refused('unavailable');
  };
}
