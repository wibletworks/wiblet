import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { schema, served, unfinished } from '../../../admin/example/fixture.ts';
import type { Body } from '../../../admin/src/contracts.ts';
import type { Candidate } from '../../../admin/src/release-contracts.ts';
import { draftGateway } from '../../../../internal/persistence/gateway.ts';
import { writeDelivery } from '../../../../internal/publishing/delivery.ts';
import { adminPool, draftsHost, draftsPool, identityPool, setUp, type DatabaseSettings } from '../database.ts';
import { SITE } from '../fixture.ts';
import { addPerson } from '../identity.ts';
import { fixtureLogin, localCopy, localState, startDatabase } from '../checkout.ts';
import { buildDesign } from './design.ts';
import { releases, type Publishing } from './gateway.ts';
import { addDestination, allowReleasing, setPolicy, setUpPublishing } from './setup.ts';

const DESTINATION = 'test';
const deliveryIn = (dir: string) => join(dir, 'delivery', DESTINATION);

/** What the local server needs to publish, or undefined until someone has run the command below. */
export async function localPublishing(dir: string, database: DatabaseSettings): Promise<Publishing | undefined> {
  const admin = adminPool(database);
  try {
    // A folder that has gone missing must not look like one that never was. With a history, the screens say that it can’t be read.
    const known = (await admin.query("SELECT to_regclass('releases.activations') IS NOT NULL AS there")).rows[0].there && (await admin.query('SELECT FROM releases.activations LIMIT 1')).rowCount;
    if (!known && !existsSync(join(deliveryIn(dir), 'pointer.json'))) return undefined;
  } finally { await admin.end(); }
  await setUpPublishing(database); // As the drafts’ own set-up does, on every start.
  const builds = join(dir, 'designs');
  return { destination: DESTINATION, delivery: writeDelivery(deliveryIn(dir)), builds, schema, design: await buildDesign(fileURLToPath(new URL('./gallery.ts', import.meta.url)), builds) };
}

/** Kit reviews and publishes when the site’s rules ask for someone else. Invented on this computer, for this account only, and never printed. */
export function reviewerLogin(dir: string): { email: string; password: string } {
  const file = join(dir, 'reviewer-login.json');
  if (!existsSync(file)) writeFileSync(file, `${JSON.stringify({ email: 'kit@example.test', password: randomBytes(24).toString('base64url') }, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  return JSON.parse(readFileSync(file, 'utf8'));
}

async function prepare(s: DatabaseSettings, secret: string, dir: string, mode: 'solo' | 'team', sitePort: number): Promise<{ jo: string; kit: string; ana: string }> {
  const accounts = identityPool(s), admin = adminPool(s);
  try {
    const jo = (await admin.query('SELECT id FROM identity."user" WHERE email = $1', [fixtureLogin(dir).email])).rows[0]?.id as string | undefined;
    if (!jo) throw new Error('Run the fixture command first.');
    const kit = await addPerson(accounts, secret, { name: 'Kit Example', ...reviewerLogin(dir) });
    // Works on the drafts too, in the example. Nobody signs in as Ana, so the password is kept nowhere.
    const known = (await admin.query(`SELECT id FROM identity."user" WHERE email = 'ana@example.test'`)).rows[0]?.id as string | undefined;
    const ana = known ?? await addPerson(accounts, secret, { name: 'Ana Example', email: 'ana@example.test', password: randomBytes(24).toString('base64url') });
    const builds = join(dir, 'designs'), design = await buildDesign(fileURLToPath(new URL('./gallery.ts', import.meta.url)), builds);
    await addDestination(s, SITE, { id: DESTINATION, label: 'Test site', url: `http://127.0.0.1:${sitePort}` }, deliveryIn(dir), design);
    await setPolicy(s, SITE, DESTINATION, mode === 'team');
    await admin.query('DELETE FROM releases.grants WHERE site = $1 AND destination = $2 AND actor = ANY ($3)', [SITE, DESTINATION, [jo, kit]]);
    if (mode === 'solo') {
      await admin.query('INSERT INTO drafts.site_owners VALUES ($1, $2) ON CONFLICT DO NOTHING', [SITE, jo]);
      await allowReleasing(s, SITE, DESTINATION, jo, ['prepare', 'approve', 'publish']);
    } else {
      await allowReleasing(s, SITE, DESTINATION, jo, ['prepare']);
      await allowReleasing(s, SITE, DESTINATION, kit, ['approve', 'publish']);
      // A reviewer has to see everything in a copy. There is no screen for sharing yet, so repeat the command after adding an exhibition.
      await admin.query(`INSERT INTO drafts.draft_grants (site, name, actor, action, field) SELECT m.site, m.name, $2, 'read', unnest($3::text[]) FROM drafts.site_drafts m WHERE m.site = $1 ON CONFLICT DO NOTHING`, [SITE, kit, schema.fields.map(f => f.id)]);
      await admin.query('INSERT INTO drafts.link_grants (site, kind, id, actor) SELECT site, kind, id, $2 FROM drafts.link_targets WHERE site = $1 ON CONFLICT DO NOTHING', [SITE, kit]);
    }
    return { jo, kit, ana };
  } finally { await Promise.all([accounts.end(), admin.end()]); }
}

