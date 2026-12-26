import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { beginRecovery } from './authenticator-recovery.ts';
import { STAGES as BRIDGED, type Stage } from '../../bridge/src/folder.ts';
import { goOnFrom, standing, type Bridges, type Standing } from './bridge.ts';
import { bridgesHere, liveBeside } from './bridge-local.ts';
import { checked } from './checked.ts';
import { COLLEAGUE, colleagueLogin, compose, freePort, PORTS, projectName, startDatabase } from './checkout.ts';
import { addColleague } from './colleague.ts';
import { adminPool, draftsPool, forServing, identityPool } from './database.ts';
import { addPerson } from './identity.ts';
import { importSite } from './import.ts';
import { establish, freshInstallation, keepInstallation, nameOf, newClaimCode, readInstallation, Stop, type Installation } from './installation.ts';
import { checkMedia, limitsFrom, openMedia } from './media.ts';
import { prepare, prepareSeeds } from './prepare.ts';
import { preview } from './preview.ts';
import { build } from './project.ts';
import { allowOn, DESTINATION, folderOf, installedPublishing, openPublishing, openStages, setRunner, setStage, type Ajar, type Folders, type Reach } from './releases/installed.ts';
import { isStage, STAGES, type Right, type StageId, type Terms } from './releases/stages.ts';
import { originCommands } from './origin/commands.ts';
import { folderAt, keptNow, origins, unchanged, type Here as OriginHere } from './origin/origin.ts';
import { prepareInstalled } from './installed-management.ts';
import { sourceHere } from './source.ts';
import { endSessions } from './sessions.ts';
import { a, lower } from '../../admin/connected/words.ts';
import type { RecordSchema } from '../../admin/src/contracts.ts';
import { addContent, describeContent, differs } from './content.ts';
import { planned, updateSite } from './update.ts';
import { madeFor } from './version.ts';
import { serveCopies } from '../../site/src/copies.ts';
import { serveSite } from '../../site/src/serve.ts';

/** One installation, which starts with nothing in it. `local.ts` is the example with invented people and content. */
interface Here { dir: string; state: Installation; stopDatabase(): void }

/** `main` refuses one that can’t be a port. */
const wrong: string[] = [];
const port = (name: string, usual: number) => { const said = process.env[name]; if (!said) return usual; const n = /^\d{1,5}$/.test(said) ? Number(said) : NaN; if (!(n >= 1 && n <= 65535)) wrong.push(name); return n; };
const PORT = port('PORT', PORTS.installation), PREVIEW_PORT = port('PREVIEW_PORT', 4321), SITE_PORT = port('SITE_PORT', 4322);
/** Each stage is a site at a port of its own. */
const STAGE_PORTS: { [stage in StageId]: number } = { dev: port('DEV_PORT', 4323), test: SITE_PORT, production: port('PRODUCTION_PORT', 4324) };
/** Whole copies, for a limited time. Not `PREVIEW_PORT`, which is a developer’s preview of a project folder. */
const COPIES_PORT = port('COPIES_PORT', PORTS.copies);
const addressOf = (stage: StageId) => `http://127.0.0.1:${STAGE_PORTS[stage]}`;
/** In the container this is the volume with the private files. Its ports are fixed, and published as the ones above. */
const CONTAINED = process.env.WIBLET_PRIVATE;
const TOOL = CONTAINED ? 'docker compose exec wiblet wiblet' : 'pnpm wiblet';
const listening = (port: number, inside: number) => CONTAINED ? { port: inside, publicPort: port, listen: '0.0.0.0' } : { port };

/** This checkout’s own, beside the example and never sharing its database. The browser check keeps another beside that. */
const checkout = () => fileURLToPath(new URL(`../../../.wiblet-local/${process.env.WIBLET_LOCAL_COPY ? 'setup-check' : 'installation'}/`, import.meta.url));
/** In the container what is published has a volume of its own, so the test site never holds the private files. */
const folders = (dir: string): Folders => ({ delivery: CONTAINED ? process.env.WIBLET_PUBLISHED ?? join(dir, 'delivery') : join(dir, 'delivery'), builds: join(dir, 'designs'),
  ...(process.env.WIBLET_STAGES ? { apart: Object.fromEntries((['dev', 'production'] as const).map(id => [id, join(process.env.WIBLET_STAGES!, id)])) } : {}) });
