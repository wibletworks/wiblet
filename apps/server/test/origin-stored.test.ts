import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { PassThrough } from 'node:stream';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { importSite } from '../src/import.ts';
import { keepInstallation, nameOf, newClaimCode, type Installation } from '../src/installation.ts';
import { heard } from '../src/origin/apart.ts';
import { originCommands } from '../src/origin/commands.ts';
import { folderAt, origins } from '../src/origin/origin.ts';
import { NOTHING as NONE } from '../src/origin/records.ts';
import type { State } from '../src/origin/state.ts';
import { wasStored } from '../src/stored.ts';
import { updateSite } from '../src/update.ts';
import { git, repository, webServer } from './git-kit.ts';
import { bare, run, stopDatabase } from './installation-kit.ts';

// A site and where it came from are stored together or not at all, and what someone is told is what happened. The faults are PostgreSQL’s own: a refused row, and an answer that never comes.

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url)), gallery = file('../../../projects/gallery'), steps = file('../../../projects/quarry-steps'), dir = mkdtempSync(join(tmpdir(), 'wiblet-stored-')), entry = join(dir, 'main.ts'); writeFileSync(entry, '//');
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, ends: (() => Promise<unknown> | void)[] = []; let n = 0;
after(async () => { for (const end of ends.reverse()) await end(); stopDatabase(); rmSync(dir, { recursive: true, force: true }); });
const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms));

/**
 * Between Wiblet and its database. What stores a site or its place is told apart by the row it writes, and `next` says what becomes of its COMMIT: `lost` is done and the answer never arrives,
 * `never` doesn’t reach the database, `late` gets there two seconds after the line is gone, and `silent` is done while the line stays open without a word. After it `done` runs.
 * The next `refuse` connections don’t come about. `before` runs before the first thing that `says` fits gets there.
 */
