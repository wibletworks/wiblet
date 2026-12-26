import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { Pool } from 'pg';
import { adminPool, type DatabaseSettings } from '../database.ts';
import { wasStored } from '../stored.ts';
import { readAddress, serverOf, shown, urlOf, type Address } from '../git/address.ts';
import { isBranch, isFolder, KIND_NAMES, type Fetched, type Question } from '../git/fetch.ts';
import type { For, Kept, KeySaid } from '../git/keys.ts';
import { askOf, type Answered, type Talk } from '../git/programs.ts';
import { deployKeysAt, hostOf, keysOf, overSsh, type Shown } from '../git/servers.ts';
import type { Program } from '../git/wire.ts';
import { isName, Stop } from '../installation.ts';
import { tidy, type Problem } from '../project.ts';
import { madeFor } from '../version.ts';
import { apart, type Seen, type Work } from './apart.ts';
import { inSite, layOut, sweep } from './incoming.ts';
import { isOwner, NOTHING, place, readKeys, readRow, readServers, siteHere, writeRow, type KeyRow, type Row, type Source } from './records.ts';
import type { Ask, Fault, Found, Repository, State, Trouble, Way } from './state.ts';
import { addressTrouble, ASK_PASSWORD, BUSY, fetchTrouble, keyTrouble, others, short } from './words.ts';

// Where an installation’s site comes from: choosing it, reading it, looking at it whole, and bringing it in. The screens and the commands both ask here, and what
// they share is in the database. It has the database’s administrator login, which the server that answers requests hasn’t, so it asks who is an owner itself.

export interface Here {
  installation: string; database: DatabaseSettings;
  /** Private files, the site’s compiled designs, the projects folder as this program sees it, and as a person does. */
  dir: string; builds: string; projects: string; place?: string | undefined;
  /** For Node: where the secrets of keys are. In Docker each program has its own places. */
  env?: { [name: string]: string };
}
/** Someone signed in, or whoever typed a command. */
export type Who = { actor: string; /** They gave their password lately. */ sure: boolean } | 'terminal';
export const EXAMPLE = 'gallery';
/** What came with Wiblet to look at. Not a site of theirs. */
const OURS = new Set([EXAMPLE, 'quarry-steps']);
class No extends Error { trouble: Trouble; constructor(trouble: Trouble) { super(trouble.says); this.trouble = trouble; } }
const no = (trouble: Trouble): never => { throw new No(trouble); };

/** What only this program knows: what is under way, what was found last, and what went wrong. All of it can be had again. */
interface Now { busy?: NonNullable<State['busy']> | undefined; trouble?: Trouble | undefined; prints?: { server: string; shown: Shown[] } | undefined; found?: Found | undefined; faults?: Fault[] | undefined; left?: Found['left'] | undefined; version?: string | undefined; at?: string | undefined; commit?: string | undefined; /** The mark that the program that read it knows it by. */ plain?: string | undefined; /** What `found` and `faults` were found in. */ of?: string | undefined; /** What `trouble` was about. Not there if that couldn’t be read, and then it is said in any case. */ about?: string | undefined }
/** A command and the server share the row, and each has its own `Now`. What one of them found is of no use once the other chose something else. */
const chosen = (r: Row) => JSON.stringify([r.way, r.folder, r.address && [serverOf(r.address), urlOf(r.address)], r.branch, r.part, r.way === 'git' ? r.key : null]);
/** What someone says yes to: these files and this plan, from this repository, key, branch, folder and commit. Any other is another mark. Empty when nothing is new. */
const markFor = (plain: string, of: string, commit: string | undefined) => plain && createHash('sha256').update(JSON.stringify([plain, of, commit ?? ''])).digest('hex');
const asked = (r: Row) => JSON.stringify([r.way, r.address && [serverOf(r.address), urlOf(r.address)]]);
const TERMINAL = 'terminal';

/** For `import` and `update`, which bring a site in from a folder. One in `projects/` is where Wiblet looks for changes from then on, unless someone connected a repository. */
export function folderAt({ projects }: Pick<Here, 'projects'>, at: string): Source {
  const folder = relative(resolve(projects), resolve(at)), here = isFolder(folder) && folder !== '' && !folder.includes('/');
  return { given: { ...NOTHING, ...(here ? { way: folder === EXAMPLE ? 'example' as const : 'folder' as const, folder } : {}) } };
}

