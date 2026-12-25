import { existsSync, lstatSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { adminPool, type DatabaseSettings } from '../database.ts';
import { readAddress, serverOf, shown, urlOf, type Address } from '../git/address.ts';
import { isBranch, isFolder, KIND_NAMES, type Fetched, type Question } from '../git/fetch.ts';
import type { For, Kept, KeySaid } from '../git/keys.ts';
import type { MakeSaid } from '../git/make.ts';
import { deployKeysAt, hostOf, keysOf, overSsh, type Shown } from '../git/servers.ts';
import { askProgram, NobodyThere, type Program } from '../git/wire.ts';
import { importSite, NotAsShown } from '../import.ts';
import { isName, Stop } from '../installation.ts';
import { Broken, publicPages, sound, worthALook, type Problem } from '../project.ts';
import { planned, updateSite } from '../update.ts';
import { madeFor } from '../version.ts';
import { inSite, layOut, sweep } from './incoming.ts';
import { claimedBy, isOwner, NOTHING, readKeys, readRow, readServers, siteHere, writeRow, type KeyRow, type Row } from './records.ts';
import type { Ask, Fault, Found, Repository, State, Trouble, Way } from './state.ts';
import { addressTrouble, ASK_PASSWORD, BUSY, fetchTrouble, keyTrouble, others } from './words.ts';

// Where an installation’s site comes from: choosing it, reading it, looking at it whole, and bringing it in. The screens and the commands both ask here, and what
// they share is in the database. It has the database’s administrator login, which the server that answers requests hasn’t, so it asks who is an owner itself.

export interface Here {
  installation: string; database: DatabaseSettings;
  /** Private files, the site’s compiled designs, the projects folder as this program sees it, and as a person does. */
  dir: string; builds: string; projects: string; place?: string | undefined;
  /** For Node: where the secrets of keys are. In Docker each program has its own places. */
  env?: { [name: string]: string };
  /** How a person starts `make` by hand where Wiblet can’t write. */
  makeBy?: ((name: string) => string) | undefined;
}
/** Someone signed in, or whoever typed a command. */
export type Who = { actor: string; /** They gave their password lately. */ sure: boolean } | 'terminal';
export const EXAMPLE = 'gallery';
/** What came with Wiblet to look at. Not a site of theirs. */
const OURS = new Set([EXAMPLE, 'quarry-steps']);
class No extends Error { trouble: Trouble; constructor(trouble: Trouble) { super(trouble.says); this.trouble = trouble; } }
const no = (trouble: Trouble): never => { throw new No(trouble); };

/** What only this program knows: what is under way, what was found last, and what went wrong. All of it can be had again. */
interface Now { busy?: NonNullable<State['busy']> | undefined; trouble?: Trouble | undefined; prints?: Shown[] | undefined; found?: Found | undefined; faults?: Fault[] | undefined; left?: Found['left'] | undefined; version?: string | undefined; at?: string | undefined; commit?: string | undefined }

export function origins(here: Here) {
  let pool: Pool | undefined, now: Now = {}, turn = 0, stop = new AbortController(), working: Promise<void> | undefined, can: boolean | undefined;
  const db = () => pool ??= adminPool(here.database), incoming = join(here.dir, 'incoming'); sweep(incoming);
  const drop = () => { if (now.at?.startsWith(incoming)) rmSync(now.at, { recursive: true, force: true }); };

  const ask = async <T>(program: Program, said: unknown, bytes: Buffer[] = [], more: { seconds?: number; most?: number } = {}): Promise<{ said: T; bytes: Buffer[]; close(): void }> => {
    let line; try { line = await askProgram(program, said, bytes, { ...more, env: here.env ?? {}, signal: stop.signal }); } catch (error) { if (error instanceof NobodyThere) return no(others.absent(program)); throw error; }
    if (!line.answer) { line.close(); return no(others.absent(program)); }
    return { said: line.answer.said as T, bytes: line.answer.bytes, close: line.close };
  };
  const whose = (server: string): For => ({ installation: here.installation, server });
  /** Asked again until it can: with Docker it may start a moment later. */
  const makes = async () => can ||= await ask<MakeSaid>('make', { what: 'can' }).then(a => { a.close(); return 'can' in a.said && a.said.can; }, () => false);

  /** Sites in the projects folder. A link there leads elsewhere, so it isn’t one. */
  const projects = (): { folder: string; name: string }[] => {
    let names: string[]; try { names = readdirSync(here.projects); } catch { return []; }
    return names.filter(n => !OURS.has(n) && isFolder(n) && !n.includes('/')).sort().flatMap(folder => { const at = join(here.projects, folder), file = join(at, 'wiblet.json');
      try { if (!lstatSync(at).isDirectory() || !lstatSync(file).isFile() || lstatSync(file).size > 1_000_000) return []; const { name } = JSON.parse(readFileSync(file, 'utf8')) as { name?: unknown }; return [{ folder, name: isName(name) ? name : folder }]; } catch { return existsSync(file) ? [{ folder, name: folder }] : []; } });
  };
  const seenBy = (folder: string) => `${here.place ? `${here.place.replace(/[\\/]+$/, '')}/` : ''}projects/${folder}`;

  const state = async (): Promise<State> => {
    const [row, keys, servers, site] = await Promise.all([readRow(db()), readKeys(db()), readServers(db()), siteHere(db())]);
    const ways: Way[] = [...await makes() ? ['new' as const] : [], 'git', 'folder', ...existsSync(join(here.projects, EXAMPLE, 'wiblet.json')) ? ['example' as const] : []];
    const { address: a } = row, named = (await db().query('SELECT id, name FROM identity."user"')).rows as { id: string; name: string }[], by = (id: string) => named.find(p => p.id === id)?.name ?? 'someone';
    const repository: Repository | undefined = a ? { address: shown(a), host: hostOf(a.host), server: serverOf(a), ssh: a.ssh, ...(a.ssh && deployKeysAt(a) ? { keysAt: deployKeysAt(a)! } : {}), ...(row.key ? { key: row.key } : {}), ...(row.branches ? { branches: row.branches } : {}), ...(row.branch ? { branch: row.branch } : {}),
      ...(row.folders ? { folders: row.folders } : {}), ...(row.part !== null ? { folder: row.part } : {}), ...(now.prints ? { fingerprints: now.prints.map(({ kind, sha256 }) => ({ kind, sha256 })) } : {}) } : undefined;
    return { site: site ? { name: site.name } : null, ways, projects: projects(), ...(row.way ? { way: row.way } : {}),
      ...(row.way === 'new' && row.folder ? { folder: { path: seenBy(row.folder), made: existsSync(join(here.projects, row.folder, 'wiblet.json')) } } : {}), ...(repository && (row.way === 'git' || site) ? { repository } : {}),
      ...(now.found ? { found: now.found } : {}), ...(now.faults ? { faults: now.faults } : {}), ...(now.left ? { left: now.left } : {}), ...(now.faults && now.version ? { version: now.version } : {}), ...(now.trouble ? { trouble: now.trouble } : {}), ...(now.busy || working ? { busy: now.busy ?? 'reading' } : {}),
      keys: keys.map(k => ({ id: k.id, name: k.name, server: k.server, public: `${k.public} wiblet`, fingerprint: k.fingerprint, made: k.made, added: k.added_at.toISOString(), ...(k.used_at ? { lastUsed: k.used_at.toISOString() } : {}), used: row.key === k.id, ...(k.lost ? { lost: true as const } : {}) })),
      servers: servers.map(s => ({ server: s.server, fingerprints: s.prints, since: s.agreed_at.toISOString(), by: by(s.agreed_by) })) };
  };

  // ---- Reading a repository ----

  /** Asks `fetch`, with the key lent for as long as that takes. */
  async function fetching<T extends Fetched>(at: Address, key: string | null, more: Pick<Question, 'what' | 'branch' | 'folder'>): Promise<{ said: Exclude<T, { problem: unknown }>; bytes: Buffer[] }> {
    const server = serverOf(at), agreed = keysOf(server) ? undefined : (await readServers(db())).find(s => s.server === server)?.prints.map(p => p.sha256), k = at.ssh && key ? (await readKeys(db())).find(x => x.id === key) : undefined;
    let lent: { close(): void } | undefined, agent: string | undefined;
    if (k) {
      if (k.server !== server) no(fetchTrouble('locked', { of: server, ssh: true, keyed: false })); // A key is for one server.
      const got = await ask<KeySaid>('keys', { what: 'lend', for: whose(server), id: k.id, fingerprint: k.fingerprint, sealed: k.sealed }); lent = got;
      if ('problem' in got.said) { got.close(); if (got.said.problem === 'lost-key') await db().query('UPDATE installation.git_keys SET lost = true WHERE id = $1', [k.id]); no(keyTrouble(got.said.problem)); }
      agent = (got.said as { agent: string }).agent;
    }
    try {
      const { said, bytes, close } = await ask<Fetched>('fetch', { at, agreed, ...more, ...(k ? { key: { public: k.public, agent } } : {}) }, [], { seconds: 150, most: 50_000_000 }); close();
      if ('problem' in said) { if (said.problem === 'unknown-server' || said.problem === 'other-server') now.prints = said.shown; no(fetchTrouble(said.problem, { of: server, ssh: at.ssh, keyed: !!k, ...(more.folder ? { folder: more.folder } : {}), which: KIND_NAMES.find(k => k === said.which) })); }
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
    catch (error) { const ssh = error instanceof No && error.trouble.code === 'no-access' ? overSsh(at) : undefined; if (!ssh) throw error; await writeRow(db(), { address: ssh }); return no(fetchTrouble('locked', { of: serverOf(ssh), ssh: true, keyed: false })); }
    if (!Array.isArray(branches) || !branches.length || !branches.every(isBranch)) no(fetchTrouble('no-branch', { of: serverOf(at), ssh: at.ssh, keyed: !!row.key }));
    await writeRow(db(), { branches, ...(row.branch && branches.includes(row.branch) ? {} : { branch: null }) });
  }
  async function take(row: Row): Promise<string | undefined> {
    now.busy = 'fetching';
    const { said, bytes } = await fetching<Extract<Fetched, { names: string[] } | { folders: string[] }>>(row.address!, row.key, { what: 'take', branch: row.branch!, ...(row.part !== null ? { folder: row.part } : {}) });
    if ('folders' in said) { await writeRow(db(), { folders: said.folders.filter(isFolder) }); return undefined; }
    if (!isFolder(said.folder)) throw new Error('a folder');
    drop(); sweep(incoming); now.at = layOut(incoming, said.names, bytes); now.commit = /^[0-9a-f]{40,64}$/.test(said.commit.id) ? said.commit.id : undefined; now.left = said.left.map(({ name, why }) => ({ name: String(name).slice(0, 200), why }));
    await writeRow(db(), { part: said.folder });
    looked = { id: now.commit ?? '', at: String(said.commit.at) };
    return now.at;
  }
  let looked: Found['commit'] | undefined;

  // ---- Looking at it whole ----

  const faultsOf = (at: string, problems: Problem[]): Fault[] => problems.slice(0, 100).map(p => ({ file: inSite(at, p.file), ...(p.line ? { line: p.line } : {}), ...(p.column ? { column: p.column } : {}), ...(p.source ? { source: p.source.replace(/\p{C}+/gu, ' ').slice(0, 300) } : {}), says: p.says.replaceAll(`${at}/`, ''), fix: p.fix.replaceAll(`${at}/`, '') }));
  async function examine(row: Row): Promise<void> {
    now.found = now.faults = now.left = now.version = undefined; looked = undefined;
    if (row.way === 'git' && !row.branches) { await readBranches(row); row = await readRow(db()); }
    if (row.way === 'git' && !row.branch) { if (row.branches!.length > 1) return; await writeRow(db(), { branch: row.branches![0]! }); row = await readRow(db()); }
    const at = row.way === 'git' ? await take(row) : row.folder ? join(here.projects, row.folder) : undefined;
    if (!at) return;
    now.busy = 'checking'; now.at = at; now.version = madeFor(at);
    try {
      const has = await siteHere(db());
      if (has) {
        const said = await updateSite(here.database, at, { builds: here.builds });
        now.found = await foundIn(at, said.project, 'plan' in said ? { mark: said.mark, plan: planned(said.plan) } : { mark: '', plan: '' });
      } else { const p = await sound(at); now.found = await foundIn(at, p, { mark: p.digest }); }
    } catch (error) { if (!(error instanceof Broken)) throw error instanceof Stop ? new No(others.broken(error.message.replaceAll(`${at}/`, '').replaceAll(at, row.way === 'git' ? 'the site' : seenBy(row.folder ?? '')))) : error; now.faults = faultsOf(at, error.problems); }
  }
  async function foundIn(at: string, p: Awaited<ReturnType<typeof sound>> | Awaited<ReturnType<typeof updateSite>>['project'], more: { mark: string; plan?: string }): Promise<Found> {
    const pages = await publicPages(p), first = pages.find(x => x.path === '/') ?? pages[0];
    return { ...more, name: p.name, ...(looked ? { commit: looked } : {}), pages: pages.map(x => x.path).slice(0, 500), first: first && first.html.length < 8_000_000 ? first.html : '', left: now.left ?? [], worth: faultsOf(at, await worthALook(p)), ...(now.version ? { version: now.version } : {}) };
  }
  async function bringIn(row: Row, mark: string, who: Who): Promise<void> {
    const { found, at } = now; if (!found || !at || found.mark !== mark) return no(others.changed);
    now.busy = 'bringing-in'; const has = await siteHere(db());
    try {
      if (has) {
        if (!mark) return;
        const said = await updateSite(here.database, at, { agreed: mark, builds: here.builds });
        if ('plan' in said) { now.found = { ...found, mark: said.mark, plan: planned(said.plan) }; no(others.changed); }
      } else await importSite(here.database, at, { shown: mark, ...(who === 'terminal' ? {} : { by: who.actor }) });
    } catch (error) { if (error instanceof NotAsShown) return no(others.changed); if (error instanceof Broken) { now.faults = faultsOf(at, error.problems); now.found = undefined; return; } if (error instanceof Stop) return no(others.broken(error.message)); throw error; }
    await writeRow(db(), { commit: now.commit ?? null }); drop(); now = {};
    void row;
  }

  // ---- What can be asked ----

  const adding = async (name: unknown, got: { said: KeySaid; close(): void }, made: boolean, server: string, who: Who): Promise<string> => {
    got.close(); if ('problem' in got.said) return no(keyTrouble(got.said.problem));
    const k = got.said as Kept, by = who === 'terminal' ? await claimedBy(db()) : who.actor;
    await db().query('INSERT INTO installation.git_keys (id, name, server, public, fingerprint, sealed, made, added_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [k.id, String(name).trim(), server, k.public, k.fingerprint, k.sealed, made, by ?? 'terminal']);
    return k.id;
  };
  /** A new folder in `projects/`, and its name. */
  async function making(name: unknown): Promise<string> {
    if (!isName(name)) return no(others.name);
    now.busy = 'making'; const { said, close } = await ask<MakeSaid>('make', { what: 'new', name: name.trim() }); close();
    if ('problem' in said) return no(said.problem === 'taken' ? others.taken(said.folder ?? '') : said.problem === 'name' ? others.name : others.shut);
    return 'folder' in said && isFolder(said.folder) && !said.folder.includes('/') ? said.folder : no(others.shut);
  }
  /** Of these a session alone isn’t enough. */
  const SURE = new Set<Ask['do']>(['connect', 'trust', 'make-key', 'add-key', 'bring-in']);
  async function act(what: Ask, who: Who): Promise<void> {
    const row = await readRow(db()), site = await siteHere(db()), server = row.address && serverOf(row.address);
    /** With a site here, only where newer versions come from can change. */
    const first = () => { if (site) no(others.closed); };
    switch (what.do) {
      case 'back': first(); drop(); now = {}; return writeRow(db(), { way: null });
      case 'example': case 'folder': {
        first(); const folder = what.do === 'example' ? EXAMPLE : what.folder;
        if (what.do === 'folder' && !projects().some(p => p.folder === folder)) no(others.gone);
        await writeRow(db(), { ...NOTHING, address: row.address, key: row.key, way: what.do, folder }); return examine(await readRow(db()));
      }
      case 'new': { first(); const folder = await making(what.name); return writeRow(db(), { ...NOTHING, address: row.address, key: row.key, way: 'new', folder }); }
      case 'connect': {
        const at = readAddress(String(what.address).slice(0, 600)); if (typeof at === 'string') return no(addressTrouble(at));
        // A key is for the repository that someone chose it for. Another one is never shown it by itself.
        const same = !!row.address && urlOf(at) === urlOf(row.address) && serverOf(at) === server; drop(); now = { busy: 'reading' };
        const next: Row = { ...NOTHING, way: 'git', address: at, key: same ? row.key : null, commit: site ? row.commit : null }; await writeRow(db(), next); return readBranches(next);
      }
      case 'trust': {
        const seen = now.prints; if (!row.address || !server || keysOf(server) || what.server !== server) return no(others.gone);
        // Someone compared some of them, or all. Only those count from then on.
        const same = seen?.filter(s => what.fingerprints?.includes(s.sha256)) ?? []; if (!same.length || same.length !== what.fingerprints.length) return no(others.prints);
        await db().query('INSERT INTO installation.git_servers (server, prints, agreed_by) VALUES ($1, $2, $3) ON CONFLICT (server) DO UPDATE SET prints = excluded.prints, agreed_by = excluded.agreed_by, agreed_at = clock_timestamp()', [server, JSON.stringify(same.map(({ kind, sha256 }) => ({ kind, sha256 }))), (who === 'terminal' ? await claimedBy(db()) : who.actor) ?? 'terminal']);
        return readBranches(row);
      }
      case 'forget': await db().query('DELETE FROM installation.git_servers WHERE server = $1', [what.server]); return;
      case 'make-key': case 'add-key': {
        if (!row.address?.ssh || !server) return no(others.gone); if (!isName(what.name)) return no(others.name);
        const got = what.do === 'make-key' ? await ask<KeySaid>('keys', { what: 'make', for: whose(server) }) : await ask<KeySaid>('keys', { what: 'add', for: whose(server) }, [Buffer.from(String(what.key).slice(0, 100_000)), Buffer.from(String(what.passphrase ?? ''))], { seconds: 60 });
        const key = await adding(what.name, got, what.do === 'make-key', server, who); await writeRow(db(), { key });
        // One that was made here can’t open anything before its public half is there.
        return what.do === 'make-key' ? no(fetchTrouble('locked', { of: server, ssh: true, keyed: false })) : readBranches({ ...row, key });
      }
      case 'use-key': {
        const k = (await readKeys(db())).find(x => x.id === what.id); if (!k || !row.address?.ssh || k.server !== server) return no(others.gone);
        await writeRow(db(), { key: k.id }); return readBranches({ ...row, key: k.id });
      }
      case 'remove-key': {
        const k: KeyRow | undefined = (await readKeys(db())).find(x => x.id === what.id); if (!k) return no(others.gone);
        if (row.key === k.id && site && row.way === 'git') return no(others.used);
        // The secret first: without it what is left opens nothing.
        (await ask('keys', { what: 'forget', id: k.id })).close(); await db().query('DELETE FROM installation.git_keys WHERE id = $1', [k.id]); if (row.key === k.id) await writeRow(db(), { key: null }); return;
      }
      case 'fetch': {
        if (row.way !== 'git' || !isBranch(what.branch) || what.folder !== undefined && !isFolder(what.folder)) return no(others.gone);
        await writeRow(db(), { branch: what.branch, part: what.folder ?? null, folders: what.folder === undefined ? null : row.folders }); return examine(await readRow(db()));
      }
      case 'look': return examine(row);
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
      const work = act(what, who).catch(error => {
        if (stop.signal.aborted) return;
        if (!(error instanceof No)) console.error(`Bringing in a site stopped: ${String((error as { code?: string }).code ?? (error as Error).name).slice(0, 40)}`);
        now.trouble = error instanceof No ? error.trouble : others.broken('Something in Wiblet stopped. Nothing was brought in. Try again.');
      }).finally(() => { if (mine === turn) { now.busy = undefined; working = undefined; } });
      working = work; now.busy ??= undefined;
      let timer: NodeJS.Timeout | undefined; await Promise.race([work, new Promise<void>(ok => { timer = setTimeout(ok, patience === Infinity ? 2 ** 31 - 1 : patience); })]); clearTimeout(timer);
      return state();
    },
    /** For the terminal: a folder for a site of its own, also where a site is already. Nothing here comes in from it by itself. */
    async folder(name: string): Promise<{ path: string } | { trouble: Trouble }> { try { return { path: seenBy(await making(name)) }; } catch (error) { if (error instanceof No) return { trouble: error.trouble }; throw error; } finally { now.busy = undefined; } },
    /** For what asks as long as it lives. */
    async end(): Promise<void> { stop.abort(); await working; drop(); await pool?.end(); pool = undefined; },
  };
}
export type Origins = ReturnType<typeof origins>;