async function between(port: number) {
  const it = { port: 0, next: null as 'lost' | 'never' | 'late' | 'silent' | null, done: async () => {}, refuse: 0, before: null as { says: RegExp; does: () => Promise<unknown> } | null, lines: new Set<Socket>() }, { lines } = it;
  const server = createServer(near => {
    if (it.refuse > 0) { it.refuse--; return void near.destroy(); }
    const far = connect(port, '127.0.0.1'); lines.add(near).add(far); let stores = false, does: typeof it.next = null;
    for (const [one, other] of [[near, far], [far, near]] as const) one.on('error', () => {}).on('close', () => { lines.delete(one); if (does !== 'late') other.destroy(); });
    near.on('data', part => { const says = part.toString('latin1'); if (/INSERT INTO installation\.sites|UPDATE installation\.(sites|origin)/.test(says)) stores = true;
      if (it.next && stores && says.includes('COMMIT\0')) { does = it.next; it.next = null; if (does === 'never') { near.destroy(); void it.done(); return; } if (does === 'late') { near.destroy(); setTimeout(() => far.write(part), 2000); return; } }
      if (it.before?.says.test(says)) { const { does } = it.before; it.before = null; void does().then(() => far.write(part)); return; }
      far.write(part); });
    far.on('data', part => { if (!does) return void near.write(part); if (does === 'lost') near.destroy(); if (does === 'late') far.destroy(); void it.done(); });
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok)); it.port = (server.address() as AddressInfo).port; ends.push(() => { for (const l of lines) l.destroy(); server.close(); });
  return it;
}
/** An installation that Ada owns, as a browser and a terminal reach it, and a public repository with a site. */
async function world() {
  const at = join(dir, `w${++n}`), projects = join(at, 'projects'), kept = join(at, 'private'); mkdirSync(projects, { recursive: true }); mkdirSync(kept); cpSync(gallery, join(projects, 'gallery'), { recursive: true });
  const real: Installation = await bare(), line = await between(real.database.port), state = { ...real, established: true, database: { ...real.database, port: line.port } };
  const repo = repository({ 'README.md': 'made up' }); cpSync(gallery, repo.work, { recursive: true }); const manifest = join(repo.work, 'wiblet.json'); repo.push(); const web = await webServer(repo.dir); ends.push(() => { web.stop(); repo.done(); });
  const here = { installation: nameOf(state), database: state.database, dir: kept, builds: join(at, 'builds'), projects, place: '/home/ada/wiblet', env: { WIBLET_SECRETS: join(at, 'secrets'), WIBLET_AGENTS: join(at, 'agents'), WIBLET_PROJECTS: projects, WIBLET_GIT_NEARBY: 'localhost', WIBLET_GIT_CA: web.ca } };
  const it = origins(here), on = await run(real, entry, { origins: it }); ends.push(async () => { await it.end(); await on.stop(); }); keepInstallation(kept, state);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(real.database), ...ada } })).status, 201); const cookie = await on.signIn(ada);
  const asked = async (body?: object) => { const r = await on.http(body ? 'POST' : 'GET', '/api/source', { cookie, ...(body ? { body } : {}) }); assert.equal(r.status, 200, r.text); return r.json as State; };
  const row = async (sql: string) => (await on.admin.query(sql)).rows[0];
  return {
    real, line, on, cookie, projects, repo, address: `https://localhost:${web.port}/yard.git`, asked,
    /** As a screen does: until nothing is under way. */
    async does(body: object) { let s = await asked(body); for (let i = 0; s.busy && i < 600; i++) { await wait(100); s = await asked(); } return s; },
    /** One of the commands about where a site comes from, with what it printed. */
    async typed(name: string, ...words: string[]) { const said: string[] = [], log = console.log; console.log = (...all: unknown[]) => { said.push(all.join(' ')); };
      try { await originCommands({ here: async () => here, tool: 'wiblet', quoted: w => w })[name]!.run(...words); } catch (error) { said.push((error as Error).message); } finally { console.log = log; process.exitCode = 0; } return said.join('\n'); },
    /** The whole program, as in a container. There `projects/` is this checkout’s. */
    wiblet: (...words: string[]) => new Promise<{ failed: boolean; says: string }>(ok => { execFile(process.execPath, [file('../src/wiblet.ts'), ...words], { env: { ...process.env, WIBLET_PRIVATE: kept } }, (error, out, err) => ok({ failed: !!error, says: out + err })); }),
    /** Another name in the repository, pushed. */
    push(name: string) { writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), name }, null, 2)); repo.push(); return git(repo.work, 'rev-parse', 'HEAD'); },
    site: () => row('SELECT name, digest FROM installation.sites'), from: () => row('SELECT way, folder, branch, commit, before FROM installation.origin'),
    /** The row that says where a site comes from can’t be written once other files came in than those that are here now. */
    async refuse() { await on.admin.query(`CREATE FUNCTION installation.made_up() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (SELECT max(digest) FROM installation.sites) IS DISTINCT FROM ${(await row("SELECT quote_nullable(max(digest)) AS is FROM installation.sites")).is} THEN RAISE EXCEPTION 'a made-up fault'; END IF; RETURN NEW; END $$; CREATE TRIGGER made_up BEFORE UPDATE ON installation.origin FOR EACH ROW EXECUTE FUNCTION installation.made_up()`); },
    /** PostgreSQL leaves that change out, and says no word. */
    async skip() { await on.admin.query('CREATE FUNCTION installation.made_up() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$; CREATE TRIGGER made_up BEFORE UPDATE ON installation.origin FOR EACH ROW EXECUTE FUNCTION installation.made_up()'); },
    async mend() { await on.admin.query('DROP FUNCTION installation.made_up() CASCADE'); },
  };
}
const NOTHING = /Nothing was brought in/;

test('in a browser: where a site came from can’t be stored, so neither is it, the first time and as an update', async () => {
  const w = await world(); await w.does({ do: 'connect', address: w.address }); let s = await w.does({ do: 'fetch', address: w.address, branch: 'main' }); assert.ok(s.found, JSON.stringify(s.trouble)); const first = git(w.repo.work, 'rev-parse', 'HEAD');
  await w.refuse(); s = await w.does({ do: 'bring-in', mark: s.found.mark }); assert.match(s.trouble!.says, NOTHING); assert.equal(s.site, null); assert.equal(await w.site(), undefined);
  await w.mend(); await w.skip(); s = await w.does({ do: 'bring-in', mark: s.found!.mark }); assert.match(s.trouble!.says, NOTHING); assert.equal(await w.site(), undefined);
  // The same press once more, when it can be.
  await w.mend(); s = await w.does({ do: 'bring-in', mark: s.found!.mark }); assert.equal(s.trouble, undefined); assert.deepEqual(s.site, { name: 'Ninefold Yard' }); assert.deepEqual(await w.from(), { way: 'git', folder: null, branch: 'main', commit: first, before: null });
  const was = await w.site(), second = w.push('Ninefold Yard Two'); s = await w.does({ do: 'look' }); assert.ok(s.found?.plan);
  await w.refuse(); s = await w.does({ do: 'bring-in', mark: s.found.mark }); assert.match(s.trouble!.says, NOTHING); assert.deepEqual(await w.site(), was); assert.equal((await w.from()).commit, first);
  await w.mend(); await w.skip(); s = await w.does({ do: 'bring-in', mark: s.found!.mark }); assert.match(s.trouble!.says, NOTHING); assert.deepEqual(await w.site(), was);
  await w.mend(); s = await w.does({ do: 'bring-in', mark: s.found!.mark }); assert.equal(s.trouble, undefined); assert.equal(s.site!.name, 'Ninefold Yard Two'); assert.equal((await w.from()).commit, second);
});

