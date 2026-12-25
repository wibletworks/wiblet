import { readOwn } from './own-files.ts';
import { dirname, join, relative } from 'node:path';
import type { Message, Metafile, Plugin } from 'esbuild';

/** The same text with nothing in its comments and in the words it shows, and everything else where it was. */
const blank = (text: string): string => text.replace(/\/\*[^]*?\*\/|content\s*:\s*(?:"[^"]*"|'[^']*')/gi, c => c.replace(/[^\n]/g, ' '));

/**
 * A style sheet comes into a template as words, and the template prints them in a <style>. A page has no other way to one: the
 * published site takes no style from a file. So one that is imported for nothing but its effect would be gone without a sign.
 */
export const styles = (dir: string, react: boolean): Plugin => ({
  name: 'styles',
  setup(b) {
    b.onLoad({ filter: /\.css$/, namespace: 'file' }, ({ path, with: { type } }) => {
      // Keep explicit data imports and the class-name exports of plain templates.
      if (type === 'text' || type === 'bytes' || type === 'json' || (!react && path.endsWith('.module.css'))) return;
      const text = readOwn(dir, path).toString('utf8'), refuse = (at: number, says: string, detail: string) => { const before = text.slice(0, at).split('\n'); return { errors: [{ text: says, detail, location: { file: relative(dir, path), line: before.length, column: before.at(-1)!.length, length: 1, lineText: text.split('\n')[before.length - 1]! } }] }; };
      if (/\.module\.css$/.test(path)) return refuse(0, 'CSS modules aren’t there.', `name it .css, import it as words, and print them: ${print(react)}. Class names stay as you write them.`);
      const file = /@import|url\((?!\s*["']?\s*(?:data:|https?:|#|\)))/i.exec(blank(text));
      if (file) return refuse(file.index, 'Styles can’t bring another file.', 'import the file in your code, and write this rule there with the address that the import gives: `@font-face{…;src:url("${letters}")}`.');
      return { contents: `export default ${JSON.stringify(text)}`, loader: 'js' };
    });
  },
});
const print = (react: boolean): string => react ? '<style>{style}</style>' : '<style>${style}</style>, with raw(style) where html`…` makes it safe';

/** Style sheets that the code imports, and that nothing in it uses: none of their words came along. */
export const unused = (dir: string, { inputs, outputs }: Metafile, react: boolean): Message[] => Object.entries(inputs).flatMap(([file, { imports }]) => imports.flatMap(({ path, original, external }) => {
  if (!/\.css$/.test(path) || Object.values(outputs).some(o => Object.hasOwn(o.inputs, external ? join(dirname(file), path) : path))) return [];
  const lines = readOwn(dir, join(dir, file)).toString('utf8').split('\n'), name = original ?? path, line = lines.findIndex(l => /\b(?:import|from)\b/.test(l) && l.includes(name));
  return [{ id: '', pluginName: '', notes: [], text: `${name} is imported, and nothing prints it.`, detail: `import it as words, import style from '${name}', and print them in ${react ? 'the layout' : 'the <head>'}: ${print(react)}.`, location: { file, line: line + 1, column: 0, length: 1, lineText: lines[line] ?? '', namespace: '', suggestion: '' } }];
}));
