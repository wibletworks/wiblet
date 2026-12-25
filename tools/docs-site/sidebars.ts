import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';
import { guides, type Guide, type Reader } from './guides.ts';

const all = guides();
const id = (guide: Guide) => guide.file.replace(/\.md$/, '');
const of = (reader: Reader, within?: RegExp) => all.filter(guide => guide.reader === reader && (!within || within.test(guide.file))).map(id);
const link = (label: string, href: string) => ({ type: 'link' as const, label, href });

const GROUPS: [string, RegExp][] = [
  ['Where the work stands', /^docs\/roadmap\.md$|^docs\/handover\/|^docs\/evidence\//],
  ['What Wiblet should become', /^docs\/(specification|architecture)\.md$|^docs\/plugins\//],
  ['Architecture drafts', /^docs\/architecture\//],
  ['Decisions', /^docs\/decisions\//],
];
const previews = all.filter(guide => guide.reader === 'maintain' && guide.preview).map(id);
const grouped = [
  ...GROUPS.map(([label, within]) => ({ type: 'category' as const, label, items: of('maintain', within).filter(item => !previews.includes(item)) })),
  { type: 'category' as const, label: 'Offline previews', items: previews },
].filter(group => group.items.length);

export default {
  use: of('use'),
  build: [...of('build'), link('Set up Wiblet', '/use/setup/')],
  agents: [
    ...of('agents'),
    link('Let it in, on screen', '/use/#let-an-agent-work-on-your-site'),
    link('Give it access, from a terminal', '/build/server/#letting-an-external-agent-in'),
    link('Without MCP, over HTTP', '/build/server/#set-a-field'),
  ],
  maintain: [...of('maintain').filter(item => !grouped.some(group => group.items.includes(item))), ...grouped],
} satisfies SidebarsConfig;