test('with the commands: the same for pull, import and update, and each says so', async () => {
  const w = await world(), code = (said: string) => / pull ([0-9a-f]{48})/.exec(said)?.[1] ?? assert.fail(said);
  let mark = code(await w.typed('connect', w.address)); await w.refuse(); assert.match(await w.typed('pull', mark), NOTHING); assert.equal(await w.site(), undefined); await w.mend(); assert.match(await w.typed('pull', mark), /is in\./);
  const second = w.push('Ninefold Yard Two'), was = await w.site(); mark = code(await w.typed('pull')); await w.refuse(); assert.match(await w.typed('pull', mark), NOTHING); assert.deepEqual(await w.site(), was); await w.mend(); assert.match(await w.typed('pull', mark), /is up to date/); assert.equal((await w.from()).commit, second);

  const x = await world(); await x.refuse(); let said = await x.wiblet('import', steps); assert.ok(said.failed); assert.match(said.says, /Nothing was changed/); assert.equal(await x.site(), undefined);
  await x.mend(); said = await x.wiblet('import', steps); assert.match(said.says, /is imported/); assert.deepEqual([(await x.from()).way, (await x.from()).folder], ['folder', 'quarry-steps']);
  const next = join(dir, 'next'); cpSync(steps, next, { recursive: true }); const m = JSON.parse(readFileSync(join(next, 'wiblet.json'), 'utf8')); writeFileSync(join(next, 'wiblet.json'), JSON.stringify({ ...m, name: 'Quarry Steps Two' }));
  const old = await x.site(), agreed = / update \S+ ([0-9a-f]{8})/.exec((await x.wiblet('update', next)).says)![1]!; await x.refuse(); said = await x.wiblet('update', next, agreed); assert.ok(said.failed); assert.match(said.says, /Nothing was changed/); assert.deepEqual(await x.site(), old);
  await x.mend(); x.line.next = 'never'; said = await x.wiblet('update', next, agreed); assert.ok(said.failed); assert.match(said.says, /Nothing was changed/); assert.deepEqual(await x.site(), old);
  x.line.next = 'lost'; said = await x.wiblet('update', next, agreed); assert.match(said.says, /is updated/); assert.equal(x.line.next, null); assert.equal((await x.site()).name, 'Quarry Steps Two'); assert.equal((await x.from()).way, null, 'that folder isn’t in projects/');
});

test('a change to where it came from that is left out without a word stops the rest too', async () => {
  const x = await world(), db = x.real.database, source = { given: { ...NONE, way: 'folder' as const, folder: 'quarry-steps' } }, left = /where it came from wasn’t stored/;
  await x.skip(); await assert.rejects(importSite(db, steps, { source }), left); assert.equal(await x.site(), undefined); let said = await x.wiblet('import', steps); assert.ok(said.failed); assert.match(said.says, /Nothing was changed/); assert.equal(await x.site(), undefined);
  // The site is here, and its place isn’t known. Nobody is told that it is now.
  await importSite(db, steps); const old = await x.site(); await assert.rejects(importSite(db, steps, { source }), left); await assert.rejects(updateSite(db, steps, { source }), left);
  const next = join(dir, 'left-out'); cpSync(steps, next, { recursive: true }); const m = JSON.parse(readFileSync(join(next, 'wiblet.json'), 'utf8')); writeFileSync(join(next, 'wiblet.json'), JSON.stringify({ ...m, name: 'Quarry Steps Two' }));
  const shown = await updateSite(db, next); assert.ok('mark' in shown); await assert.rejects(updateSite(db, next, { agreed: shown.mark, source }), left); assert.deepEqual(await x.site(), old);
  await x.mend(); assert.equal((await updateSite(db, next, { agreed: shown.mark, source })).status, 'done'); assert.equal((await x.from()).folder, 'quarry-steps');
});

