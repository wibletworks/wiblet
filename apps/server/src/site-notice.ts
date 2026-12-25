import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// The compiled code of a site in React has code of React’s and of Wiblet’s in it, both under the MIT licence, which asks that its notice goes along with a copy.
// Compiling keeps only the first lines of React’s. So where that code leaves the server, both go with it, whole. At the end, as messages count lines from the top.

const react = createRequire(import.meta.url).resolve('react/package.json'), read = (file: string | URL) => readFileSync(file, 'utf8').trim();
const NOTICE = `\n/*!\nWhat is Wiblet’s in this:\n\n${read(new URL('./react/LICENSE', import.meta.url))}\n\nWhat is React’s in this:\n\n${read(join(dirname(react), 'LICENSE'))}\n*/\n`;

/** A site’s compiled code, as it goes to a browser. One without React has nothing of either in it. */
export const withNotice = (code: string): string => code.includes('@license React') ? code + NOTICE : code;
