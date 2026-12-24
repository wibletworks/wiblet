import { existsSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { guides, ROOT } from './guides.ts';

type Node = { type: string; url?: string; value?: string; position?: { start: { line: number } }; children?: Node[] };
const SOURCE = 'https://github.com/wibletworks/wiblet';

/**
 * Guides link to each other and to source files by path, so that they also work on GitHub. Docusaurus follows the
 * first kind. This sends the second to GitHub, and stops the build if the file is gone. It also stops at raw HTML,
 * which would vanish without a word, and at pictures from other servers.
 */
export default function links() {
  const known = new Set(guides().map(guide => guide.file));
  return (tree: Node, file: { path: string }) => {
    const here = relative(ROOT, file.path).replaceAll('\\', '/');
    const walk = (node: Node) => {
      node.children = node.children?.filter(child => {
        // The repository's own page opens with a banner.
        if (here === 'README.md' && child.type === 'html' && child.value?.startsWith('<picture>')) return false;
        if (child.type === 'html' && /^<!--[\s\S]*-->$/.test(child.value ?? '')) return false;
        if (child.type === 'html') throw new Error(`${here}, line ${child.position?.start.line}: ${child.value} is HTML, which isn't shown. Put it in backticks if it should be read.`);
        if (child.type === 'image' && /^([a-z]+:)?\/\//i.test(child.url ?? '')) throw new Error(`${here}, line ${child.position?.start.line}: ${child.url} is a picture from another server. Keep it in the repository.`);
        return true;
      });
      if (!node.children) delete node.children;
      if ((node.type === 'link' || node.type === 'definition') && node.url) node.url = follow(node.url, here);
      node.children?.forEach(walk);
    };
    walk(tree);
  };

  function follow(url: string, here: string): string {
    if (/^([a-z][a-z+.-]*:|\/\/|#)/i.test(url)) return url;
    const [path = '', hash] = url.split('#', 2);
    const full = resolve(ROOT, dirname(here), decodeURIComponent(path)), target = relative(ROOT, full).replaceAll('\\', '/');
    if (known.has(target)) return url;
    if (target.startsWith('..') || !existsSync(full)) throw new Error(`${here} links to ${url}, which isn't there.`);
    return `${SOURCE}/${statSync(full).isDirectory() ? 'tree' : 'blob'}/main/${target}${hash ? `#${hash}` : ''}`;
  }
}
