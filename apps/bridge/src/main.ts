import { lstatSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { keepPrivate, Stop } from '../../../internal/bridge/private.ts';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { STAGES, type Stage } from './folder.ts';
import { runLive, Taken } from './live.ts';

/**
 * Where the admin and a stage’s Live meet on this computer. Short, because the whole path to a socket may have only 103 letters on a Mac. It is written
 * down in the installation once, because two terminals can have different folders for such things.
 */
export function meetingPlace(installation: string): string {
  const { uid } = userInfo(), note = join(installation, 'bridge', 'meet'), noted = () => { try { return readFileSync(note, 'utf8').trim(); } catch { return ''; } };
  if (!noted()) {
    const name = `wiblet-${uid < 0 ? 'here' : uid}-${sha256(installation).slice(0, 10)}`, usual = join(tmpdir(), name);
    mkdirSync(join(installation, 'bridge'), { recursive: true, mode: 0o700 });
    try { keepPrivate(note, `${usual.length <= 81 ? usual : join('/tmp', name)}\n`); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
  const at = noted();
  mkdirSync(at, { recursive: true, mode: 0o700 });
  // Anyone may make a folder there, and could have made this one first.
  const found = lstatSync(at);
  if (uid >= 0 && (!found.isDirectory() || found.uid !== uid || (found.mode & 0o077))) throw new Stop(`${at} belongs to someone else on this computer, or others can open it. Remove it, then start again.`);
  return at;
}
export const socketOf = (place: string, stage: string) => join(place, `${stage}.sock`);
/** Where that stage’s pages hand over what visitors send. */
export const frontOf = (place: string, stage: string) => join(place, `${stage}-front.sock`);

/** How it ends when another one runs for the same stage. */
export const ELSEWHERE = 3;

if (import.meta.main) {
  const { positionals: [stage = '', folder = '', link = '', visitors = ''] } = parseArgs({ allowPositionals: true });
  if (!STAGES.includes(stage as Stage) || !folder || !link || !visitors) { console.error('Say a stage, its private folder, the socket for the admin and the one for its pages.'); process.exit(1); }
  const running = await runLive(stage as Stage, folder, link, { visitors, files: process.env.WIBLET_SECRETS || undefined }).catch(error => { if (error instanceof Taken) process.exit(ELSEWHERE); console.error(error instanceof Stop ? error.message : String(error.code ?? error.message)); process.exit(1); });
  console.log(`${stage}: its live side runs. Forms are open only while Wiblet runs and says so.`);
  let stopping = false;
  const stop = () => { if (stopping) return; stopping = true; void running.stop().then(() => process.exit(0)); };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, stop);
  process.on('disconnect', stop); // Whoever started it is gone.
}