test('the number of a transaction is whole, however it arrives, or it is none', async () => {
  const line = () => { const l = new PassThrough(); return { l, is: heard(l) }; }, turn = () => new Promise(ok => setImmediate(ok));
  const a = line(); assert.equal(a.is(), undefined); a.l.write('123'); await turn(); a.l.write('456\n'); await turn(); assert.equal(a.is(), '123456');
  for (const said of ['123', '12x\n', '1\n2\n', `${'9'.repeat(21)}\n`]) { const b = line(); b.l.write(said); await turn(); assert.equal(b.is(), '', JSON.stringify(said)); }
  // Nobody is asked about it, so nobody can answer: this database isn’t there.
  await assert.rejects(wasStored({ host: '127.0.0.1', port: 1, name: 'none', password: 'made up' } as never, ''), /no number/);
});

test('an answer that gets lost: what is there is what is said, and where it came from is there with it', async () => {
  const w = await world(); await w.does({ do: 'connect', address: w.address }); let s = await w.does({ do: 'fetch', address: w.address, branch: 'main' }); const first = git(w.repo.work, 'rev-parse', 'HEAD');
  w.line.next = 'never'; s = await w.does({ do: 'bring-in', mark: s.found!.mark }); assert.match(s.trouble!.says, NOTHING); assert.deepEqual([s.site, await w.site()], [null, undefined]);
  w.line.next = 'lost'; s = await w.does({ do: 'bring-in', mark: s.found!.mark }); assert.equal(w.line.next, null); assert.equal(s.trouble, undefined); assert.deepEqual(s.site, { name: 'Ninefold Yard' }); assert.equal((await w.from()).commit, first);
  // The program that stores it ends before it can say that it did, and what is said of the site’s files doesn’t hide it.
  const marks = join(w.repo.work, 'template/components/marks.ts'); writeFileSync(marks, readFileSync(marks, 'utf8').replace("String(value ?? '')", "String(value === -0 ? 0 : value ?? '')"));
  const second = w.push('Ninefold Yard Two'); s = await w.does({ do: 'look' }); w.line.done = async () => { w.line.done = async () => {}; execFile('pkill', ['-KILL', '-P', String(process.pid), '-f', 'origin/apart\\.ts$']); };
  w.line.next = 'silent'; s = await w.does({ do: 'bring-in', mark: s.found!.mark }); assert.equal(w.line.next, null); assert.equal(s.trouble, undefined); assert.equal(s.site!.name, 'Ninefold Yard Two'); assert.equal((await w.from()).commit, second);
  // Whoever stops being an owner during a look puts nothing right by it.
  await w.on.admin.query('UPDATE installation.origin SET commit = NULL'); let gone = false; w.line.before = { says: /^Q[^]{4}ROLLBACK; BEGIN/, does: async () => { gone = true; await w.on.admin.query("BEGIN; SET LOCAL session_replication_role = replica; DELETE FROM site_owners; UPDATE installation.installation SET owner = 'someone else'; COMMIT"); } };
  await w.on.http('POST', '/api/source', { cookie: w.cookie, body: { do: 'look' } }); for (let i = 0; !gone && i < 300; i++) await wait(100); assert.ok(gone); await wait(1500); assert.equal((await w.from()).commit, null);
  // The commands for a folder ask the same way.
  const x = await world(); x.line.next = 'never'; let said = await x.wiblet('import', steps); assert.ok(said.failed); assert.match(said.says, /Nothing was changed/); assert.equal(await x.site(), undefined);
  // Someone else’s change right after it makes it no less true.
  x.line.done = async () => { x.line.done = async () => {}; await x.on.admin.query("UPDATE installation.sites SET digest = repeat('f', 64)"); };
  x.line.next = 'lost'; said = await x.wiblet('import', steps); assert.ok(!said.failed, said.says); assert.match(said.says, /is imported/); assert.equal((await x.from()).folder, 'quarry-steps');
  // The database has the last step only after it was asked what became of it.
  const z = await world(); z.line.next = 'late'; said = await z.wiblet('import', steps); assert.ok(!said.failed, said.says); assert.match(said.says, /is imported/); assert.equal((await z.from()).folder, 'quarry-steps');
});

