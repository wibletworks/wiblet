import { realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { checked } from '../../apps/server/src/checked.ts';
import { preview } from '../../apps/server/src/preview.ts';
import { settle, UNNAMED, type Settled } from '../../apps/server/src/site-id.ts';
import { madeFor, VERSION } from '../../apps/server/src/version.ts';

// What `wiblet` is in a site’s own project: a preview and a check, with no Wiblet beside them. README.md

const PORT = 4321;
const named = ({ id, name }: Settled) => `${name === UNNAMED ? 'This site' : `This site is called ${name}, and`} has the ID ${id}. Both are in wiblet.json, where you can still change them. The ID is for good once the site is in a Wiblet, so commit that file.\n`;
/** TypeScript can read files outside a project and quote them, so it only looks at one whose developer lets it: ../../apps/server/src/types.ts. Whoever ran
 * `npm install` in this folder has let it run what it likes already, and then this program is in there. A folder somewhere else gets the check without it, whatever it says
 * is installed in it: a stranger’s can bring a link to here, or to a folder round this one. */
function trusted(at: string): 'trusted-local' | undefined {
  try {
    const mine = realpathSync(join(import.meta.dirname, '..'));
    return realpathSync(join(at, 'node_modules/wiblet')) === mine && mine.startsWith(realpathSync(at) + sep) ? 'trusted-local' : undefined;
  } catch { return undefined; }
}
const first = (at: string) => { const done = settle(at); if (done) console.log(named(done)); };

const commands: { [name: string]: { how: string; does: string; most: number; run(...words: string[]): Promise<void> } } = {
  preview: { how: 'preview [folder]', does: 'shows the site on this computer, and again after each save', most: 1, async run(at = '.') {
    first(at);
    const other = madeFor(at), said = process.env.PORT; if (other) console.log(`${other}\n`);
    if (said !== undefined && !(/^\d{1,5}$/.test(said) && Number(said) >= 1 && Number(said) <= 65535)) throw new Error('PORT isn’t a port. Use a number from 1 to 65535.');
    for (let port = said ? Number(said) : PORT; ; port++) {
      try {
        const shown = await preview(at, { port, tell: words => { console.log(words); } });
        console.log('\nSave a file to see it. Stop with Ctrl+C.');
        for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => { void shown.stop().then(() => process.exit(0)); });
        return;
      } catch (error) {
        if ((error as { code?: string }).code !== 'EADDRINUSE') throw error;
        if (said || port >= PORT + 20) throw new Error(`Another program has port ${port}. Give one that is free, such as PORT=4400 npm run dev.`);
      }
    }
  } },
  check: { how: 'check [folder]', does: 'says what is wrong, with its line and how to mend it', most: 1, async run(at = '.') { first(at); console.log(await checked(at, trusted(at))); } },
  name: { how: 'name "Lighthouse Studio" [folder]', does: 'names a new site, and gives it an ID made from that', most: 2, async run(name, at = '.') {
    if (!name?.trim() || /\p{C}/u.test(name)) throw new Error('Say what the site is called, in quotes and on one line.');
    const done = settle(at, { name });
    if (!done) throw new Error('This site has an ID already, or there is no wiblet.json here. Change "name" in wiblet.json yourself. Nothing was changed.');
    console.log(named(done));
  } },
};

const [asked = '', ...words] = process.argv.slice(2), command = Object.hasOwn(commands, asked) ? commands[asked]! : undefined;
async function main() {
  if (asked === '--version') return console.log(VERSION);
  if (!command || words.length > command.most || words.some(w => w.startsWith('-'))) throw new Error(`wiblet ${VERSION}. Use one of:\n${Object.values(commands).map(c => `  wiblet ${c.how.padEnd(36)} ${c.does}`).join('\n')}`);
  await command.run(...words);
}
main().catch((error: unknown) => { console.error(String((error as Error)?.message ?? error)); process.exitCode = 1; });
