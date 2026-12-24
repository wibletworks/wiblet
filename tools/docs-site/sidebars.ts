import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';
import { guides, type Guide, type Reader } from './guides.ts';

const all = guides();
const id = (guide: Guide) => guide.file.replace(/\.md$/, '');
const of = (reader: Reader, within?: RegExp) => all.filter(guide => guide.reader === reader && (!within || within.test(guide.file))).map(id);
const link = (label: string, href: string) => ({ type: 'link' as const, label, href });

const GROUPS: [string, RegExp][] = [
  ['Where the work stands', /^docs\/(roadmap|[^/]*handoff)\.md$|^docs\/evidence\//],
  ['What Wiblet should become', /^docs\/(specification|architecture)\.md$|^docs\/plugins\//],
  ['Architecture drafts', /^docs\/architecture\//],
  ['Decisions', /^docs\/decisions\//],
];
const grouped = GROUPS.map(([label, within]) => ({ type: 'category' as const, label, items: of('maintain', within) })).filter(group => group.items.length);

export default {
  use: of('use'),
  build: [...of('build'), link('Set up Wiblet', '/use/setup/')],
  agents: [
    ...of('agents'),
    link('Give it access, on screen', '/use/#let-a-program-change-a-draft'),
    link('Give it access, from a terminal', '/build/server/#letting-an-external-agent-in'),
    link('What it is answered', '/build/server/#what-setfield-answers'),
  ],
  maintain: [...of('maintain').filter(item => !grouped.some(group => group.items.includes(item))), ...grouped],
} satisfies SidebarsConfig;
