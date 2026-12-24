import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { canonical, durable, Unreadable } from './delivery.ts';

// Who may look at one stage. `stage.json` lies beside what the stage serves, so the stage can ask without a database or management.
// Whoever can read the file can read the pages too, so its key gives them nothing more.

export interface Stage {
  format: 1;
  /** The destination it belongs to, so a folder in another’s place is noticed. */
  id: string;
  access: 'open' | 'private';
  /** Whether search engines may list its pages. */
  search: boolean;
  /** The name of the cookie. A browser sends cookies to every port of an address, so each folder has its own. */
  cookie: string;
  /** Signs visits here and nowhere else. A new one ends every visit there is. */
  key: string;
}

/** The second one holds nothing. It says that the first has to be there, so a lost one doesn’t make this a test site from before stages. */
const FILE = 'stage.json', MARK = 'has-stage';
const there = (file: string) => fs.access(file).then(() => true, () => false);
/** Whether this folder has been a stage’s. */
export const marked = (root: string) => there(join(root, MARK));
/** Null when there never was one: a test site from before stages, which is open. */
export async function readStage(root: string): Promise<Stage | null> {
  let text: string;
  try { text = await fs.readFile(join(root, FILE), 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !await marked(root)) return null; throw new Unreadable('stage.json can’t be read'); }
  let s: Stage;
  try { s = JSON.parse(text); } catch { throw new Unreadable('stage.json is damaged'); }
  if (s?.format !== 1 || typeof s.id !== 'string' || (s.access !== 'open' && s.access !== 'private') || typeof s.search !== 'boolean' || !/^[\w-]{1,80}$/.test(s.cookie) || !/^[0-9a-f]{64}$/.test(s.key)) throw new Unreadable('stage.json is damaged');
  return s;
}
/** Always with a new key, so whatever this changes also ends the visits from before it. */
export async function writeStage(root: string, { id, access, search }: Pick<Stage, 'id' | 'access' | 'search'>): Promise<Stage> {
  const was = await readStage(root).catch(error => { if (error instanceof Unreadable) return null; throw error; });
  const now: Stage = { format: 1, id, access, search, cookie: was?.id === id ? was.cookie : `wb-${id}-${randomBytes(4).toString('hex')}`, key: randomBytes(32).toString('hex') };
  await fs.mkdir(root, { recursive: true, mode: 0o755 });
  await durable(join(root, FILE), canonical(now));
  if (!await marked(root)) await durable(join(root, MARK), '');
  return now;
}

/** For one release of one stage. A newer release can hold what this person may not see. */
interface Visit { id: string; generation: number; until: number }
interface Ticket extends Visit { made: number; once: string }

/** How long a ticket can be used, and the longest a visit lasts. A right taken away where no new key is made ends a visit no later than this. */
export const TICKET = 60_000, VISIT = 15 * 60_000;
/** Where a stage swaps a ticket for a visit. Nothing else under `/-/` is a page of a site’s own. */
export const ENTER = '/-/enter';

// The word before it keeps a ticket from ever passing for a visit.
const seal = (key: string, word: string, body: string) => createHmac('sha256', Buffer.from(key, 'hex')).update(`${word}.${body}`).digest();
const sign = (key: string, word: string, what: object) => { const body = Buffer.from(JSON.stringify(what)).toString('base64url'); return `${body}.${seal(key, word, body).toString('base64url')}`; };
function open<T>(key: string, word: string, text: string): T | null {
  const [body = '', mac = '', more] = text.split('.'), given = Buffer.from(mac, 'base64url'), wants = seal(key, word, body);
  if (more !== undefined || given.length !== wants.length || !timingSafeEqual(given, wants)) return null;
  return JSON.parse(Buffer.from(body, 'base64url').toString()) as T; // Signed here, so it has the shape it was given.
}

/** An address that opens one release, for the person who asked and no later than `until`. */
export function ticket(stage: Stage, generation: number, until = Infinity, now = Date.now()): string {
  const it: Ticket = { id: stage.id, generation, until: Math.min(until, now + VISIT), made: now, once: randomBytes(12).toString('base64url') };
  return `${ENTER}?t=${sign(stage.key, 'ticket', it)}`;
}
/** What the cookie holds. The server that checks a stage makes itself one. */
export const visit = (stage: Stage, generation: number, until = Date.now() + VISIT): string => sign(stage.key, 'visit', { id: stage.id, generation, until } satisfies Visit);

/** The door of one running stage. `began` is when it started: it can’t know what was used before that. */
export function door(began = Date.now()) {
  const used = new Map<string, number>();
  return {
    /** The cookie for this ticket, or null. A ticket works once. */
    enter(stage: Stage, text: string, generation: number, now = Date.now()): { value: string; seconds: number; until: number } | null {
      const it = open<Ticket>(stage.key, 'ticket', text);
      for (const [once, made] of used) if (made < now - 2 * TICKET) used.delete(once);
      if (!it || it.id !== stage.id || it.generation !== generation || it.made <= began || it.made > now + 1000 || now - it.made > TICKET || it.until <= now || used.has(it.once)) return null;
      used.set(it.once, it.made);
      return { value: visit(stage, generation, it.until), seconds: Math.ceil((it.until - now) / 1000), until: it.until };
    },
    /** Whether this request’s cookies let it see this release. */
    admits(stage: Stage, cookies: string | undefined, generation: number, now = Date.now()): boolean {
      return (cookies ?? '').split(';').some(part => {
        const [name, value = ''] = part.trim().split('=');
        if (name !== stage.cookie) return false;
        const it = open<Visit>(stage.key, 'visit', value);
        return !!it && it.id === stage.id && it.generation === generation && it.until > now;
      });
    },
  };
}
