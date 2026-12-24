import type { Config } from '@docusaurus/types';
import { guides, ROOT } from './guides.ts';
import links from './links.ts';
import searchIndex from './search-index.ts';

const all = new Map(guides().map(guide => [guide.file, guide]));

export default {
  title: 'Wiblet',
  tagline: 'Guides for using, building with and maintaining Wiblet',
  // Read on this computer only. Nothing here publishes it.
  url: 'http://127.0.0.1:4330',
  baseUrl: '/',
  trailingSlash: true,
  noIndex: true,
  headTags: [{ tagName: 'link', attributes: { rel: 'icon', href: 'data:,' } }],
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  onDuplicateRoutes: 'throw',
  markdown: {
    format: 'detect', // A .md file is plain Markdown, so nothing in it runs.
    emoji: false,
    hooks: { onBrokenMarkdownLinks: 'throw', onBrokenMarkdownImages: 'throw' },
    // The guides have no front matter, because GitHub would show it. What Docusaurus needs comes from guides.ts.
    parseFrontMatter: async params => {
      const parsed = await params.defaultParseFrontMatter(params);
      const guide = all.get(params.filePath.replaceAll('\\', '/').slice(ROOT.replaceAll('\\', '/').length));
      if (guide) Object.assign(parsed.frontMatter, { slug: guide.slug, plan: guide.plan ?? false }, guide.label && { sidebar_label: guide.label });
      return parsed;
    },
  },
  plugins: [
    ['@docusaurus/plugin-content-docs', {
      path: ROOT, routeBasePath: '/', include: [...all.keys()], exclude: [], sidebarPath: './sidebars.ts',
      numberPrefixParser: false, beforeDefaultRemarkPlugins: [links],
    }],
    searchIndex,
  ],
  themes: [['@docusaurus/theme-classic', { customCss: './src/site.css' }]],
  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    navbar: {
      title: 'Wiblet',
      items: [
        { type: 'docSidebar', sidebarId: 'use', label: 'Use Wiblet' },
        { type: 'docSidebar', sidebarId: 'build', label: 'Build a site' },
        { type: 'docSidebar', sidebarId: 'agents', label: 'Connect an agent' },
        { type: 'docSidebar', sidebarId: 'maintain', label: 'Maintain Wiblet', position: 'right' },
      ],
    },
    footer: { copyright: 'Made from the guides in this copy of the repository. It works without a network and sends nothing.' },
    prism: {
      additionalLanguages: ['bash', 'json'],
      // Colours are in site.css, checked for contrast in both schemes.
      theme: { plain: {}, styles: [
        { types: ['comment'], style: { color: 'var(--code-quiet)' } },
        { types: ['string', 'property', 'attr-value'], style: { color: 'var(--code-text)' } },
        { types: ['keyword', 'boolean', 'number', 'tag', 'function'], style: { color: 'var(--code-word)' } },
      ] },
    },
  },
} satisfies Config;
