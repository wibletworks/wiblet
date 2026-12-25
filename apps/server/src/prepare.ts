import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newReach, newSelf, peerFile, reachFile, selfFile, tokenFile, STAGES, type Stage } from '../../bridge/src/folder.ts';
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

/** Only the admin's bootstrap can inspect the old volumes. No stage receives another's credentials or the private signing key. */
interface Seed {
  stage: Stage;
  installation: string;
  token?: string;
  identity?: string;
  paired?: { bridge: string; admin: string; name: string; epoch: number };
}

export function prepareSeeds(privately: string, root: string) {
  const installation = readInstallation(privately)!.id;
  const legacy = ['keeper', 'database'].some(name => readdirSync(join(root, name)).some(n => n !== 'lost+found'));
  for (const stage of STAGES) {
    const file = join(root, 'seed', stage, 'seed.json'), admin = join(privately, 'bridge', stage);
    try {
      if (legacy) throw new Stop('Shared Bridge found. Keep an offline backup and use the previous version. See docs/setup.md.');
      const peer = peerFile.read(admin), seed: Seed = { stage, installation };
      if (peer && peer.stage !== stage) throw new Stop('Wrong pairing.');
      if (peer?.bridge && peer.name) seed.paired = { bridge: peer.bridge, admin: peer.key.public, name: peer.name, epoch: peer.epoch };
      else {
        if (peer?.bridge || (peer && !tokenFile.read(admin))) throw new Stop('Incomplete pairing.');
        const prior: Seed | null = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
        if (prior?.paired || (prior && (prior.stage !== stage || prior.installation !== installation))) throw new Stop('Restore the original pairing.');
        if (prior?.identity) {
          if (!tokenFile.read(admin)) throw new Stop('The original pairing is missing.');
          seed.identity = prior.identity;
        } else seed.token = tokenFile.first(admin, () => ({ format: 1, token: secret() })).token;
      }
      const value = JSON.stringify(seed);
      if (!existsSync(file) || readFileSync(file, 'utf8') !== value) keepPrivate(file, value, true);
    } catch (error) {
      keepPrivate(file, '{}', true);
      console.error(stage, error instanceof Stop ? error.message : 'Could not prepare the pairing. Restore the matching backup.');
    }
  }
}

/** A stage bootstrap can see only its own volumes. Never introduce a second identity after pairing. */
export function prepareBridge(root: string, stage: Stage) {
  const folder = join(root, 'live', stage), database = join(root, 'database'), keeper = join(root, 'keeper');
  const file = join(root, 'seed', stage, 'seed.json'), seed: Seed = JSON.parse(readFileSync(file, 'utf8'));
  const reach = reachFile.read(folder), self = selfFile.read(folder), paired = seed.paired;
  const refuse = (): never => { throw new Stop(`${stage}: shared, missing or mismatched Bridge. Keep all volumes. Restore the matching backup or use the previous version. See docs/setup.md.`); };
  if (seed.stage !== stage || !seed.installation || (!paired && !seed.token && !seed.identity) ||
      (self && self.stage !== stage) || (reach && (reach.stage !== stage || reach.database !== `wiblet_${stage}` || reach.user !== `wiblet_${stage}_live`)) ||
      (paired && (!reach?.established || paired.name !== reach.name || paired.bridge !== self?.key.public || paired.admin !== self.admin || paired.epoch !== self.epoch)) ||
      (self?.admin && !reach?.established)) refuse();

  const host = stage === 'test' ? 'bridge-db' : `bridge-db-${stage}`;
  if (reach && (reach.host !== host || reach.port !== 5432)) refuse();
  const binding = `${seed.installation}/${stage}`;
  const read = (file: string) => existsSync(file) ? readFileSync(file, 'utf8') : null;
  const mark = join(keeper, 'binding'), mine = join(keeper, 'password'), theirs = join(database, 'password');
  const known = read(mark), password = read(mine), other = read(theirs);
  const identity = join(keeper, 'identity'), bound = read(identity), required = read(join(database, 'required'));
  if ((seed.identity && seed.identity !== bound) ||
      (bound !== null && (!reach || !self || bound !== JSON.stringify([reach.name, self.key.public]))) ||
      (required !== null && required !== reach?.name) || (reach?.established && !bound) ||
      (known !== null && known !== binding) || (password !== null && (!known || password.length < 32)) ||
      (other !== null && other !== password) || (reach && (!known || !password || !other || (reach.established && !existsSync(join(database, 'pgdata'))))) ||
      (!reach && (self?.admin || existsSync(join(database, 'required')))) ||
      (!known && [keeper, database, folder].some(dir => readdirSync(dir).some(n => n !== 'lost+found')))) refuse();

  if (!known) keepPrivate(mark, binding);
  const word = password ?? secret();
  if (!password) keepPrivate(mine, word);
  if (!other) keepPrivate(theirs, word);
  if (!bound) {
    const live = selfFile.first(folder, () => newSelf(stage));
    const login = reachFile.first(folder, () => newReach(stage, { host, port: 5432 }));
    keepPrivate(identity, JSON.stringify([login.name, live.key.public]));
  }
  if (reach?.established && !existsSync(join(database, 'required'))) keepPrivate(join(database, 'required'), reach.name);
  if (seed.token) {
    if (self?.admin) refuse();
    const token = tokenFile.first(folder, () => ({ format: 1, token: seed.token! }));
    if (token.token !== seed.token) refuse();
    // A scoped restart may not run admin setup again. Consume this invitation before Live can pair.
    keepPrivate(file, JSON.stringify({ stage, installation: seed.installation, identity: readFileSync(identity, 'utf8') } satisfies Seed), true);
  }
}

if (import.meta.main) {
  const stage = process.argv[2] as Stage;
  if (!STAGES.includes(stage)) throw new Stop('Expected a stage.');
  try { prepareBridge('/var/lib/wiblet-bridge', stage); }
  catch (error) {
    console.error(error instanceof Stop ? error.message : `${stage}: cannot verify Bridge volumes. Keep all volumes and see docs/setup.md.`);
    process.exitCode = 1;
  }
}
