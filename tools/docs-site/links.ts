import { existsSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { guides, ROOT } from './guides.ts';

type Node = { type: string; url?: string; children?: Node[] };
const told = new Set<string>(); // Each guide is read several times in a build.
const SOURCE = 'https://github.com/wibletworks/wiblet';

/**
 * Guides link to each other and to source files by path, so that they also work on GitHub. Docusaurus follows the
 * first kind. This sends the second to GitHub, and stops the build if the file is gone. It also leaves out raw HTML
 * and pictures from other servers: a guide is only text here.
 */
export default function links() {
  const known = new Set(guides().map(guide => guide.file));
  return (tree: Node, file: { path: string }) => {
    const here = relative(ROOT, file.path).replaceAll('\\', '/');
    const walk = (node: Node) => {
      if (node.children) node.children = node.children.filter(child => {
        const dropped = child.type === 'html' || child.type === 'image' && /^([a-z]+:)?\/\//i.test(child.url ?? '');
        if (dropped && here !== 'README.md' && !told.has(here)) console.warn(`${here}: left out raw HTML or a picture from another server.`);
        if (dropped) told.add(here);
        return !dropped;
      });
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
