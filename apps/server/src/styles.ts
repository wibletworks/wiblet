import { readOwn } from './own-files.ts';
import { relative } from 'node:path';
import type { Plugin } from 'esbuild';

/** The same text with nothing in its comments, and everything else where it was. */
const blank = (text: string): string => text.replace(/\/\*[^]*?\*\//g, c => c.replace(/[^\n]/g, ' '));

/**
 * A style sheet comes into a template as words, and the template prints them in a <style>. A page has no other way to one: the
 * published site takes no style from a file. So one that is imported for nothing but its effect would be gone without a sign.
 */
export const styles = (dir: string, react: boolean): Plugin => ({
  name: 'styles',
  setup(b) {
    b.onLoad({ filter: /\.css$/, namespace: 'file' }, ({ path }) => {
      const text = readOwn(dir, path).toString('utf8'), refuse = (at: number, says: string, detail: string) => { const before = text.slice(0, at).split('\n'); return { errors: [{ text: says, detail, location: { file: relative(dir, path), line: before.length, column: before.at(-1)!.length, length: 1, lineText: text.split('\n')[before.length - 1]! } }] }; };
      if (/\.module\.css$/.test(path)) return refuse(0, 'CSS modules aren’t there.', `name it .css, import it as words, and print them: ${print(react)}. Class names stay as you write them.`);
      const file = /@import|url\((?!\s*["']?\s*(?:data:|https?:|#|\)))/i.exec(blank(text));
      if (file) return refuse(file.index, 'Styles can’t bring another file.', 'import the file in your code, and write this rule there with the address that the import gives: `@font-face{…;src:url("${letters}")}`.');
      return { contents: `export default ${JSON.stringify(text)}`, loader: 'js' };
    });
    b.onLoad({ filter: /\.[jt]sx?$/, namespace: 'file' }, ({ path }) => {
      const text = readOwn(dir, path).toString('utf8'), css = /^[ \t]*import\s*(['"])([^'"]+\.css)\1/m.exec(blank(text));
      if (!css) return undefined;
      const line = text.slice(0, css.index).split('\n').length;
      return { errors: [{ text: `${css[2]} is imported, and nothing prints it.`, detail: `import it as words, import style from '${css[2]}', and print them in ${react ? 'the layout' : 'the <head>'}: ${print(react)}.`, location: { file: relative(dir, path), line, column: 0, length: css[0].length, lineText: css[0] } }] };
    });
  },
});
const print = (react: boolean): string => react ? '<style>{style}</style>' : '<style>${style}</style>, with raw(style) where html`…` makes it safe';