test('when nobody can tell whether it came in, that is said, and the same once more tells', async () => {
  const w = await world(); await w.does({ do: 'connect', address: w.address }); let s = await w.does({ do: 'fetch', address: w.address, branch: 'main' }); const { mark } = s.found!, commit = git(w.repo.work, 'rev-parse', 'HEAD');
  // It is stored, and then nobody can connect for a while: neither the program that stores it nor the one that started that.
  w.line.done = async () => { w.line.done = async () => {}; w.line.refuse = 6; };
  w.line.next = 'lost'; s = await w.does({ do: 'bring-in', mark }); assert.equal(s.trouble?.code, 'unsure', JSON.stringify(s.trouble)); assert.match(s.trouble.says, /can’t tell whether it came in/); assert.doesNotMatch(JSON.stringify(s.trouble), NOTHING); assert.equal(w.line.refuse, 0);
  const stored = await w.site(); assert.equal(stored.name, 'Ninefold Yard'); assert.deepEqual(s.site, { name: 'Ninefold Yard' }, 'so the first launch goes on');
  s = await w.does({ do: 'bring-in', mark }); assert.equal(s.trouble, undefined); assert.deepEqual(await w.site(), stored); assert.equal((await w.from()).commit, commit);
  // The database is gone for good, for a command.
  const x = await world(); x.line.done = async () => { x.line.done = async () => {}; x.line.refuse = Infinity; }; x.line.next = 'lost'; let said = await x.wiblet('import', steps); assert.ok(said.failed); assert.match(said.says, /can’t tell whether it came in/); assert.doesNotMatch(said.says, /Nothing was changed/);
  x.line.refuse = 0; said = await x.wiblet('import', steps); assert.match(said.says, /is here already, from these same files\. Nothing was changed/); assert.equal((await x.from()).folder, 'quarry-steps');
  const y = await world(), code = / pull ([0-9a-f]{48})/.exec(await y.typed('connect', y.address))![1]!; y.line.done = async () => { y.line.done = async () => {}; y.line.refuse = Infinity; for (const l of y.line.lines) l.destroy(); }; y.line.next = 'lost';
  const told = await y.typed('pull', code); assert.match(told, /can’t tell whether it came in\.\nTo see whether it is in, run:\n  wiblet pull$/); y.line.refuse = 0; assert.match(await y.typed('pull', code), /is here already, as it is from/); assert.equal((await y.from()).commit, git(y.repo.work, 'rev-parse', 'HEAD'));
  // It answers again a moment later, but what was chosen couldn’t be read when it went wrong. That hides nothing.
  y.push('Ninefold Yard Two'); const next = / pull ([0-9a-f]{48})/.exec(await y.typed('pull'))![1]!; y.line.done = async () => { y.line.done = async () => {}; y.line.refuse = 7; for (const l of y.line.lines) l.destroy(); }; y.line.next = 'lost';
  assert.match(await y.typed('pull', next), /can’t tell whether it came in/); assert.equal(y.line.refuse, 0); assert.equal((await y.site()).name, 'Ninefold Yard Two');
});