/** Where documents are, with a volume of its own in the container. */
const mediaIn = (dir: string) => CONTAINED ? process.env.WIBLET_MEDIA ?? join(dir, 'media') : join(dir, 'media');
/** In a container each stage is another one, which this finds by name. */
const reach: Reach = { test: process.env.WIBLET_SITE_REACH, dev: process.env.WIBLET_DEV_REACH, production: process.env.WIBLET_PRODUCTION_REACH };

/** The live side of each stage. In a container they are others, and a folder for each has the socket. */
const bridgesOf = (dir: string): Bridges => CONTAINED ? { folder: join(dir, 'bridge'), sockets: Object.fromEntries(BRIDGED.map(id => [id, join(process.env.WIBLET_LINKS ?? '/nowhere', id, 'live.sock')])) } : bridgesHere(dir);
/** Wiblet goes on without it. */
const bridged = (dir: string, installation: string): { bridges?: Bridges } => { try { return { bridges: { ...bridgesOf(dir), installation } }; } catch (error) { console.error(`What is live on the site can’t be reached (${String((error as Error).message).split('\n')[0]}). Everything else goes on.`); return {}; } };
const STANDS: { [is in Standing['is']]: string } = {
  ready: 'runs, and nothing is open to visitors yet', absent: 'doesn’t run', new: 'is being set up', away: 'can’t be used just now', unpaired: 'isn’t paired with this Wiblet',
  stranger: 'isn’t the one that was paired with this Wiblet', lost: 'has lost its database. Nothing was made in its place', older: 'waits for you',
};

