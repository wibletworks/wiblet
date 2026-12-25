import { createHmac } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { readStage, type Stage } from './access.ts';
import { canonical, copyLarge, durable, largeOf, readDelivery, type Bundle } from './delivery.ts';

// Copies that are shown for a limited time. Each lies in `copies/<name>/` of its stage’s folder with pages of its own, so a program can show it and
// stop showing it without a database or management.

export interface Copy {
  format: 1;
  stage: string;
  name: string;
  bundle: string;
  /** What the stage served when it was opened. Something newer there ends it. */
  generation: number;
  until: number;
  /** Signs visits to it. Made from the stage’s own key, so a new one there ends it. */
  key: string;
}
const NAME = '[0-9a-f]{32}', folders = (root: string) => join(root, 'copies');
/** Where its pages are, laid out like a delivery folder. */
export const copyFolder = (root: string, name: string) => join(folders(root), name);
const keyFor = (stage: Stage, name: string) => createHmac('sha256', Buffer.from(stage.key, 'hex')).update(`copy.${name}`).digest('hex');

/** Null if it ended, never was, or can’t be read: nobody is told which. All of what ends one lies in the folder, and is read each time. */
export async function readCopy(root: string, stage: string, name: string, now = Date.now()): Promise<Copy | null> {
  try {
    const copy = JSON.parse(await fs.readFile(join(copyFolder(root, name), 'copy.json'), 'utf8')) as Copy, its = await readStage(root), live = await readDelivery(root).live();
    return copy.format === 1 && copy.name === name && copy.stage === stage && its?.id === stage && copy.key === keyFor(its, name) && live?.generation === copy.generation && now < copy.until ? copy : null;
  } catch { return null; }
}
/** `copy.json` comes last, so one that was cut short is never shown. The pages are checked when they are read, like a release’s. */
export async function writeCopy(root: string, stage: Stage, its: Pick<Copy, 'name' | 'generation' | 'until'>, { digest, manifest, files, large }: Bundle): Promise<Copy> {
  const at = copyFolder(root, its.name), copy: Copy = { format: 1, stage: stage.id, bundle: digest, key: keyFor(stage, its.name), ...its };
  for (const dir of ['files', 'releases']) await fs.mkdir(join(at, dir), { recursive: true, mode: 0o755 });
  for (const [hash, bytes] of files) await fs.writeFile(join(at, 'files', hash), bytes);
  for (const file of new Map(largeOf(manifest).map(m => [m.file, m.size]))) { const to = join(at, 'files', file[0]); await fs.link(join(root, 'files', file[0]), to).catch(() => copyLarge(large, ...file, to)); } // The stage has them already if `prepare` was asked first.
  await fs.writeFile(join(at, 'releases', `${digest}.json`), canonical(manifest));
  await durable(join(at, 'copy.json'), canonical(copy));
  return copy;
}
export async function removeCopy(root: string, name: string): Promise<void> {
  await fs.rm(join(copyFolder(root, name), 'copy.json'), { force: true });
  await fs.rm(copyFolder(root, name), { recursive: true, force: true });
}
/** Also what is left of any that were cut short, and nothing that someone else put there. */
export const copyNames = (root: string): Promise<string[]> => fs.readdir(folders(root)).then(all => all.filter(f => new RegExp(`^${NAME}$`).test(f)), error => { if (error.code === 'ENOENT') return []; throw error; });

/** What a ticket and a visit to it are signed as. No stage has such a name or its key, so neither passes for the other’s. */
export const asStage = ({ stage, name, key }: Copy, cookie = ''): Stage => ({ format: 1, id: `copy/${stage}/${name}`, access: 'private', search: false, cookie, key });
/** The copy that a ticket or a visit says it is for. That proves nothing: only its key does. */
export function claimed(text: string): Pick<Copy, 'stage' | 'name'> | null {
  try {
    const [, stage, name] = new RegExp(`^copy/([a-z][a-z0-9-]*)/(${NAME})$`).exec(JSON.parse(Buffer.from(text.split('.')[0]!, 'base64url').toString()).id)!;
    return { stage: stage!, name: name! };
  } catch { return null; }
}
