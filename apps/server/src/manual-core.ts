// Fixed public sources only. Never derive a filename from a query, key or installed package.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ManualCatalogue, type ManualContext } from '../../../internal/plugin/installation-manual.mts';
import { AUDIENCES, type ManualHost } from './installation-manual-reader.ts';
import { sessionHost, SignedOut } from './database.ts';
import type { Identity } from './identity.ts';
import type { Pool } from 'pg';

const sources = [
  ['start', 'Start here', 'README.md'],
  ['workbench', 'Using the Workbench', 'user-guide.md'],
  ['agents', 'Agent access and permissions', 'agents.md'],
  ['import', 'Importing a site', 'import.md'],
  ['limits', 'Installation limits', 'reference/limits.md'],
  ['recovery', 'Installation manual and recovery', 'reference/installed-manual.md'],
] as const;
const seal = '739631c3fd6ac2298afe006fb3c8313185c7f812d5e1d517d5af30d7ce0d4c8c';
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
function inventory() {
  const guides = sources.map(([topic, title, source]) => {
    const raw = readFileSync(new URL('../../../docs/' + source, import.meta.url));
    if (raw.length > 131072) throw Error('Oversize core guide');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(raw).replaceAll('\r\n', '\n').replace(/<(https?:\/\/[^<>\s]+)>/g, '`$1`');
    return { topic, title, source: 'docs/' + source, sourceDigest: hash(raw), digest: hash(text), text };
  });
  const digest = hash(JSON.stringify({ format: 1, guides }) + '\n');
  return { guides, digest };
}
export const coreGuideDigest = () => inventory().digest;
export function coreCatalogue() {
  const { guides, digest } = inventory();
  if (digest !== seal) throw Error('Core guide inventory changed');
  return new ManualCatalogue('', {
    version: 'core-' + digest.slice(0, 12), contracts: [],
    guides: guides.map(g => ({
      topic: g.topic, title: g.title, bytes: Buffer.from(g.text), digest: g.digest, locale: 'en',
      audience: [...AUDIENCES], assets: [], contracts: [],
      related: ['start', 'recovery'].filter(name => name !== g.topic).map(name => ({ topic: 'core/wiblet/' + name + '/en' })),
    })),
  });
}

// Host only. Session verification and reads share the existing transaction.
export function coreManualHost(identity: Pick<Identity, 'current'>, drafts: Pool): ManualHost<ManualContext> {
  const catalogue = coreCatalogue();
  return {
    async withManual(req, selection, read) {
      try {
        const headers = new Headers();
        if (req.headers.cookie) headers.set('cookie', req.headers.cookie);
        const session = await identity.current(headers);
        if (!session) return { status: 'signed-out' };
        return await sessionHost(drafts, session).transact(async value => {
          const site = await value('SELECT installation.site()', []);
          const { stage = 'installation', locale = 'en', audience } = selection;
          if (selection.pending || selection.receipt || locale !== 'en') return { status: 'denied' as const };
          if (stage !== 'installation') {
            if (!site || !['dev', 'test', 'production'].includes(stage) ||
              await value('SELECT id FROM releases.destinations WHERE site=$1 AND id=$2 FOR SHARE', [site, stage]) !== stage ||
              await value("SELECT releases.may($1,$2,$3,'prepare') OR releases.may($1,$2,$3,'approve') OR releases.may($1,$2,$3,'publish')",
                [site, stage, session.actor]) !== 't') return { status: 'denied' as const };
          }
          const context: ManualContext = { site: site ?? 'installation', stage, locale,
            audiences: audience ? [audience] : [...AUDIENCES], grants: [] };
          return { status: 'allowed' as const, value: read({ context, catalogue, scope: { stage, locale, ...(audience ? { audience } : {}) } }) };
        });
      } catch (error) {
        return { status: error instanceof SignedOut ? 'signed-out' : 'unavailable' };
      }
    },
  };
}
