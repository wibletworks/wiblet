import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5';
import { guides, type Reader } from './guides.ts';
import type { Section } from './src/search.ts';

type Element = Tree.Element;
const element = (node: Tree.Node): node is Element => 'tagName' in node;
const attribute = (node: Element, name: string) => node.attrs.find(attr => attr.name === name)?.value;
const has = (node: Element, name: string) => attribute(node, 'class')?.split(/\s+/).includes(name) ?? false;

/** One entry for each heading, with the words under it, read from the finished page so that its address is right. */
export function sections(html: string, url: string, reader: Reader, preview = false): Section[] {
  const body = find(parse(html), node => has(node, 'theme-doc-markdown'));
  if (!body) throw new Error(`${url} has no guide to search.`);
  const found: Section[] = [{ url, reader, title: '', heading: '', text: '', said: [] }];
  read(body);
  const title = found[0]!.title;
  return found.map(section => ({ ...section, title, ...(preview ? { preview: true as const } : {}), text: section.text.replace(/\s+/g, ' ').trim() })).filter(section => section.heading || section.text || section === found[0]);

  function read(node: Tree.Node) {
    if (node.nodeName === '#text') { found.at(-1)!.text += (node as Tree.TextNode).value; return; }
    if (!element(node)) return;
    if (node.tagName === 'button' || attribute(node, 'data-search') === 'off') return;
    if (node.tagName === 'h1') { found[0]!.title = words(node); return; }
    if (/^h[2-6]$/.test(node.tagName)) {
      const id = attribute(node, 'id');
      found.push({ url: id ? `${url}#${id}` : url, reader, title: '', heading: words(node), text: '', said: [] });
      return;
    }
    if (node.tagName === 'strong') found.at(-1)!.said.push(words(node).trim());
    node.childNodes.forEach(read);
    if (/^(p|li|td|th|tr|pre|div|br|blockquote)$/.test(node.tagName)) found.at(-1)!.text += ' ';
  }
}

function words(node: Tree.Node): string {
  if (node.nodeName === '#text') return (node as Tree.TextNode).value;
  if (!('childNodes' in node) || element(node) && has(node, 'hash-link')) return '';
  return node.childNodes.map(words).join('');
}

function find(node: Tree.Node, test: (node: Element) => boolean): Element | undefined {
  if (element(node) && test(node)) return node;
  if ('childNodes' in node) for (const child of node.childNodes) { const found = find(child, test); if (found) return found; }
}

export default function searchIndex() {
  return {
    name: 'wiblet-search-index',
    async postBuild({ outDir }: { outDir: string }) {
      const pages = await Promise.all(guides().map(async guide => sections(await readFile(join(outDir, guide.slug, 'index.html'), 'utf8'), guide.slug, guide.reader, guide.preview)));
      await writeFile(join(outDir, 'search.json'), JSON.stringify(pages.flat()));
    },
  };
}
