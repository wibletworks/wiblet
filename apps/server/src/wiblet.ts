import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLLEAGUE, colleagueLogin, compose, freePort, projectName, startDatabase } from './checkout.ts';
import { addColleague } from './colleague.ts';
import { adminPool, forServing } from './database.ts';
import { importSite } from './import.ts';
import { establish, freshInstallation, keepInstallation, newClaimCode, readInstallation, Stop, type Installation } from './installation.ts';
import { prepare } from './prepare.ts';
import { preview } from './preview.ts';
import { build, sound } from './project.ts';
import { serve } from './serve.ts';
import { endSessions } from './sessions.ts';

/** One installation, which starts with nothing in it. `local.ts` is the example with invented people and content. */
interface Here { dir: string; state: Installation; stopDatabase(): void }

const PORT = Number(process.env.PORT ?? 4320), PREVIEW_PORT = Number(process.env.PREVIEW_PORT ?? 4321);
/** In the container this is the volume with the private files. Its two ports are fixed, and published as the two above. */
const CONTAINED = process.env.WIBLET_PRIVATE;
const TOOL = CONTAINED ? 'docker compose exec wiblet wiblet' : 'pnpm wiblet';
const listening = (port: number, inside: number) => CONTAINED ? { port: inside, publicPort: port, listen: '0.0.0.0' } : { port };

async function here(): Promise<Here> {
  if (CONTAINED) {
    const state = readInstallation(CONTAINED);
    if (!state) throw new Stop('This installation’s private files are missing. Run docker compose up -d, and read docker compose logs prepare if it stops.');
    return { dir: CONTAINED, state, stopDatabase() {} };
  }
  // This checkout’s own, beside the example and never sharing its database. The browser check keeps another beside that.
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

/** Each takes the words after its name, exactly as many as `needs` allows. */
const commands: { [name: string]: { needs: [number, number]; how: string; run(...words: string[]): Promise<void> } } = {
  start: { needs: [0, 0], how: 'start', async run() {
    const { state, stopDatabase } = await ready();
    const running = await serve({ ...listening(PORT, 4320), secret: state.secret, database: forServing(state.database), tool: TOOL });
    console.log(`Wiblet: ${running.origin}/workbench/${CONTAINED ? '' : '\nStop with Ctrl+C. Everything is kept.'}`);
    let stopping = false;
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {
      if (stopping) return; stopping = true;
      void running.stop().then(stopDatabase).then(() => process.exit(0), () => { console.error('The database may still be running.'); process.exit(1); });
    });
  } },
  claim: { needs: [0, 0], how: 'claim', async run() {
    const { state } = await ready();
    const code = await newClaimCode(state.database);
    console.log(`${code}\n\nType it at http://127.0.0.1:${PORT}/workbench/ within 15 minutes. It works once, and replaces any earlier code.`);
  } },
  import: { needs: [1, 1], how: 'import <project folder>', async run(at) {
    const { state } = await ready(), { project: p, already } = await importSite(state.database, at!);
    console.log(already ? `${p.name} is here already, from these same files. Nothing was changed.`
      : `${p.name} is imported: ${p.schema.fields.length} fields, ${p.targets.filter(t => t.kind !== 'asset').length} records to choose from and ${p.targets.filter(t => t.kind === 'asset').length} pictures.`
        + `\nThe owner can create its first exhibition at http://127.0.0.1:${PORT}/workbench/. Fixtures aren’t imported.`);
  } },
  'add-colleague': { needs: [0, 0], how: 'add-colleague', async run() {
    const { dir, state } = await ready(), admin = adminPool(state.database);
    let site: string | undefined;
    try { site = (await admin.query('SELECT id FROM installation.sites')).rows[0]?.id; } finally { await admin.end(); }
    if (!site) throw new Stop('There is no site yet, so there is nothing to work on together. Import one first. Nothing was changed.');
    const n = await addColleague(state.database, state.secret, site, colleagueLogin(dir));
    const now = ['There are none to edit yet, so run this again after the first', 'They can edit the one there is now'][n] ?? `They can edit all ${n} there are now`;
    console.log(`Kit Example, an invented second person, can create exhibitions. ${now}.\n${CONTAINED ? `Sign-in details: docker compose exec wiblet cat ${join(dir, COLLEAGUE)}` : `Sign-in details: ${join(dir, COLLEAGUE)}`}`);
  } },
  'end-sessions': { needs: [1, 1], how: 'end-sessions <email>', async run(email) {
    const { state } = await ready(), { name, ended } = await endSessions(state.database, email!);
    console.log(ended ? `Ended ${ended === 1 ? 'the one live session' : `all ${ended} live sessions`} of ${name}. An open Workbench stops at its next request. They can sign in again.`
      : `${name} has no live session. Nothing was changed.`);
  } },
  prepare: { needs: [0, 0], how: 'prepare, which only docker compose up runs', async run() {
    if (!CONTAINED || !process.env.WIBLET_DATABASE) throw new Stop('Only docker compose up runs this.');
    console.log(prepare(CONTAINED, process.env.WIBLET_DATABASE));
  } },
  // These need no installation, database, network or Git. They run the project's own code.
  preview: { needs: [1, 1], how: 'preview <project folder>', async run(at) {
    const shown = await preview(at!, { ...listening(PREVIEW_PORT, 4321), tell: said => { console.log(`\n${said}`); } });
    console.log(`\nSave a file to see it. Stop with Ctrl+C.`);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => { void shown.stop().then(() => process.exit(0)); });
  } },
  check: { needs: [1, 1], how: 'check <project folder>', async run(at) {
    const p = await sound(at!);
    console.log(`${p.name} is sound. ${p.pages.length} pages drawn for an editor and for visitors:\n${p.pages.map(g => `  ${g}`).join('\n')}\nNot checked: types, how it looks, accessibility.`);
  } },
  build: { needs: [1, 2], how: 'build <project folder> [new folder]', async run(at, to = join(at!, 'dist')) {
    const made = await build(at!, to);
    console.log(`Fixture build in ${made.out}: ${made.files.length} pages, digest ${made.digest}\nIt holds invented content and can’t be published.`);
  } },
};

const [name = '', ...rest] = process.argv.slice(2);
async function main() {
  const command = Object.hasOwn(commands, name) ? commands[name]! : undefined;
  if (!command || rest.length < command.needs[0] || rest.length > command.needs[1]) throw new Stop(`Use one of:\n${Object.values(commands).map(c => `  wiblet ${c.how}`).join('\n')}`);
  await command.run(...rest);
}
main().catch(error => {
  // Compose and database errors can repeat their input. Give the first line only, unless the words are our own.
  console.error(error instanceof Stop ? error.message : String(error?.message ?? error).split('\n')[0]);
  process.exitCode = 1;
});
