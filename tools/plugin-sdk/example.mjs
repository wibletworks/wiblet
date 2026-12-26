import { generate } from '@wiblet/plugin-kit';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';

// Only the stationary, trusted four-file template is supported by this example.
const files = new Map();
for (const [dir, names] of [['guestbook', ['admin.json', 'guides', 'plugin.json']], ['guestbook/guides', ['build.md', 'use.md']]]) {
  if (!(await lstat(dir)).isDirectory() || JSON.stringify((await readdir(dir)).sort()) !== JSON.stringify(names)) {
    throw Error('Unexpected template inventory.');
  }
}
for (const name of ['plugin.json', 'admin.json', 'guides/use.md', 'guides/build.md']) {
  const info = await lstat('guestbook/' + name);
  if (!info.isFile() || info.nlink !== 1 || info.size > 65536) throw Error('Unexpected template file.');
  files.set(name, await readFile('guestbook/' + name));
}
const { report, declarations, validator } = generate(files);
for (const [name, data] of [['report.json', JSON.stringify(report, null, 2)], ['inputs.d.mts', declarations], ['inputs.mjs', validator]]) {
  await writeFile(name, data, { flag: 'wx' });
}
console.log(report.pin, report.mcp.tools);
