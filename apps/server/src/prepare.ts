import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { introduce, STAGES } from '../../bridge/src/folder.ts';
import { freshInstallation, keepInstallation, keepPrivate, readInstallation, secret, Stop } from './installation.ts';

/**
 * Before the database container starts. Makes this installation's private files once, and puts its ID and the database
 * password on the database's volume. If only one of the two volumes is there, or they are from different installations,
 * it stops: starting the database then would put an empty one where the old one belongs.
 */
export function prepare(privately: string, database: string): string {
  // A stop while writing one of the two files below leaves a half with such a name. It says nothing about the database,
  // and it stays, because a name can't say whose file it is.
  const known = readInstallation(privately), used = readdirSync(database).some(n => n !== 'lost+found' && !/^(installation|password)\.[0-9a-f]{8}$/.test(n));
  const mark = join(database, 'installation'), marked = existsSync(mark) ? readFileSync(mark, 'utf8').trim() : null;
  const kept = '\nNothing was changed. docs/setup.md says what to do, under “If a volume is missing”.';
  if (!known && used) throw new Stop(`The database volume has an installation in it, but the volume with its private files is missing or empty.${kept}`);
  if (known && marked && marked !== known.id) throw new Stop(`The database volume belongs to another installation than the private files.${kept}`);
  if (known && !marked && used) throw new Stop(`The database volume has something else in it.${kept}`);
  if (known?.established && !used) throw new Stop(`This installation has been used, but its database volume is missing or empty.${kept}`);
  // In this order, so that stopping anywhere leaves something that carries on next time.
  const state = known ?? freshInstallation({ host: 'db', port: 5432 });
  if (!known) keepInstallation(privately, state);
  if (!marked) keepPrivate(mark, `${state.id}\n`);
  if (!existsSync(join(database, 'password'))) keepPrivate(join(database, 'password'), state.database.adminPassword);
  return known?.established ? 'Both volumes are here and belong together.' : known ? 'Carrying on with a first start that did not finish.' : 'New private files made for a new installation.';
}

/**
 * The same for the Bridge: its database server’s password, for that server and for Keeper only, and for each stage the token that it and the
 * admin find each other with. It never stops the rest: what goes wrong is in the answer. A volume that was lost is left as it is, and Keeper or the
 * admin says so.
 */
export function prepareBridge(admins: string, lives: string, keeper: string, database: string): string[] {
  const mine = join(keeper, 'password'), theirs = join(database, 'password'), read = (file: string) => existsSync(file) ? readFileSync(file, 'utf8') : null;
  const wrong: string[] = [], tried = (what: string, run: () => void) => { try { run(); } catch (error) { wrong.push(`The Bridge’s ${what} couldn’t be prepared (${String((error as NodeJS.ErrnoException).code ?? (error as Error).message)}). The rest starts without it.`); } };
  tried('database', () => {
    // What the server was made with counts. Without it, a new server gets the one that Keeper has.
    const password = read(theirs) ?? read(mine) ?? secret();
    if (read(theirs) === null) keepPrivate(theirs, password);
    if (read(mine) !== password) keepPrivate(mine, password, true);
  });
  for (const stage of STAGES) tried(`live side for ${stage}`, () => { introduce(join(admins, stage), join(lives, stage)); });
  return wrong;
}
