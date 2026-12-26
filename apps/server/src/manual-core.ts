// Fixed public sources only. Never derive a filename from a query, key or installed package.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ManualCatalogue, type ManualContext } from '../../../internal/plugin/installation-manual.mts';
import { AUDIENCES, type ManualHost } from './installation-manual-reader.ts';
import { sessionHost, SignedOut } from './database.ts';
import type { Identity } from './identity.ts';
import type { InstalledManual } from './installed-manual.ts';
import type { Pool } from 'pg';

const sources = [
  ['start', 'Start here', 'README.md'],
  ['workbench', 'Using the Workbench', 'user-guide.md'],
  ['agents', 'Agent access and permissions', 'agents.md'],
  ['import', 'Importing a site', 'import.md'],
  ['build-plugin', 'Build a plugin', 'reference/build-plugin.md'],
  ['authenticator', 'Sign in with an authenticator', 'authenticator.md'],
  ['author-tool', 'Make a plugin offline', 'plugins/author-tool.md'],
  ['test-tools', 'Find tools on Test', 'reference/test-tools.md'],
  ['limits', 'Installation limits', 'reference/limits.md'],
  ['recovery', 'Installation manual and recovery', 'reference/installed-manual.md'],
] as const;
const seal = '94294942b9e55dcbd3b3f0f7d5eb56f47f8aa930d4a67d139a813c82efed82bc';
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
function inventory() {
  const guides: { topic: string; title: string; source: string; sourceDigest: string; digest: string; text: string }[] = sources.map(([topic, title, source]) => {
    const raw = readFileSync(new URL('../../../docs/' + source, import.meta.url));
    if (raw.length > 131072) throw Error('Oversize core guide');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(raw).replaceAll('\r\n', '\n').replace(/<(https?:\/\/[^<>\s]+)>/g, '`$1`');
    return { topic, title, source: 'docs/' + source, sourceDigest: hash(raw), digest: hash(text), text };
  });
  const digest = hash(JSON.stringify({ format: 1, guides }) + '\n');
  return { guides, digest };
}
export const coreGuideDigest = () => inventory().digest;
export function coreCatalogue(store = '', recovery?: string) {
  const { guides, digest } = inventory();
  if (digest !== seal) throw Error('Core guide inventory changed');
  if (recovery) {
    const text = '# OFF package recovery\n\nStored copies do not establish stage activation or access.\n\n' + recovery;
    guides.push({ topic: 'off-custody', title: 'OFF package recovery', source: '', sourceDigest: hash(text), digest: hash(text), text });
  }
  return new ManualCatalogue(store, {
    version: 'core-' + digest.slice(0, 12), contracts: [],
    guides: guides.map(g => ({
      topic: g.topic, title: g.title, bytes: Buffer.from(g.text), digest: g.digest, locale: 'en',
      audience: [...AUDIENCES], assets: [], contracts: [],
      related: (g.topic === 'build-plugin' ? ['agents', 'recovery', 'start']
        : g.topic === 'start' ? ['recovery', 'build-plugin', 'test-tools', 'authenticator']
        : g.topic === 'test-tools' ? ['workbench', 'author-tool', 'recovery']
        : g.topic === 'author-tool' ? ['build-plugin', 'test-tools']
        : g.topic === 'workbench' ? ['authenticator', 'test-tools', 'start', 'recovery']
        : ['start', 'recovery'])
        .filter(name => name !== g.topic).map(name => ({ topic: 'core/wiblet/' + name + '/en' })),
    })),
  });
}

// Host only. Session verification and reads share the existing transaction.
export function coreManualHost(identity: Pick<Identity, 'current'>, drafts: Pool, installed?: InstalledManual): ManualHost<ManualContext> {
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
          const mayRead = async () => !!site && await value(
            "SELECT releases.may($1,$2,$3,'prepare') OR releases.may($1,$2,$3,'approve') OR releases.may($1,$2,$3,'publish')",
            [site, stage, session.actor]) === 't';
          if (stage !== 'installation') {
            if (!site || !['dev', 'test', 'production'].includes(stage) ||
              await value('SELECT id FROM releases.destinations WHERE site=$1 AND id=$2 FOR SHARE', [site, stage]) !== stage ||
              !await mayRead()) return { status: 'denied' as const };
          }
          const context: ManualContext = { site: site ?? 'installation', stage, locale,
            audiences: audience ? [audience] : [...AUDIENCES], grants: [] };
          const scope = { stage, locale, ...(audience ? { audience } : {}) };
          if (installed && (!audience || audience === 'maintainer')) {
            if (site && stage !== 'installation') {
              const active = await installed.owner(value, site, stage, session.actor, view =>
                read({ scope, catalogue: view.catalogue, context: { ...context, audiences: ['maintainer'], grants: [view.pin] } }));
              if (!await mayRead()) return { status: 'denied' as const };
              if (active !== undefined) return { status: 'allowed' as const, value: active };
            } else if (stage === 'installation') {
              const url = new URL(req.url ?? '/', 'http://localhost');
              if (['/docs/topic', '/docs/api/read'].includes(url.pathname) &&
                  url.searchParams.get('id') === 'core/wiblet/off-custody/en') {
                const custody = await installed.recovery(value, session.actor);
                if (custody) return { status: 'allowed' as const, value: read({ context, catalogue: custody, scope }) };
              }
            }
          }
          return { status: 'allowed' as const, value: read({ context, catalogue, scope }) };
        });
      } catch (error) {
        return { status: error instanceof SignedOut ? 'signed-out' : 'unavailable' };
      }
    },
  };
}