async function here(): Promise<Here> {
  if (CONTAINED) {
    const state = readInstallation(CONTAINED);
    if (!state) throw new Stop('This installation’s private files are missing. Run docker compose up -d, and read docker compose logs prepare if it stops.');
    return { dir: CONTAINED, state, stopDatabase() {} };
  }
  const dir = checkout();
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

/** Where the site can come from. In a container the programs that fetch, keep keys and make folders are others, each at a socket. */
const PROJECT = fileURLToPath(new URL('../../../', import.meta.url));
const originHere = (dir: string, state: Installation): OriginHere => ({ installation: state.id, database: state.database, dir, builds: folders(dir).builds, projects: join(PROJECT, 'projects'), place: CONTAINED ? process.env.WIBLET_PLACE : PROJECT,
  // The place for a key that is lent has a short name, because a socket’s can’t be long.
  ...(CONTAINED ? {} : { env: { WIBLET_SECRETS: join(dir, 'keys'), WIBLET_AGENTS: `/tmp/wiblet-${process.getuid?.() ?? 0}-${state.id.slice(0, 8)}`, WIBLET_GIT_NEARBY: process.env.WIBLET_GIT_NEARBY ?? '', WIBLET_GIT_CA: process.env.WIBLET_GIT_CA ?? '' } }) });

/** What the site calls one of its entries, and several, inside a sentence. */
const called = ({ label, plural = `${label}s` }: Pick<RecordSchema, 'label' | 'plural'>) => ({ one: lower(label), several: lower(plural), a: a(label) });
const counted = (n: number, one: string, several = `${one}s`) => `${n} ${n === 1 ? one : several}`;
/** For a command to copy. */
const quoted = (at: string) => /^[\w@%+=:,./-]+$/.test(at) ? at : `'${at.replaceAll("'", `'\\''`)}'`;
const signIn = (dir: string) => `Sign-in details: ${CONTAINED ? 'docker compose exec wiblet cat ' : ''}${join(dir, COLLEAGUE)}`;

const kitIn = async (dir: string, state: Installation) => {
  const accounts = identityPool(state.database);
  try { return await addPerson(accounts, state.secret, { name: 'Kit Example', ...colleagueLogin(dir) }); } finally { await accounts.end(); }
};
/** Another Wiblet than the project was made with is worth a word, and stops nothing. */
const aside = (at: string) => { const other = madeFor(at); if (other) console.log(`${other}\n`); };
const listed = (all: string[]) => new Intl.ListFormat('en', { type: 'conjunction' }).format(all);
const warn = ({ open, elsewhere }: Ajar) => (open.length ? `\n${listed(open)} still ${open.length === 1 ? 'shows its' : 'show their'} pages to anyone, because ${open.length === 1 ? 'it was' : 'they were'} started before this. Restart ${open.length === 1 ? 'it' : 'them'}. Nothing can be published there until then.` : '')
  + (elsewhere.length ? `\nWhat answers at the address of ${listed(elsewhere)} was started for another one. Start ${elsewhere.length === 1 ? 'it' : 'them'} again with the same ports. Nothing can be published there until then.` : '');
/** What `wiblet stage` can set, one at a time. */
const SETTINGS: { [word: string]: { change: Partial<Terms>; says: string } } = {
  open: { change: { access: 'open' }, says: 'is open to anyone on this computer' }, private: { change: { access: 'private' }, says: 'is private' },
  'after-test': { change: { after: 'test' }, says: 'takes only pages that Test site serves at that moment and that were checked there' }, 'any-time': { change: { after: null }, says: 'takes a copy at any time, whatever Test site has' },
  together: { change: { together: null }, says: 'can be approved in one act with the same pages for Test site' }, apart: { change: { together: false }, says: 'needs an approval of its own' },
  search: { change: { search: true }, says: 'lets search engines list its pages' }, 'no-search': { change: { search: false }, says: 'asks search engines to stay away' },
  'needs-nothing': { change: { needs: null }, says: 'waits for no report' },
  'no-fronts': { change: { fronts: null }, says: 'is checked at its own address only' },
};
/** An address on this computer, without anything after it. */
const frontAt = (address: string): string => {
  const url = URL.canParse(address) ? new URL(address) : null;
  if (CONTAINED) throw new Stop('Wiblet in Docker can’t ask another address on this computer. Nothing was changed.');
  if (url?.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) || address.replace(/\/$/, '') !== url.origin) throw new Stop('Give an address on this computer, like http://127.0.0.1:4400. Nothing was changed.');
  return url.origin;
};

/** Each takes the words after its name, exactly as many as `needs` allows. */
const commands: { [name: string]: { needs: [number, number]; how: string; run(...words: string[]): Promise<void> } } = {
  start: { needs: [0, 0], how: 'start', async run() {
    const startInstalled = prepareInstalled({ ...listening(PORT, 4320), contained: Boolean(CONTAINED) }, process.env.WIBLET_PRIVATE_LOOPBACK);
    const source = sourceHere(), limits = limitsFrom(process.env.DOCUMENT_MB, process.env.DOCUMENTS_MB), { dir, state, stopDatabase } = await ready(), admin = adminPool(state.database);
    const documents = await openMedia(mediaIn(dir), state.id, admin, limits).finally(() => admin.end());
    if (documents.trouble) console.error(`${documents.trouble} None can be added or opened until then. Everything else goes on. ${TOOL} documents says more.`);
    const origin = origins(originHere(dir, state)), running = await startInstalled({ secret: state.secret, database: forServing(state.database), tool: TOOL, installation: nameOf(state), installationId: state.id, origins: origin, source, publishing: installedPublishing(folders(dir), reach, CONTAINED ? undefined : `http://127.0.0.1:${COPIES_PORT}`, documents.store ?? undefined), intake: { folder: join(dir, 'intake') }, documents, ...bridged(dir, state.id) });
    console.log(`Wiblet: ${running.origin}/workbench/${CONTAINED ? '' : '\nStop with Ctrl+C. Everything is kept.'}`);
    let stopping = false;
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {
      if (stopping) return; stopping = true;
      void origin.end().then(() => running.stop()).then(stopDatabase).then(() => process.exit(0), () => { console.error('The database may still be running.'); process.exit(1); });
    });
  } },
  claim: { needs: [0, 0], how: 'claim', async run() {
    const { state } = await ready();
    const code = await newClaimCode(state.database, `Installation ${nameOf(state)}`);
    console.log(`${code}\n\nType it at http://127.0.0.1:${PORT}/workbench/ within 15 minutes. It works once, and replaces any earlier code.`
      // The container can’t see what this computer’s port leads to, so a person has to compare.
      + `\nThat page has to say it is installation ${nameOf(state)}. If it doesn’t, another program has port ${PORT}. docs/setup.md says what to do, under “If another page answers”.`);
  } },
  // Only here: no request, owner or agent can begin it. authenticator-recovery.ts has why.
  'recover-authenticator': { needs: [1, 1], how: 'recover-authenticator <email>', async run(email) {
    const { state } = await ready(), reader = createInterface({ input: process.stdin, output: process.stdout });
    try { await beginRecovery(state.database, email!, { interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY), ask: question => reader.question(question), say: text => { console.log(text); } }); } finally { reader.close(); }
  } },
  import: { needs: [1, 1], how: 'import <project folder>', async run(at) {
    const { dir, state } = await ready(), source = folderAt(originHere(dir, state), at!), { project: p, already, mended } = await importSite(state.database, at!, { source }).catch(unchanged);
    const kinds = [...new Set(p.targets.map(t => t.kind))].filter(k => k !== 'asset'), lists = kinds.map(kind => `${kind} (${p.targets.filter(t => t.kind === kind).length})`), { one, several } = called(p.schema);
    console.log(already ? `${p.name} is here already, from these same files. ${mended ? keptNow(source) : 'Nothing was changed.'}`
      : `${p.name} is imported${p.schema.none && !p.targets.length ? '' : `: ${p.schema.none ? '' : `${counted(p.schema.fields.length, 'field')}, `}${counted(p.targets.filter(t => t.kind === 'asset').length, 'picture')}${lists.length ? ` and what its fields can choose from: ${lists.join(', ')}` : ''}`}.`
        + `${p.schema.parts?.collections ? `\nIts pages also show ${p.schema.parts.collections.map(c => `${c.plural} (${c.id})`).join(' and ')}, once the owner has made ${p.schema.parts.collections.length > 1 ? 'those collections' : 'that collection'} under Collections and fields. The ID in brackets is made from what one is called there.` : ''}\n${p.schema.none ? `Its pages are there to edit, at http://127.0.0.1:${PORT}/workbench/.` : `It has no ${several} yet, because fixtures aren’t imported. The owner can create the first ${one} at http://127.0.0.1:${PORT}/workbench/.`}`);
    aside(at!);
  } },
  ...originCommands({ here: async () => { const { dir, state } = await ready(); return originHere(dir, state); }, tool: TOOL, quoted }),
  update: { needs: [1, 2], how: 'update <project folder> [the code it gave you]', async run(at, agreed) {
    const { dir, state } = await ready(), source = folderAt(originHere(dir, state), at!), said = await updateSite(state.database, at!, { agreed, builds: folders(dir).builds, source }).catch(unchanged), { name } = said.project;
    aside(at!);
    if (!('plan' in said)) return console.log(said.status === 'already' ? `${name} is here already, from these same files. ${said.mended ? keptNow(source) : 'Nothing was changed.'}`
      : `${name} is updated, and everything people made here is kept. A page that is open in a browser has it within a few seconds.`);
    if (said.status === 'moved') console.log('That code isn’t for what this would do now. The project or the site has changed since, or it was mistyped. Nothing was changed.\n');
    console.log(`What this would do to ${name}. Nothing has changed yet.\n\n${planned(said.plan)}\n\nTo do it, run:\n  ${TOOL} update ${quoted(at!)} ${said.mark}`);
    if (said.status === 'moved') process.exitCode = 1;
  } },
  'add-content': { needs: [1, 2], how: 'add-content <folder with content.json> [the code it gave you]', async run(at, agreed) {
    const { state } = await ready(), said = await addContent(state.database, at!, agreed);
    if (said.status === 'already') return console.log(`Everything in it is in ${said.site} already, from an earlier run.${said.other.length ? ` ${differs(said.other)}` : ''} Nothing was changed.`);
    if (said.status === 'done') return console.log(`${said.counts.map(c => `${c.n} ${lower(c.n === 1 ? c.label : c.plural)}`).join(' and ')} ${said.counts.length === 1 && said.counts[0]!.n === 1 ? 'is' : 'are'} in ${said.site} now, as ${said.counts.length === 1 && said.counts[0]!.n === 1 ? 'a draft' : 'drafts'} by ${said.author}${said.pictures ? `, with ${said.pictures} new picture${said.pictures === 1 ? '' : 's'}` : ''}. Nothing is published.`);
    if (said.status === 'moved') console.log('That code isn’t for what this would do now. The content or the site has changed since, or it was mistyped. Nothing was changed.\n');
    console.log(`What this would bring into ${said.site}. Nothing has changed yet.\n\n${planned(said.plan)}\n\nTo do it, run:\n  ${TOOL} add-content ${quoted(at!)} ${said.mark}`);
    if (said.status === 'moved') process.exitCode = 1;
  } },
  fields: { needs: [0, 0], how: 'fields', async run() { console.log(await describeContent((await ready()).state.database)); } },
  'add-colleague': { needs: [0, 0], how: 'add-colleague', async run() {
    const { dir, state } = await ready(), admin = adminPool(state.database);
    let site: { id: string; schema: RecordSchema } | undefined;
    try { site = (await admin.query('SELECT id, schema FROM installation.sites')).rows[0]; } finally { await admin.end(); }
    if (!site) throw new Stop('There is no site yet, so there is nothing to work on together. Import one first. Nothing was changed.');
    const n = await addColleague(state.database, state.secret, site.id, colleagueLogin(dir));
    const now = ['There are none to edit yet, so run this again after the first', 'They can edit the one there is now'][n] ?? `They can edit all ${n} there are now`;
    const { parts } = site.schema, such = [parts?.pages && 'pages', parts?.menus?.length && 'menus'].filter(Boolean).join(' and ');
    const may = site.schema.none && !n ? `can change and add to whatever owners let others edit${such && `, such as its ${such}`}` : `can create ${called(site.schema).several}. ${now}`;
    console.log(`Kit Example, an invented second person, ${may}.\n${signIn(dir)}`);
  } },
  publishing: { needs: [0, 1], how: 'publishing [solo or team]', async run(mode = 'solo') {
    if (mode !== 'solo' && mode !== 'team') throw new Stop('Say solo or team. With solo the owner also approves and publishes. With team an invented second person does. Nothing was changed.');
    const { dir, state } = await ready(), url = `http://127.0.0.1:${SITE_PORT}`;
    const schema = await openPublishing(state.database, folders(dir), url, mode, () => kitIn(dir, state)), several = schema.none ? 'pages' : called(schema).several;
    console.log(`${mode === 'solo' ? 'The owner can now prepare, approve and publish to the test site alone.' : `The owner prepares, and Kit Example, an invented second person, approves and publishes. ${signIn(dir)}`}\n`
      + (CONTAINED ? `It is at ${url}/.` : `Run ${TOOL} site in another terminal to see it at ${url}/.`) + ` What people edit, such as ${several}, is only there once it is published, so it can look empty until then.`);
  } },
  stages: { needs: [0, 1], how: 'stages [solo or team]', async run(mode) {
    if (mode !== undefined && mode !== 'solo' && mode !== 'team') throw new Stop('Say solo or team. With solo the owner also approves and publishes. With team an invented second person does. Nothing was changed.');
    if (new Set([PORT, COPIES_PORT, ...Object.values(STAGE_PORTS)]).size < 5) throw new Stop('PORT, COPIES_PORT, DEV_PORT, SITE_PORT and PRODUCTION_PORT have to differ. Nothing was changed.');
    const { dir, state } = await ready();
    const { mode: now, added, moved, arranged, empty, ajar } = await openStages(state.database, folders(dir), { dev: addressOf('dev'), test: addressOf('test'), production: addressOf('production') }, mode, () => kitIn(dir, state), reach);
    const where = arranged.length === Object.keys(STAGES).length ? 'all three' : listed(arranged);
    console.log([
      added.length ? `Added ${listed(added)}.` : 'All three stages are here already.',
      ...(moved.length ? [`${listed(moved)} ${moved.length === 1 ? 'has' : 'have'} another address now. A copy made for the old one has to be made again.`] : []),
      arranged.length ? now === 'solo' ? `The owner prepares, approves and publishes on ${where}.` : now === 'jobs' ? `On ${where}, everyone does what the job an owner gave them says, and nobody approves what they worked on.` : `The owner prepares, and Kit Example, an invented second person, approves and publishes on ${where}. ${signIn(dir)}` : 'Who may do what there stays as it was.',
      ...(empty.length ? [`Nobody takes part in ${listed(empty)}. Run this again with solo or team, or use the allow command.`] : []),
      ...(Object.keys(STAGES) as StageId[]).map(id => `  ${STAGES[id].label}: ${addressOf(id)}/`),
      `A private one opens for whoever is signed in and takes part, at http://127.0.0.1:${PORT}/open/dev and http://127.0.0.1:${PORT}/open/test`,
      CONTAINED ? 'If you haven’t yet, put COMPOSE_PROFILES=stages in the file .env beside compose.yaml, so that Docker knows of all three. Build new stages once with docker compose build site-dev bridge-db-dev site-production bridge-db-production. Then run docker compose up -d.' : `Run ${TOOL} site all in another terminal to see them.`,
    ].join('\n') + warn(ajar));
  } },
  stage: { needs: [2, 4], how: `stage <${Object.keys(STAGES).join(', ')}> <${Object.keys(SETTINGS).join(', ')}, front and an address, or needs with a check and its version>`, async run(id, setting, address, version) {
    const known = Object.hasOwn(SETTINGS, setting!) && address === undefined ? SETTINGS[setting!]! : setting === 'needs' && address && version ? { change: { need: { [address]: version } }, says: `takes only a copy that version ${version} of the check ${address} has passed` } : undefined;
    if (!known && (setting !== 'front' || !address || version)) throw new Stop(`Use one of ${Object.keys(SETTINGS).join(', ')}, front and an address, or needs with a check and its version. Nothing was changed.`);
    const { change, says } = known ?? { change: { front: frontAt(address!) }, says: `is checked at ${address} too` };
    const { dir, state } = await ready(), { label, changed, ajar } = await setStage(state.database, folders(dir), id!, change, reach);
    console.log(changed ? `${label} ${says}. What was approved there and hasn’t gone out needs approval again.${warn(ajar)}` : `${label} ${says} already. Nothing was changed.${warn(ajar)}`);
  } },
  runner: { needs: [1, 2], how: 'runner <name of its check> [remove]', async run(name, remove) {
    if (remove !== undefined && remove !== 'remove') throw new Stop('Say remove after the name, or nothing. Nothing was changed.');
    const { state } = await ready(), token = await setRunner(state.database, name!, !!remove);
    console.log(token ? `${token}\n\nThis is the token of ${name}. It isn’t shown again, so give it to that program now. It reads only copies that wait for its report. tools/phone-controls/README.md has an example.`
      : `${name} is removed. Its token opens nothing any more. What it said stays on record and no longer counts, so a copy that needs it has to wait for a new one.`);
  } },
  allow: { needs: [3, 5], how: 'allow <email> <stage> <prepare, approve, publish or nothing>', async run(email, id, ...rights) {
    if (rights.join() !== 'nothing' && !rights.every((r): r is Right => ['prepare', 'approve', 'publish'].includes(r))) throw new Stop('Say prepare, approve and publish, as many as you want, or nothing. Nothing was changed.');
    const { dir, state } = await ready(), may = [...new Set(rights.filter((r): r is Right => r !== 'nothing'))], { name, label } = await allowOn(state.database, folders(dir), email!, id!, may);
    console.log(may.length ? `${name} may ${listed(may)} on ${label}, and nothing else there.` : `${name} takes no part in ${label} any more.`);
  } },
  bridge: { needs: [0, 2], how: 'bridge [go-on <stage>]', async run(what, id) {
    if (what !== undefined && (what !== 'go-on' || !BRIDGED.includes(id as Stage))) throw new Stop(`Say nothing, to see how each stage’s live side is, or go-on and one of ${BRIDGED.join(', ')}. Nothing was changed.`);
    const { dir, state } = await ready(), bridges = { ...bridgesOf(dir), installation: state.id }, pool = draftsPool(state.database);
    try {
      const admin = adminPool(state.database); let here: string[];
      try { here = (await admin.query('SELECT DISTINCT id FROM releases.destinations')).rows.map(r => r.id); } finally { await admin.end(); }
      /** Nobody set that stage up, and nothing ever ran for it. Someone would read that it doesn’t run as a fault. */
      const never = (stage: Stage, is: Standing['is']) => is === 'absent' && !here.includes(stage) && !existsSync(join(bridges.folder, stage, 'bridge.json'));
      if (what) {
        const was = await goOnFrom(pool, bridges, id as Stage);
        return console.log(was.is === 'older' ? `${STAGES[id as Stage].label}: what this Wiblet says counts again. If a key was on its way there, Keys in Wiblet says that it has to be entered again.` : `${STAGES[id as Stage].label} isn’t waiting for that. It ${never(id as Stage, was.is) ? 'isn’t set up here' : STANDS[was.is]}. Nothing was changed.`);
      }
      for (const stage of BRIDGED) {
        const { now } = await standing(pool, bridges, stage);
        if (never(stage, now.is)) { console.log(`${STAGES[stage].label}: isn’t set up here, so nothing of it has to run.`); continue; }
        console.log(`${STAGES[stage].label}: ${STANDS[now.is]}${now.why && now.is !== 'absent' ? ` (${now.why})` : ''}.${now.is === 'older' ? `\n  Look under People at who may do what, because an older copy can let someone in again. Then run ${TOOL} bridge go-on ${stage}.` : ''}`);
      }
    } finally { await pool.end(); }
  } },
  // It only reads the folder: no database, no private file, nothing of the Workbench. In the container it has one of its own.
  site: { needs: [0, 1], how: 'site [stage, copies or all]', async run(which = DESTINATION) {
    if (CONTAINED) throw new Stop(which === 'copies' ? 'Wiblet in Docker shows no whole copies yet. Look at one in the Workbench.' : `It is running already, at http://127.0.0.1:${SITE_PORT}/.`);
    if (which !== 'all' && which !== 'copies' && !isStage(which)) throw new Stop(`Say one of ${Object.keys(STAGES).join(', ')}, copies, or all.`);
    const at = (id: string) => folderOf(folders(checkout()), id);
    const live = which === 'copies' ? undefined : liveBeside(checkout(), which === 'all' ? Object.keys(STAGES) : [which]);
    for (const id of which === 'copies' ? [] : which === 'all' ? Object.keys(STAGES) as StageId[] : [which as StageId]) {
      const { origin } = await serveSite(at(id), STAGE_PORTS[id], { live: live?.(id) });
      console.log(`${STAGES[id].label}: ${origin}/`);
    }
    if (which === 'all' || which === 'copies') console.log(`Whole copies, opened from Wiblet: ${(await serveCopies(Object.fromEntries(Object.keys(STAGES).map(id => [id, at(id)])), COPIES_PORT)).origin}/`);
    console.log('It keeps serving when Wiblet stops. Stop it with Ctrl+C.');
  } },
  documents: { needs: [0, 1], how: 'documents [go-on]', async run(what) {
    if (what !== undefined && what !== 'go-on') throw new Stop('Say nothing, to check every document, or go-on, to do without a folder that is lost. Nothing was changed.');
    const { dir, state } = await ready(), pool = adminPool(state.database);
    try {
      const { store, trouble } = await openMedia(mediaIn(dir), state.id, pool, undefined, what === 'go-on');
      if (!store) throw new Stop(`${trouble}\n${what ? 'Nothing was changed.' : `It is ${mediaIn(dir)}. docs/setup.md says how to put it back, under “Documents”. If it is lost for good, run ${TOOL} documents go-on, and add each document again.`}`);
      const { count, bytes, missing, damaged } = await checkMedia(store, pool);
      console.log([`${count ? `${counted(count, 'document')}, ${bytes < 1e6 ? `${Math.ceil(bytes / 1000)} kB` : `${(bytes / 1e6).toFixed(1)} MB`} in all.` : 'There are no documents yet.'}${count && !missing.length && !damaged.length ? ' Each was read and is whole.' : ''}`,
        ...(missing.length ? [`Missing: ${missing.join('; ')}`] : []), ...(damaged.length ? [`Damaged: ${damaged.join('; ')}`] : []), ...(missing.length || damaged.length ? ['Put them back from a copy, or add the same files again: that mends them.'] : []),
        ...(what ? [`Restart Wiblet to use this folder.`] : [])].join('\n'));
      if (missing.length || damaged.length) process.exitCode = 1;
    } finally { await pool.end(); }
  } },
  'end-sessions': { needs: [1, 1], how: 'end-sessions <email>', async run(email) {
    const { state } = await ready(), { name, ended } = await endSessions(state.database, email!);
    console.log(ended ? `Ended ${ended === 1 ? 'the one live session' : `all ${ended} live sessions`} of ${name}. An open Workbench stops at its next request. They can sign in again.`
      : `${name} has no live session. Nothing was changed.`);
  } },
  prepare: { needs: [0, 0], how: 'prepare, which only docker compose up runs', async run() {
    if (!CONTAINED || !process.env.WIBLET_DATABASE) throw new Stop('Only docker compose up runs this.');
    console.log(prepare(CONTAINED, process.env.WIBLET_DATABASE));
    const own = process.env.WIBLET_BRIDGE;
    if (own) prepareSeeds(CONTAINED, own);
  } },
  // These need no installation, database, network or Git. They run the project's own code.
  preview: { needs: [1, 1], how: 'preview <project folder>', async run(at) {
    // Nothing on this computer leads to that port of the container that Wiblet runs in. The one for previews has no private files.
    if (CONTAINED && existsSync(CONTAINED)) throw new Stop(`With Docker, a preview has a container of its own. Run:\n  PROJECT=${quoted(at!)} docker compose up preview`);
    const shown = await preview(at!, { ...listening(PREVIEW_PORT, 4321), tell: said => { console.log(`\n${said}`); } });
    console.log(`\nSave a file to see it. Stop with Ctrl+C.`);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => { void shown.stop().then(() => process.exit(0)); });
  } },
  check: { needs: [1, 2], how: 'check <project folder> [--trusted-local-types]', async run(at, option) {
    if (option !== undefined && option !== '--trusted-local-types') throw new Stop('Use one of:\n  wiblet check <project folder>\n  wiblet check <trusted local project folder> --trusted-local-types');
    if (option && CONTAINED) throw new Stop('Full TypeScript checking is only for a trusted local project, not an installation or a container.');
    if (option) console.error('Trusted local TypeScript check: TypeScript may read files outside this project and quote them in messages.');
    console.log(await checked(at!, option ? 'trusted-local' : undefined));
  } },
  build: { needs: [1, 2], how: 'build <project folder> [new folder]', async run(at, to = join(at!, 'dist')) {
    const made = await build(at!, to).catch(error => {
      if (!['mkdir', 'mkdtemp'].includes((error as { syscall?: string }).syscall ?? '')) throw error;
      throw new Stop(`Nothing can be written to ${to} from here.${CONTAINED ? ` With Wiblet running, run:\n  docker compose exec wiblet wiblet build ${quoted(at!)} /tmp/build\n  docker compose cp wiblet:/tmp/build my-build` : ' Name another folder.'}`);
    });
    console.log(`Fixture build in ${made.out}: ${made.files.length} pages, digest ${made.digest}\nIt holds invented content and can’t be published.`);
  } },
};

const [name = '', ...rest] = process.argv.slice(2);
async function main() {
  const command = Object.hasOwn(commands, name) ? commands[name]! : undefined;
  if (!command || rest.length < command.needs[0] || rest.length > command.needs[1]) throw new Stop(`Use one of:\n${Object.values(commands).map(c => `  wiblet ${c.how}`).join('\n')}`);
  if (wrong.length) throw new Stop(`${listed(wrong)} ${wrong.length === 1 ? 'isn’t a port' : 'aren’t ports'}. Use a number from 1 to 65535. Nothing was changed.`);
  await command.run(...rest);
}
main().catch(error => {
  // Compose and database errors can repeat their input. Give the first line only, unless the words are our own.
  console.error(error instanceof Stop ? error.message : String(error?.message ?? error).split('\n')[0]);
  process.exitCode = 1;
});