test('an installation that was left without where its site came from gets it back from the same files, and keeps the site', async () => {
  // As an older Wiblet left it: the site is in, and its commit isn’t kept.
  const w = await world(); await w.does({ do: 'connect', address: w.address }); let s = await w.does({ do: 'fetch', address: w.address, branch: 'main' }); await importSite(w.real.database, w.repo.work); const stored = await w.site(); assert.equal((await w.from()).commit, null);
  s = await w.does({ do: 'look' }); assert.equal(s.found?.plan, ''); assert.equal((await w.from()).commit, git(w.repo.work, 'rev-parse', 'HEAD')); assert.deepEqual(await w.site(), stored);
  // Left like that and then brought up to date, without looking first.
  await w.on.admin.query('UPDATE installation.origin SET commit = NULL'); const next = w.push('Ninefold Yard Two'); s = await w.does({ do: 'look' }); assert.ok(s.found?.plan); assert.equal((await w.from()).commit, null, 'looking at other files puts nothing right'); s = await w.does({ do: 'bring-in', mark: s.found.mark }); assert.deepEqual([s.trouble, s.site!.name, (await w.from()).commit], [undefined, 'Ninefold Yard Two', next]);
  // A site from before any of this was kept is no fault. It is only said that Wiblet doesn’t know.
  const y = await world(); await importSite(y.real.database, steps); s = await y.asked(); assert.deepEqual([s.site?.name, s.way, s.trouble, s.before, s.faults], ['Quarry Steps', undefined, undefined, undefined, undefined]); assert.match(await y.typed('pull'), /Wiblet doesn’t know where to look: this site came in before Wiblet kept that/); assert.equal((await y.does({ do: 'look' })).trouble, undefined); assert.equal((await y.from()).way, null);
  // Other files are never taken for them.
  const x = await world(); await importSite(x.real.database, steps); const old = await x.site(), other = join(dir, 'other'); cpSync(steps, other, { recursive: true }); const m = JSON.parse(readFileSync(join(other, 'wiblet.json'), 'utf8')); writeFileSync(join(other, 'wiblet.json'), JSON.stringify({ ...m, name: 'Quarry Steps Two' }));
  assert.match((await x.wiblet('import', other)).says, /from other files than these/); assert.equal((await x.from()).way, null);
  let said = await x.wiblet('import', steps); assert.match(said.says, /is here already, from these same files\. The site wasn’t changed\. Wiblet looks for changes in projects\/quarry-steps from now on\./); assert.equal((await x.from()).folder, 'quarry-steps'); assert.deepEqual(await x.site(), old);
  assert.match((await x.wiblet('import', steps)).says, /Nothing was changed/); await x.on.admin.query('UPDATE installation.origin SET way = NULL, folder = NULL');
  assert.match((await x.wiblet('update', steps)).says, /The site wasn’t changed\. Wiblet looks for changes in projects\/quarry-steps/); assert.equal((await x.from()).folder, 'quarry-steps');
  // The place is stored or not, like a site, and what is said of it goes by that.
  for (const how of ['import', 'update']) { await x.on.admin.query('UPDATE installation.origin SET way = NULL, folder = NULL'); x.line.next = 'never'; said = await x.wiblet(how, steps); assert.ok(said.failed, how); assert.match(said.says, /Nothing was changed/); assert.equal((await x.from()).way, null); x.line.next = 'lost'; assert.match((await x.wiblet(how, steps)).says, /Wiblet looks for changes in projects\/quarry-steps/); assert.equal((await x.from()).folder, 'quarry-steps'); }
  // Someone had tried the example and gone back. The folder’s name alone says nothing.
  await x.on.admin.query('UPDATE installation.origin SET way = NULL'); assert.match((await x.wiblet('import', steps)).says, /Wiblet looks for changes in/); assert.equal((await x.from()).way, 'folder');
  // The same files from elsewhere take nothing away on an import. Whoever isn’t an owner puts nothing right, and neither does a look at a place that isn’t the one chosen now.
  const same = join(dir, 'same'); cpSync(steps, same, { recursive: true }); assert.match((await x.wiblet('import', same)).says, /Nothing was changed/); assert.equal((await x.from()).folder, 'quarry-steps');
  const missing = { given: { ...NONE, way: 'folder' as const, folder: 'same' } }; await assert.rejects(updateSite(x.real.database, same, { by: 'someone', source: missing }), /Only an owner/); await updateSite(x.real.database, same, { source: { row: missing.given, commit: 'made up' } }); assert.deepEqual([(await x.from()).folder, (await x.from()).commit], ['quarry-steps', null]);
  // Looking at what is as it was waits for nobody.
  const hold = await x.on.admin.connect(); await hold.query('BEGIN; SELECT FROM installation.installation FOR UPDATE'); assert.deepEqual(await updateSite(x.real.database, steps, { source: folderAt({ projects: file('../../../projects') }, steps) }).then(u => u.status), 'already'); await hold.query('COMMIT'); hold.release();
  // Another version came in just before it was put right. Then these aren’t the site’s files any more, and what would change is said.
  await x.on.admin.query('UPDATE installation.origin SET way = NULL, folder = NULL'); x.line.before = { says: /^Q[^]{4}ROLLBACK; BEGIN/, does: () => x.on.admin.query("UPDATE installation.sites SET digest = repeat('f', 64), name = 'Another'") };
  said = await x.wiblet('update', steps); assert.equal(x.line.before, null); assert.doesNotMatch(said.says, /is here already/); assert.match(said.says, / update \S+ [0-9a-f]{8}/); assert.equal((await x.from()).way, null);
  // A repository that someone connected stays the place.
  await x.on.admin.query('UPDATE installation.sites SET digest = $1, name = $2', [old.digest, old.name]);
  await x.on.admin.query(`UPDATE installation.origin SET way = 'git', folder = NULL, address = '{"ssh":false,"host":"example.test","port":443,"path":"/a/b.git"}'`); said = await x.wiblet('import', steps); assert.match(said.says, /Nothing was changed/); assert.equal((await x.from()).way, 'git');
});
