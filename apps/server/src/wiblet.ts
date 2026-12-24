import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { establish, freshInstallation, keepInstallation, newClaimCode, readInstallation, Stop, type Installation } from './installation.ts';
import { compose, freePort, projectName, startDatabase } from './local.ts';
import { serve } from './serve.ts';

/** One installation, which starts with nothing in it. `local.ts` is the example with invented people and content. */
interface Here { dir: string; state: Installation; stopDatabase(): void }

const PORT = Number(process.env.PORT ?? 4320);

/** This checkout’s own, beside the example and never sharing its database. */
async function here(): Promise<Here> {
  // The browser check keeps its own copy beside this one.
  const dir = fileURLToPath(new URL(`../../../.wiblet-local/${process.env.WIBLET_LOCAL_COPY ? 'setup-check' : 'installation'}/`, import.meta.url));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  type Local = Installation & { project: string };
  if (!readInstallation(dir)) keepInstallation(dir, { project: projectName(), ...freshInstallation({ port: await freePort() }) } as Local);
  const state = readInstallation<Local>(dir)!;
  startDatabase(state);
  return { dir, state, stopDatabase: () => { compose(state, 'stop', 'db'); } };
}

async function ready(): Promise<Here> {
  const found = await here();
  await establish(found.state);
  if (!found.state.established) keepInstallation(found.dir, found.state = { ...found.state, established: true }, true);
  return found;
}

const commands: { [name: string]: () => Promise<void> } = {
  async start() {
    const { state, stopDatabase } = await ready();
    const running = await serve({ port: PORT, secret: state.secret, database: state.database, claimCommand: 'pnpm wiblet claim' });
    console.log(`Wiblet: ${running.origin}/workbench/\nStop with Ctrl+C. Everything is kept.`);
    let stopping = false;
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {
      if (stopping) return; stopping = true;
      void running.stop().then(stopDatabase).then(() => process.exit(0), () => { console.error('The database may still be running.'); process.exit(1); });
    });
  },
  async claim() {
    const { state } = await ready();
    const code = await newClaimCode(state.database);
    console.log(`${code}\n\nType it at http://127.0.0.1:${PORT}/workbench/ within 15 minutes. It works once, and replaces any earlier code.`);
  },
};

const [name = '', ...rest] = process.argv.slice(2);
const command = Object.hasOwn(commands, name) && !rest.length ? commands[name]! : async () => { throw new Stop(`Use one of: ${Object.keys(commands).join(', ')}.`); };
command().catch(error => {
  // Compose and database errors can repeat their input. Give the first line only, unless the words are our own.
  console.error(error instanceof Stop ? error.message : String(error?.message ?? error).split('\n')[0]);
  process.exitCode = 1;
});