/** Two published exhibitions and some unfinished work, for a site nobody has written on. It goes through the ordinary steps. */
async function example(s: DatabaseSettings, dir: string, mode: 'solo' | 'team', { jo, kit, ana }: { jo: string; kit: string; ana: string }): Promise<void> {
  const admin = adminPool(s), drafts = draftsPool(s), publishing = (await localPublishing(dir, s))!;
  try {
    if ((await admin.query('SELECT FROM drafts.edits')).rowCount || (await publishing.delivery.live())!.generation) throw new Error('This copy already has work in it, so the example was not added.');
    const fields = schema.fields.map(f => f.id);
    if (!(await admin.query("SELECT FROM drafts.site_drafts WHERE site = $1 AND name = 'banks'", [SITE])).rowCount) await admin.query("SELECT drafts.create_draft($1, 'banks', $2::text[])", [SITE, fields]);
    for (const [actor, actions] of [[jo, ['read', 'save']], [kit, ['read']]] as const) await admin.query("INSERT INTO drafts.draft_grants (site, name, actor, action, field) SELECT $1, 'banks', $2, a, f FROM unnest($3::text[]) a, unnest($4::text[]) f ON CONFLICT DO NOTHING", [SITE, actor, actions, fields]);
    const host = draftsHost(drafts, async () => {});
    const edit = async (who: string, draftId: string, change: Body) => {
      const write = draftGateway(host, who, SITE);
      const now = await write.read(draftId);
      if (now.status !== 'ok' || (await write.save({ draftId, operationId: randomUUID(), baseRevision: now.draft.revision, body: { ...now.draft.body, ...change } })).status !== 'saved') throw new Error(`The example could not be written to ${draftId}.`);
    };
    for (const id of ['tides', 'banks']) await edit(jo, id, served[id]!);
    const as = (actor: string, name: string) => releases(host, { actor, name }, SITE, publishing), editor = as(jo, 'Jo Example'), publisher = mode === 'solo' ? editor : as(kit, 'Kit Example');
    const made = await editor.freeze({ operationId: randomUUID(), destinationId: DESTINATION, expectedGeneration: 0, note: 'First release', changes: ['tides', 'banks'].flatMap(recordId => Object.entries(served[recordId]!).map(([fieldId, value]) => ({ recordId, fieldId, value }))) });
    if (made.status !== 'frozen') throw new Error('The example could not be prepared.');
    const { candidate: c } = await publisher.candidate(made.candidateId) as { candidate: Candidate };
    const intent = () => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: DESTINATION, expectedGeneration: 0, policyVersion: c.policyVersion });
    if ((await publisher.approve(intent())).status !== 'applied' || (await publisher.activate(intent())).status !== 'applied') throw new Error('The example could not be published.');
    for (const { recordId, fieldId, value } of unfinished) {
      await admin.query("INSERT INTO drafts.draft_grants (site, name, actor, action, field) SELECT $1, $2, $3, a, f FROM unnest('{read,save}'::text[]) a, unnest($4::text[]) f ON CONFLICT DO NOTHING", [SITE, recordId, ana, fields]);
      await admin.query('INSERT INTO drafts.link_grants (site, kind, id, actor) SELECT site, kind, id, $2 FROM drafts.link_targets WHERE site = $1 ON CONFLICT DO NOTHING', [SITE, ana]);
      await edit(ana, recordId, { [fieldId]: value });
    }
  } finally { await Promise.all([admin.end(), drafts.end()]); }
}

async function main() {
  const [mode = 'solo', extra] = process.argv.slice(2);
  if ((mode !== 'solo' && mode !== 'team') || (extra !== undefined && extra !== 'example')) throw new Error('use solo or team, then example if you want the example exhibitions');
  const dir = localCopy();
  const state = await localState(dir);
  startDatabase(state);
  await setUp(state.database, state.secret);
  await setUpPublishing(state.database);
  const people = await prepare(state.database, state.secret, dir, mode, Number(process.env.SITE_PORT ?? 4321));
  if (extra) await example(state.database, dir, mode, people);
  console.log(mode === 'solo' ? 'Jo can now prepare, approve and publish to the test site.' : `Jo prepares, and Kit approves and publishes. Kit’s sign-in details: ${join(dir, 'reviewer-login.json')}`);
}

if (import.meta.main) main().catch(error => {
  // A database error can repeat its input. Give the first line only.
  console.error(String(error?.message ?? error).split('\n')[0]);
  process.exitCode = 1;
});
