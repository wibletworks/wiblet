import { randomBytes } from 'node:crypto';
import type { Value } from '../../../../internal/persistence/gateway.ts';
import { asStage, copyNames, readCopy, removeCopy, writeCopy } from '../../../../internal/publishing/copies.ts';
import { ticket, type Stage } from '../../../../internal/publishing/access.ts';
import type { Bundle } from '../../../../internal/publishing/delivery.ts';

// Whole copies at an address of their own. The folder decides whether one is open. The database keeps who opened it and until when.
// Everything here is called in the stage’s turn.

/** One stage of one site, and where its folder is. */
export interface Where { site: string; stage: string; folder: string }
const HOUR = 3_600_000;

const open = async (value: Value, { site, stage }: Where, candidate = '', actor = ''): Promise<string[]> => JSON.parse((await value(`SELECT coalesce(json_agg(id ORDER BY until DESC), '[]') FROM releases.previews
  WHERE site = $1 AND destination = $2 AND until > clock_timestamp() AND ($3 = '' OR candidate = $3 AND actor = $4)`, [site, stage, candidate, actor]))!);
const end = (value: Value, names: string[]) => value('UPDATE releases.previews SET until = clock_timestamp() WHERE id IN (SELECT jsonb_array_elements_text($1::jsonb)) AND until > clock_timestamp()', [JSON.stringify(names)]);

/** Removes what is over or was cut short, and writes down that it ended. */
export async function tidy(value: Value, where: Where): Promise<void> {
  const known = await open(value, where), on: string[] = [];
  for (const name of await copyNames(where.folder)) if (known.includes(name) && await readCopy(where.folder, where.stage, name)) on.push(name); else await removeCopy(where.folder, name);
  await end(value, known.filter(name => !on.includes(name)));
}
/** An address that opens this copy once, for whoever may see it. One that this person has open already is opened again, and ends when it would have. */
export async function show(value: Value, where: Where, stage: Stage, c: { candidate: string; generation: number; hours: number; rights: number }, who: { actor: string; name: string }, bundle: () => Promise<Bundle>): Promise<{ path: string; until: string } | null> {
  await tidy(value, where);
  const [mine] = await open(value, where, c.candidate, who.actor), now = Date.now(), until = now + c.hours * HOUR, name = mine ?? randomBytes(16).toString('hex');
  if (!mine) await value('INSERT INTO releases.previews (id, site, destination, candidate, actor, name, at, until) VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7::bigint / 1000.0), to_timestamp($8::bigint / 1000.0))',
    [name, where.site, where.stage, c.candidate, who.actor, who.name, String(now), String(until)]);
  // Nobody gets a ticket before the row is kept. If that fails, the folder is one the database doesn’t know.
  const copy = mine ? await readCopy(where.folder, where.stage, mine) : await writeCopy(where.folder, stage, { name, generation: c.generation, until }, await bundle());
  return copy && { path: ticket(asStage(copy), copy.generation, Math.min(c.rights, copy.until)), until: new Date(copy.until).toISOString() };
}
export async function endShown(value: Value, where: Where, candidate: string, actor: string): Promise<void> {
  const mine = await open(value, where, candidate, actor);
  for (const name of mine) await removeCopy(where.folder, name);
  await end(value, mine);
}