/** The site and where it is from are stored together, so whatever stopped it left both as they were. */
export const unchanged = (error: unknown): never => { throw error instanceof Stop ? error : new Stop(`${String((error as Error)?.message ?? error).split('\n')[0]}\nNothing was changed.`); };
/** What a command says when only that was missing. */
export const keptNow = (source: Source) => { const { way, folder } = 'given' in source ? source.given : source.row;
  return `The site wasn’t changed. ${way === 'folder' ? `Wiblet looks for changes in projects/${folder} from now on.` : way ? 'Wiblet has it as the example from now on.' : 'This folder isn’t directly in projects/, so Wiblet doesn’t look for changes any more.'}`; };

export function origins(here: Here) {
  let pool: Pool | undefined, now: Now = {}, turn = 0, stop = new AbortController(), working: Promise<void> | undefined, can: boolean | undefined;
  const mine = (at: string | undefined): at is string => !!at?.startsWith(incoming);
  const db = () => pool ??= adminPool(here.database), incoming = join(here.dir, 'incoming'); sweep(incoming);
  const drop = () => { if (mine(now.at)) rmSync(now.at, { recursive: true, force: true }); };

  const ask = async <P extends Program>(program: P, said: Talk[P]['asked'], bytes: Buffer[] = []): Promise<Answered<Talk[P]['says']>> =>
    await askOf(program, said, { bytes, env: here.env ?? {}, signal: stop.signal }) ?? no(others.absent(program));
  const whose = (server: string): For => ({ installation: here.installation, server });
  /** Asked again until it can: with Docker it may start a moment later. */
  const makes = async () => can ||= await ask('make', { what: 'can' }).then(a => { a.close(); return 'can' in a.said && a.said.can; }, () => false);

  /** Sites in the projects folder. A link there leads elsewhere, so it isn’t one. */
  const projects = (): { folder: string; name: string }[] => {
    let names: string[]; try { names = readdirSync(here.projects); } catch { return []; }
    return names.filter(n => !OURS.has(n) && isFolder(n) && !n.includes('/')).sort().flatMap(folder => { const at = join(here.projects, folder), file = join(at, 'wiblet.json');
      try { if (!lstatSync(at).isDirectory() || !lstatSync(file).isFile() || lstatSync(file).size > 1_000_000) return []; const { name } = JSON.parse(readFileSync(file, 'utf8')) as { name?: unknown }; return [{ folder, name: isName(name) ? name : folder }]; } catch { return existsSync(file) ? [{ folder, name: folder }] : []; } });
  };
  const seenBy = (folder: string) => `${here.place ? `${here.place.replace(/[\\/]+$/, '')}/` : ''}projects/${folder}`;

  const state = async (): Promise<State> => {
    const under = working, [row, keys, servers, site] = await Promise.all([readRow(db()), readKeys(db()), readServers(db()), siteHere(db())]);
    const ways: Way[] = [...await makes() ? ['new' as const] : [], 'git', 'folder', ...existsSync(join(here.projects, EXAMPLE, 'wiblet.json')) ? ['example' as const] : []];
    const { address: a } = row, named = (await db().query('SELECT id, name FROM identity."user"')).rows as { id: string; name: string }[], by = (id: string) => named.find(p => p.id === id)?.name ?? (id === TERMINAL ? 'Someone at this computer' : 'Someone'), is = now.of === chosen(row) ? now : {};
    if (working !== under) return state(); // What was under way ended after the row was read, so the two don’t fit, and it would look as if nothing had been found.
    if (mine(now.at)) try { utimesSync(now.at, new Date(), new Date()); } catch { /* It is looked for again before it is used. */ } // `sweep` leaves what someone still looks at.
    const unmet = !!a?.ssh && !keysOf(serverOf(a)) && !servers.some(s => s.server === serverOf(a));
    const repository: Repository | undefined = a ? { address: shown(a), host: hostOf(a.host), server: serverOf(a), ssh: a.ssh, ...(a.ssh && deployKeysAt(a) ? { keysAt: deployKeysAt(a)! } : {}), ...(row.key ? { key: row.key } : {}), ...(row.branches ? { branches: row.branches } : {}), ...(row.branch ? { branch: row.branch } : {}),
      ...(row.folders ? { folders: row.folders } : {}), ...(row.part !== null ? { folder: row.part } : {}), ...(unmet ? { unmet: true as const, ...(now.prints?.server === serverOf(a) ? { fingerprints: now.prints.shown } : {}) } : {}) } : undefined;
    return { site: site ? { name: site.name } : null, ways, projects: projects(), ...(row.way ? { way: row.way } : {}),
      ...((row.way === 'new' || row.way === 'folder') && row.folder ? { folder: { path: seenBy(row.folder), made: existsSync(join(here.projects, row.folder, 'wiblet.json')) } } : {}), ...(repository && (row.way === 'git' || !row.way && !site) ? { repository } : {}), // Before anything is chosen it is what the form starts with.
      ...(is.found ? { found: is.found } : {}), ...(is.faults ? { faults: is.faults } : {}), ...(is.left ? { left: is.left } : {}), ...(is.faults && is.version ? { version: is.version } : {}), ...(now.trouble && (now.about === undefined || now.about === asked(row)) && !(now.trouble.code === 'unknown-server' && !unmet) /* Someone agreed in a terminal. */ ? { trouble: now.trouble } : {}), ...(row.before ? { before: row.before.address ? [shown(row.before.address), row.before.branch && short(row.before.branch), row.before.part && `in ${short(row.before.part)}`].filter(Boolean).join(', ') : row.before.folder ? seenBy(short(row.before.folder)) : '' } : {}), ...(now.busy || working ? { busy: now.busy ?? 'reading' } : {}),
      keys: keys.map(k => ({ id: k.id, name: k.name, server: k.server, public: `${k.public} wiblet`, fingerprint: k.fingerprint, made: k.made, added: k.added_at.toISOString(), ...(k.used_at ? { lastUsed: k.used_at.toISOString() } : {}), used: row.way === 'git' && row.key === k.id, ...(k.lost ? { lost: true as const } : {}) })),
      servers: servers.map(s => ({ server: s.server, fingerprints: s.prints, since: s.agreed_at.toISOString(), by: by(s.agreed_by) })) };
  };

  // ---- Reading a repository ----

  /** Asks `fetch`, with the key lent for as long as that takes. */
  async function fetching<T extends Fetched>(at: Address, key: string | null, more: Pick<Question, 'what' | 'branch' | 'folder'>): Promise<{ said: Exclude<T, { problem: unknown }>; bytes: Buffer[] }> {
    const server = serverOf(at), agreed = keysOf(server) ? undefined : (await readServers(db())).find(s => s.server === server)?.prints.map(p => p.sha256), k = at.ssh && key ? (await readKeys(db())).find(x => x.id === key) : undefined;
    let lent: { close(): void } | undefined, agent: string | undefined;
    if (k) {
      if (k.server !== server) no(fetchTrouble('locked', { of: server, ssh: true, keyed: false })); // A key is for one server.
      const got = await ask('keys', { what: 'lend', for: whose(server), id: k.id, fingerprint: k.fingerprint, sealed: k.sealed }); lent = got;
      if ('problem' in got.said) { got.close(); if (got.said.problem === 'lost-key') await db().query('UPDATE installation.git_keys SET lost = true WHERE id = $1', [k.id]); no(keyTrouble(got.said.problem)); }
      agent = (got.said as { agent: string }).agent;
    }
    try {
      const { said, bytes, close } = await ask('fetch', { at, ...(agreed ? { agreed } : {}), ...more, ...(k ? { key: { public: k.public, agent: agent! } } : {}) }); close();
      if ('problem' in said) { if (said.problem === 'unknown-server') now.prints = { server, shown: (said.shown ?? []).slice(0, 10).map(({ kind, sha256 }) => ({ kind: tidy(String(kind)).slice(0, 40), sha256: tidy(String(sha256)).slice(0, 100) })) }; if (said.problem === 'other-server' && keysOf(server)) no(others.imposter(server)); no(fetchTrouble(said.problem, { of: server, ssh: at.ssh, keyed: !!k, node: !!here.env, here: !!await siteHere(db()), ...(more.folder ? { folder: more.folder } : {}), which: KIND_NAMES.find(k => k === said.which) })); }
      if (k) await db().query('UPDATE installation.git_keys SET used_at = clock_timestamp(), lost = false WHERE id = $1', [k.id]);
      return { said: said as Exclude<T, { problem: unknown }>, bytes };
    } finally { lent?.close(); }
  }
  /** Which branches there are. A private repository of a host that Wiblet knows is asked for over SSH, because there it can have a key. */
  async function readBranches(row: Row): Promise<void> {
    now.busy = 'reading'; now.prints = undefined;
    const at = row.address!, read = async (a: Address) => (await fetching<Extract<Fetched, { branches: string[] }>>(a, row.key, { what: 'look' })).said.branches;
    let branches: string[];
    try { branches = await read(at); }
    catch (error) { const ssh = error instanceof No && error.trouble.code === 'no-access' ? overSsh(at) : undefined; if (!ssh) throw error; await writeRow(db(), { address: ssh }, at); return no(fetchTrouble('locked', { of: serverOf(ssh), ssh: true, keyed: false })); }
    if (!Array.isArray(branches) || !branches.length || !branches.every(isBranch)) no(fetchTrouble('no-branch', { of: serverOf(at), ssh: at.ssh, keyed: !!row.key }));
    await writeRow(db(), { branches, ...(row.branch && branches.includes(row.branch) ? {} : { branch: null }) }, at);
  }
  async function take(row: Row): Promise<Row | undefined> {
    now.busy = 'fetching';
    const { said, bytes } = await fetching<Extract<Fetched, { names: string[] } | { folders: string[] }>>(row.address!, row.key, { what: 'take', branch: row.branch!, ...(row.part !== null ? { folder: row.part } : {}) });
    if ('folders' in said) { await writeRow(db(), { folders: said.folders.filter(isFolder) }, row.address!); return undefined; }
    if (!isFolder(said.folder)) throw new Error('a folder');
    drop(); sweep(incoming); now.at = layOut(incoming, said.names, bytes); now.commit = /^[0-9a-f]{40,64}$/.test(said.commit.id) ? said.commit.id : undefined; now.left = said.left.map(({ name, why }) => ({ name: tidy(String(name)).slice(0, 200), why }));
    await writeRow(db(), { part: said.folder }, row.address!);
    looked = { id: now.commit ?? '', at: String(said.commit.at) };
    return { ...row, part: said.folder };
  }
  let looked: Found['commit'] | undefined;

  // ---- Looking at it whole ----

  const faultsOf = (at: string, problems: Problem[]): Fault[] => problems.slice(0, 100).map(p => ({ file: tidy(inSite(at, p.file)), ...(p.line ? { line: p.line } : {}), ...(p.column ? { column: p.column } : {}), ...(p.source ? { source: tidy(p.source).slice(0, 300) } : {}), says: tidy(p.says.replaceAll(`${at}/`, '')).slice(0, 400), fix: tidy(p.fix.replaceAll(`${at}/`, '')).slice(0, 400) }));
  async function examine(row: Row, who: Who): Promise<void> {
    now.found = now.faults = now.left = now.version = now.of = now.commit = undefined; looked = undefined;
    if (row.way === 'git' && !row.branches) { await readBranches(row); row = await readRow(db()); }
    if (row.way === 'git' && !row.branch) { if (row.branches!.length > 1) return; await writeRow(db(), { branch: row.branches![0]! }); row = await readRow(db()); }
    const of = row.way === 'git' ? await take(row) : row, at = row.way === 'git' ? now.at : row.folder ? join(here.projects, row.folder) : undefined;
    if (!of || !at) return;
    now.busy = 'checking'; now.at = at; now.version = madeFor(at); now.of = chosen(of);
    const told = await inside({ do: 'look', at, source: { row: of, commit: now.commit ?? null }, ...(who === 'terminal' ? {} : { by: who.actor }) }, row);
    if ('faults' in told) now.faults = faultsOf(at, told.faults); else if ('seen' in told && told.seen) now.found = shownAs(at, told.seen);
  }
  /** Reads the files, or brings them in, in a program that can end without this one. What it stopped at is said as people know the place. */
  async function inside(what: Pick<Work, 'do' | 'at' | 'mark' | 'by' | 'source'>, row: Row) {
    const { told, log, stores } = await apart({ ...what, builds: here.builds, database: here.database, site: !!await siteHere(db()) }, what.do === 'look' ? stop.signal : undefined);
    // It can have ended after the site was stored. The database knows, and only if it can’t be asked nobody can tell.
    if (what.do === 'bring-in' && stores !== undefined && (!told || 'unsure' in told) && await wasStored(here.database, stores).catch(() => no(others.unsure))) return { done: true as const };
    if (what.do === 'bring-in' && told && 'unsure' in told && stores === undefined) return no(others.unsure);
    if (log || told && 'unsure' in told) throw Object.assign(new Error('apart'), { code: log ?? 'unsure' });
    if (!told) return no(others.heavy);
    return 'stop' in told ? no(others.broken(tidy(told.stop.replaceAll(`${what.at}/`, '').replaceAll(what.at, row.way === 'git' ? 'the site' : seenBy(row.folder ?? ''))))) : told;
  }
  const shownAs = (at: string, { worth, mark, ...seen }: Seen): Found => ({ ...seen, mark: markFor(now.plain = mark, now.of!, now.commit), name: tidy(seen.name), pages: seen.pages.map(tidy), ...(looked ? { commit: looked } : {}), left: now.left ?? [], worth: faultsOf(at, worth), ...(now.version ? { version: now.version } : {}) });
  async function bringIn(row: Row, mark: string, who: Who): Promise<void> {
    const { found, at, of } = now; if (!found || !at || found.mark !== mark || of !== chosen(row) || !existsSync(join(at, 'wiblet.json'))) { if (mine(at) && !existsSync(join(at, 'wiblet.json'))) now = {}; /* `sweep` took it, so what was found is of no use. */ return no(others.changed); }
    if (!mark) return; // Nothing is new.
    now.busy = 'bringing-in'; const told = await inside({ do: 'bring-in', at, mark: now.plain!, source: { row, commit: now.commit ?? null }, ...(who === 'terminal' ? {} : { by: who.actor }) }, row);
    if ('faults' in told) { now.faults = faultsOf(at, told.faults); now.found = undefined; return; }
    if ('changed' in told) { if (told.seen) now.found = shownAs(at, told.seen); return no(others.changed); }
    // It is in, and where it is from with it. Nothing after this may say otherwise.
    try { drop(); } catch { /* `sweep` takes it later. */ } now = {};
  }

  // ---- What can be asked ----

  /** The same key once more takes the place of the one that is here, as after its secret was lost. */
  const adding = async (name: unknown, got: { said: KeySaid; close(): void }, made: boolean, server: string, who: Who): Promise<string> => {
    got.close(); if ('problem' in got.said) return no(keyTrouble(got.said.problem));
    const k = got.said as Kept;
    await db().query('INSERT INTO installation.git_keys (id, name, server, public, fingerprint, sealed, made, added_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [k.id, String(name).trim(), server, k.public, k.fingerprint, k.sealed, made, who === 'terminal' ? TERMINAL : who.actor]);
    for (const old of (await readKeys(db())).filter(o => o.server === server && o.fingerprint === k.fingerprint && o.id !== k.id)) { await db().query('UPDATE installation.origin SET key = $1 WHERE key = $2', [k.id, old.id]); await db().query(`UPDATE installation.origin SET before = jsonb_set(before, '{key}', to_jsonb($1::text)) WHERE before->>'key' = $2`, [k.id, old.id]); await forget(old.id); }
    return k.id;
  };
  /** The secret first: without it what is left opens nothing. */
  const forget = async (id: string) => { (await ask('keys', { what: 'forget', id })).close(); await db().query('DELETE FROM installation.git_keys WHERE id = $1', [id]); };
  /** A new folder in `projects/`, and its name. */
  async function making(name: unknown): Promise<string> {
    if (!isName(name)) return no(others.name);
    now.busy = 'making'; const { said, close } = await ask('make', { what: 'new', name: name.trim() }); close();
    if ('problem' in said) return no(said.problem === 'taken' ? others.taken(said.folder ?? '', OURS.has(said.folder ?? '')) : said.problem === 'name' ? others.name : said.problem === 'cannot-write' ? others.shut : said.problem === 'busy' ? BUSY : others.unmade);
    return 'folder' in said && isFolder(said.folder) && !said.folder.includes('/') ? said.folder : no(others.shut);
  }
  /** Of these a session alone isn’t enough. */
  const SURE = new Set<Ask['do']>(['connect', 'trust', 'make-key', 'add-key', 'bring-in']);
  async function act(what: Ask, who: Who): Promise<void> {
    const row = await readRow(db()), site = await siteHere(db()), server = row.address && serverOf(row.address);
    /** With a site here, only where newer versions come from can change. */
    const first = () => { if (site) no(others.closed); };
    /** What was pressed was meant for the repository on that screen, and no other. */
    const same = (address: string): Address => row.address && address === shown(row.address) ? row.address : no(others.another);
    /** Before there is a site a key counts as chosen at once, so that the step can say what is wrong with it. Then it takes the place of one that works only when it has opened the repository. */
    const using = async (key: string, at: Address, tries = true): Promise<void> => {
      if (!site && !await writeRow(db(), { key }, at)) return no(others.another);
      if (tries) await readBranches({ ...row, key }); if (tries && site && !await writeRow(db(), { key }, at)) no(others.another);
    };
    switch (what.do) {
      // With a site here it takes back another source that was named and that nothing came in from.
      case 'back': if (!row.before) first(); drop(); now = {}; await writeRow(db(), row.before ? { ...NOTHING, ...row.before } : { way: null }); return;
      case 'example': case 'folder': {
        first(); const folder = what.do === 'example' ? EXAMPLE : what.folder;
        if (what.do === 'folder' && !projects().some(p => p.folder === folder)) no(others.gone);
        await writeRow(db(), { ...NOTHING, address: row.address, key: row.key, way: what.do, folder }); return examine(await readRow(db()), who);
      }
      case 'new': { first(); const folder = await making(what.name); if (await siteHere(db())) return no(others.late(seenBy(folder)));
        drop(); now = { busy: 'making' }; await writeRow(db(), { ...NOTHING, address: row.address, key: row.key, way: 'new', folder }); return; }
      case 'connect': {
        const at = readAddress(String(what.address).slice(0, 600)); if (typeof at === 'string') return no(addressTrouble(at));
        // A key is for the repository that someone chose it for. Another one is never shown it by itself.
        const again = !!row.address && urlOf(at) === urlOf(row.address) && serverOf(at) === server; drop(); now = { busy: 'reading' };
        const next: Row = { ...NOTHING, way: 'git', address: at, ...(again ? { key: row.key, branch: row.branch, part: row.part } : {}), commit: site ? row.commit : null, before: null };
        const { before, ...was } = row; if (site && (before || !again && row.way)) next.before = before ?? was;
        await writeRow(db(), next);
        // A site that is here goes on with what it had, but for a repository that only needs a yes or a key.
        try { return await readBranches(next); } catch (error) { if (site && !again && error instanceof No && !['unknown-server', 'needs-key'].includes(error.trouble.code)) {
          // What it had may have come in meanwhile, in another window. Then the row says so by now.
          const b = (await readRow(db())).before; await writeRow(db(), b && place({ ...b, before: null }) === place(row) ? { ...row, commit: b.commit, before: null } : row, at);
        } throw error; }
      }
      case 'trust': {
        const seen = now.prints?.server === server ? now.prints.shown : undefined; if (!row.address || !server || keysOf(server) || what.server !== server) return no(others.gone);
        // One that shows something else than before isn’t trusted by saying yes again. Someone has to forget it first.
        if ((await readServers(db())).some(s => s.server === server)) return no(others.agreed(server));
        // Someone compared some of them, or all. Only those count from then on.
        const right = seen?.filter(s => what.fingerprints?.includes(s.sha256)) ?? []; if (!right.length || right.length !== what.fingerprints.length) return no(others.prints);
        await db().query('INSERT INTO installation.git_servers (server, prints, agreed_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [server, JSON.stringify(right), who === 'terminal' ? TERMINAL : who.actor]);
        return readBranches(row);
      }
      case 'forget':
        await db().query('DELETE FROM installation.git_servers WHERE server = $1', [what.server]);
        // In the first launch someone does this to go on, so it is asked again at once.
        return !site && row.way === 'git' && row.address?.ssh && server === what.server ? readBranches(row) : undefined;
      case 'make-key': case 'add-key': {
        const at = same(what.address); if (!at.ssh || !server) return no(others.gone); if (!isName(what.name)) return no(others.name);
        const got = what.do === 'make-key' ? await ask('keys', { what: 'make', for: whose(server) }) : await ask('keys', { what: 'add', for: whose(server) }, [Buffer.from(String(what.key).slice(0, 100_000)), Buffer.from(String(what.passphrase ?? ''))]);
        if (what.do === 'add-key' && !what.passphrase && 'problem' in got.said && got.said.problem === 'bad-passphrase') { got.close(); return no(others.passphrase); }
        const key = await adding(what.name, got, what.do === 'make-key', server, who);
        // One that was made here can’t open anything before its public half is there.
        if (what.do === 'add-key') return using(key, at);
        await using(key, at, false); return no(fetchTrouble('locked', { of: server, ssh: true, keyed: false }));
      }
      case 'use-key': {
        const at = same(what.address), k = (await readKeys(db())).find(x => x.id === what.id); if (!k || !at.ssh || k.server !== server) return no(others.gone);
        return using(k.id, at);
      }
      case 'remove-key': {
        const k: KeyRow | undefined = (await readKeys(db())).find(x => x.id === what.id); if (!k) return no(others.gone);
        if (site && (row.key === k.id && row.way === 'git' || row.before?.key === k.id)) return no(others.used);
        await forget(k.id); if (row.key === k.id) await writeRow(db(), { key: null }); return;
      }
      case 'fetch': {
        if (row.way !== 'git' || !isBranch(what.branch) || what.folder !== undefined && !isFolder(what.folder)) return no(others.gone);
        const { before, ...was } = row, other = !!row.branch && (what.branch !== row.branch || (what.folder ?? null) !== row.part);
        await writeRow(db(), { branch: what.branch, part: what.folder ?? null, folders: what.folder === undefined ? null : row.folders, ...(site && !before && other ? { before: was } : {}) }, same(what.address)); return examine(await readRow(db()), who);
      }
      case 'look': return examine(row, who);
      case 'bring-in': return bringIn(row, String(what.mark), who);
      default: return;
    }
  }

  return {
    /** The whole of it, for an owner. Null for anyone else. */
    async read(who: Who): Promise<State | null> {
      if (who !== 'terminal' && !await isOwner(db(), who.actor)) return null;
      return state();
    },
    /** Does it, and says how things stand then. After `patience` it says so while it is still at work. */
    async ask(what: Ask, who: Who, patience = 1500): Promise<State | null> {
      if (who !== 'terminal' && !await isOwner(db(), who.actor)) return null;
      if (SURE.has(what.do) && who !== 'terminal' && !who.sure) return { ...await state(), trouble: ASK_PASSWORD };
      if (working && what.do !== 'back') return { ...await state(), trouble: BUSY };
      // Going back ends what is under way, but not a site that is being stored.
      if (working) { if (now.busy === 'bringing-in' || now.busy === 'making') return { ...await state(), trouble: BUSY }; stop.abort(); await working; }
      stop = new AbortController(); const mine = ++turn; now.trouble = undefined;
      const work = act(what, who).catch(async error => {
        if (stop.signal.aborted) return;
        if (!(error instanceof No)) console.error(`Bringing in a site stopped: ${String((error as { code?: string }).code ?? (error as Error).name).slice(0, 40)}`);
        now.trouble = error instanceof No ? error.trouble : others.broken('Something in Wiblet stopped. Nothing was brought in. Try again.');
        now.about = await readRow(db()).then(asked, () => undefined);
      }).finally(() => { if (mine === turn) { now.busy = undefined; working = undefined; } });
      working = work; now.busy ??= undefined;
      let timer: NodeJS.Timeout | undefined; await Promise.race([work, new Promise<void>(ok => { timer = setTimeout(ok, patience === Infinity ? 2 ** 31 - 1 : patience); })]); clearTimeout(timer);
      if (who !== 'terminal' && !await isOwner(db(), who.actor)) return null; // Someone may have taken that away meanwhile.
      return state();
    },
    /** For the terminal: a folder for a site of its own, also where a site is already. Nothing here comes in from it by itself. */
    async folder(name: string): Promise<{ path: string } | { trouble: Trouble }> { try { return { path: seenBy(await making(name)) }; } catch (error) { if (error instanceof No) return { trouble: error.trouble }; throw error; } finally { now.busy = undefined; } },
    /** For what asks as long as it lives. */
    async end(): Promise<void> { stop.abort(); await working; drop(); await pool?.end(); pool = undefined; },
  };
}
export type Origins = ReturnType<typeof origins>;
