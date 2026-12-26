import { spawn } from 'node:child_process';
import { writeSync } from 'node:fs';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type { DatabaseSettings } from '../database.ts';
import { importSite, NotAsShown } from '../import.ts';
import { Stop } from '../installation.ts';
import { Broken, publicPages, sound, worthALook, type Problem, type Project } from '../project.ts';
import { Unsure } from '../stored.ts';
import { planned, updateSite } from '../update.ts';
import type { Source } from './records.ts';
import type { Found } from './state.ts';

// Reads the files of a site that a stranger may have made, and brings them in. It is a program of its own, started for the one thing, because files can be made so that
// reading them takes very long or a lot of memory. Then this program ends, and the one that everybody is using goes on. The site’s own code runs in neither: ../room has it.

export interface Work { do: 'look' | 'bring-in'; at: string; builds: string; database: DatabaseSettings; /** There is a site here already. */ site: boolean; /** Where the files are from. It is stored with the site, or put right if the site is here already. */ source: Source; /** For `bring-in`: what was shown, and who asks. */ mark?: string; /** Who asks, if it isn’t a terminal. */ by?: string }
export type Seen = Omit<Found, 'commit' | 'left' | 'version' | 'worth'> & { worth: Problem[] };
export type Told = { seen: Seen } | { faults: Problem[] } | { stop: string } | { changed: true; seen?: Seen } | { done: true } | /** Nobody knows yet whether it was stored. */ { unsure: true };
export const LIMITS = { seconds: 180, memory: 320, answer: 60_000_000 };

/** What is shown is known by the whole of its files, and, where a site is here already, by what is here too. The second alone is short, so both are in it. */
const FILES = 40;
const markOf = (p: Project, plan?: string) => plan === undefined ? p.digest : `${p.digest.slice(0, FILES)}${plan}`;
async function seen(p: Project, more: { mark: string; plan?: string }, first: boolean): Promise<Seen> {
  const pages = await publicPages(p), top = pages.find(x => x.path === '/') ?? pages[0];
  return { ...more, name: p.name, pages: pages.map(x => x.path).slice(0, 500), first: top && top.html.length < 8_000_000 ? top.html : '', ...(first && !p.schema.none ? { examples: true as const } : {}), worth: (await worthALook(p)).slice(0, 100) };
}
/** Said before the last step, so that whoever asked can find out what became of it, even if this program ends there. It goes out on a pipe of its own, because warnings about the site’s files go to stderr. */
const storing = (number: string) => { writeSync(3, `${number}\n`); };
/** What was said on that line so far: the number, whole, or nothing at all. It is empty if something came that isn’t one. */
export function heard(line: Readable): () => string | undefined {
  let said = ''; line.on('data', (part: Buffer) => { if (said.length < 100) said += part.toString('latin1'); }).on('error', () => {});
  return () => said ? /^(\d{1,20})\n$/.exec(said)?.[1] ?? '' : undefined;
}
async function did({ do: does, at, builds, database, site, source, mark, by }: Work): Promise<Told> {
  try {
    if (does === 'look') {
      if (!site) { const p = await sound(at); return { seen: await seen(p, { mark: markOf(p) }, true) }; }
      const said = await updateSite(database, at, { builds, source, storing, ...(by === undefined ? {} : { by }) }); return { seen: await seen(said.project, 'plan' in said ? { mark: markOf(said.project, said.mark), plan: planned(said.plan) } : { mark: '', plan: '' }, false) };
    }
    if (!site) { await importSite(database, at, { source, storing, shown: mark!, ...(by === undefined ? {} : { by }) }); return { done: true }; }
    const said = await updateSite(database, at, { builds, source, storing, agreed: mark!.slice(FILES), shown: mark!.slice(0, FILES), ...(by === undefined ? {} : { by }) });
    return 'plan' in said ? { changed: true, seen: await seen(said.project, { mark: markOf(said.project, said.mark), plan: planned(said.plan) }, false) } : { done: true };
  } catch (error) {
    // Someone wrote in the folder while they looked at it.
    if (error instanceof NotAsShown) { const now = await did({ do: 'look', at, builds, database, site, source, ...(by === undefined ? {} : { by }) }); return 'seen' in now ? { changed: true, seen: now.seen! } : now; }
    if (error instanceof Unsure) return { unsure: true };
    if (error instanceof Broken) return { faults: error.problems.slice(0, 100) }; if (error instanceof Stop) return { stop: error.message }; throw error; }
}

/** Null if it took too long or too much, or was called off. `log` is the kind of error, for whoever looks after Wiblet. */
export async function apart(work: Work, signal?: AbortSignal, { seconds, memory, answer } = LIMITS): Promise<{ told: Told | null; log?: string; /** The number of the transaction that it was about to end, or empty if that can’t be read. */ stores?: string }> {
  const child = spawn(process.execPath, [`--max-old-space-size=${memory}`, '--disable-warning=ExperimentalWarning', fileURLToPath(import.meta.url)], { stdio: ['pipe', 'pipe', 'pipe', 'pipe'], cwd: '/' });
  const end = () => child.kill('SIGKILL'), timer = setTimeout(end, seconds * 1000), out: Buffer[] = []; let size = 0, log = '';
  signal?.addEventListener('abort', end, { once: true }); if (signal?.aborted) end();
  child.stdout.on('data', (part: Buffer) => { if ((size += part.length) > answer) end(); else out.push(part); }); child.stderr.on('data', (part: Buffer) => { log = (log + part.toString('latin1')).slice(-200); });
  const number = heard(child.stdio[3] as Readable);
  child.stdin.on('error', () => {}); child.stdin.end(JSON.stringify(work)); // Never on the command line: the database’s password is in it.
  const code = await new Promise<number | null>(ok => { child.once('error', () => ok(null)).once('close', ok); });
  clearTimeout(timer); signal?.removeEventListener('abort', end);
  const is = number(), stores = is === undefined ? {} : { stores: is };
  if (code === 0) try { return { told: JSON.parse(Buffer.concat(out).toString('utf8')) as Told, ...stores }; } catch { /* Nothing sensible. */ }
  const kind = /^wiblet:(\w{1,40})$/m.exec(log)?.[1]; return { told: null, ...(kind ? { log: kind } : {}), ...stores };
}

if (import.meta.main) {
  const parts: Buffer[] = []; for await (const part of process.stdin) parts.push(part as Buffer);
  try { process.stdout.write(JSON.stringify(await did(JSON.parse(Buffer.concat(parts).toString('utf8')) as Work)), () => process.exit(0)); }
  // What it says can quote what someone wrote. Its kind can’t.
  catch (error) { process.stderr.write(`wiblet:${String((error as { code?: string }).code ?? (error as Error).name).replace(/\W/g, '')}\n`, () => process.exit(1)); }
}
