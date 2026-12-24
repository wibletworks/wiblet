import { existsSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { freshInstallation, keepInstallation, keepPrivate, readInstallation, Stop } from './installation.ts';

/**
 * Before the database container starts. Makes this installation's private files once, and puts its ID and the database
 * password on the database's volume. If only one of the two volumes is there, or they are from different installations,
 * it stops: starting the database then would put an empty one where the old one belongs.
 */
export function prepare(privately: string, database: string): string {
  // Halves of the two files below, left by a stop while writing one. They were never used.
  const there = readdirSync(database), halves = there.filter(n => /^(installation|password)\.[0-9a-f]{8}$/.test(n));
  const known = readInstallation(privately), used = there.some(n => n !== 'lost+found' && !halves.includes(n));
  const mark = join(database, 'installation'), marked = existsSync(mark) ? readFileSync(mark, 'utf8').trim() : null;
  const kept = '\nNothing was changed. docs/setup.md says what to do, under “If a volume is missing”.';
  if (!known && used) throw new Stop(`The database volume has an installation in it, but the volume with its private files is missing or empty.${kept}`);
  if (known && marked && marked !== known.id) throw new Stop(`The database volume belongs to another installation than the private files.${kept}`);
  if (known && !marked && used) throw new Stop(`The database volume has something else in it.${kept}`);
  if (known?.established && !used) throw new Stop(`This installation has been used, but its database volume is missing or empty.${kept}`);
  for (const half of halves) unlinkSync(join(database, half));
  // In this order, so that stopping anywhere leaves something that carries on next time.
  const state = known ?? freshInstallation({ host: 'db', port: 5432 });
  if (!known) keepInstallation(privately, state);
  if (!marked) keepPrivate(mark, `${state.id}\n`);
  if (!existsSync(join(database, 'password'))) keepPrivate(join(database, 'password'), state.database.adminPassword);
  return known?.established ? 'Both volumes are here and belong together.' : known ? 'Carrying on with a first start that did not finish.' : 'New private files made for a new installation.';
}
