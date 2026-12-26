import type { Value } from '../../../internal/persistence/gateway.ts';

type Link = Readonly<{ agent: string; issuer: string | null; expires: number | 'never' }>;
const revision = (s: unknown): s is string => typeof s === 'string' && /^[1-9][0-9]{0,18}$/.test(s) && BigInt(s) <= 9223372036854775807n;

/** Call only for a verified creator and grant in the current installed transaction.
 * Nothing returned here is a client credential, stage permission or operation grant. */
export async function ownerLineage(value: Value, site: string, human: string, actor: string) {
  if (!site.trim() || !human.trim() || !actor.trim()) return null;
  const raw = await value('SELECT held_owner_chain($1,$2,$3) WHERE installation.site()=$1', [site,human,actor]);
  if (!raw) return null;
  const row = JSON.parse(raw);
  if (!row || !revision(row.owner) || !revision(row.credentials) ||
      !Number.isSafeInteger(row.at) || row.at < 0 || !Array.isArray(row.links)) return null;
  const seen = new Set([human]);
  const links: Link[] = [];
  let previous: string | null = null, ceiling = Infinity;
  for (const link of row.links) {
    if (!link || typeof link.agent !== 'string' || !link.agent.trim() || seen.has(link.agent) ||
        link.issuer !== previous) return null;
    const until = link.expires === 'never' ? Infinity : link.expires;
    if ((link.expires !== 'never' && !Number.isSafeInteger(until)) || until > ceiling || until <= row.at) return null;
    ceiling = until;
    seen.add(link.agent);
    previous = link.agent;
    links.push(Object.freeze({ agent: link.agent, issuer: link.issuer, expires: link.expires }));
  }
  if (previous !== actor) return null;
  return Object.freeze({ at: row.at as number, ownerEpoch: BigInt(row.owner),
    credentialsEpoch: BigInt(row.credentials), links: Object.freeze(links) });
}
