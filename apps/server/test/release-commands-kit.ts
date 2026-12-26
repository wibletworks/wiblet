// A Test release on real PostgreSQL behind the real server with strict sign-in, for the release task search. Everyone and everything in it is invented.
// Stand-ins: the saved permission pins, because no public code supplies that authority yet, a Forms package that is never selected, and what may be said of its menu.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import type { Host } from '../../../internal/plugin/stage-host.mts';
import { forms111 } from '../../../internal/bridge/forms-pin.ts';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { authenticatorSchema, enrolment, enrolmentSchema } from '../src/authenticator.ts';
import { installedCredentials } from '../src/agent-credentials.ts';
import { freePort } from '../src/local.ts';
import { draftsPool, identityPool, sessionHost } from '../src/database.ts';
import { formsGuideReviews } from '../src/forms-manual-index.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode } from '../src/installation.ts';
import type { InstalledFormsAuthority } from '../src/installed-forms-read.ts';
import { installedReleases, type TestReleasePorts } from '../src/installed-releases.ts';
import type { InstalledStage } from '../src/mcp/stage-operations.ts';
import type { Publishing } from '../src/releases/gateway.ts';
import { folderOf, installedPublishing, openStages } from '../src/releases/installed.ts';
import { bare, run, type Running } from './installation-kit.ts';

const gallery = fileURLToPath(new URL('../../../projects/gallery', import.meta.url)), fixtures = JSON.parse(readFileSync(join(gallery, 'fixtures.json'), 'utf8'));
export const COMMANDS = 'core_test_release_commands_v1';
const ALL = ['activate', 'approve', 'candidate', 'compare', 'destinations', 'freeze', 'history', 'page', 'restore', 'served_page', 'waiting'].map(a => `core_test_release_${a}_v1`);
export { ALL };

/** `entry` is the Workbench to serve. The people are Ada, who owns the site and may do everything on Test, and Kit, who may approve and publish there. */
export async function commandWorld(entry: string) {
  const work = mkdtempSync(join(tmpdir(), 'wiblet-commands-')), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') };
  const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic words for kit' };
  const here = await bare(), ports = { dev: await freePort(), test: await freePort(), production: await freePort() }, url = (p: number) => `http://127.0.0.1:${p}`;
  const seed = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', code = () => createOTP(base32.decode(seed)).totp();
  let on: Running = await run(here, entry, { publishing: installedPublishing(folders) }), cookie = '', show = '';
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(here.database), ...ada } })).status, 201);
  await importSite(here.database, gallery);
  const accounts = identityPool(here.database), drafts = draftsPool(here.database);
  cookie = await on.signIn(ada);
  show = (await on.http('POST', '/api/exhibitions', { cookie, body: { title: 'Paper weather', operationId: randomUUID() } })).json.id;
  await openStages(here.database, folders, { dev: url(ports.dev), test: url(ports.test), production: url(ports.production) }, 'team', () => addPerson(accounts, here.secret, kit)); // Kit may read the entries there are.

  const ask = async (name: string, body: object = {}, as = cookie) => { const r = await on.http('POST', `/api/release/${name}`, { cookie: as, body }); assert.equal(r.status, 200, `${name}: ${r.text}`); return r.json; };
  async function save(change: object) {
    const path = `/api/exhibitions/${show}/draft`, now = (await on.http('GET', path, { cookie })).json.draft;
    assert.equal((await on.http('POST', path, { cookie, body: { draftId: show, operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, ...change } } })).json.status, 'saved');
  }
  const intent = (c: Candidate) => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
  /** Ada prepares it and Kit approves and publishes it. */
  async function release(body: { [fieldId: string]: unknown }, reviewer: string) {
    await save(body);
    const { serving } = await ask('compare', { recordId: show, destinationId: 'test' });
    const made = await ask('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', changes: Object.entries(body).filter(([, v]) => v !== null && v !== '').map(([fieldId, value]) => ({ recordId: show, fieldId, value })) });
    assert.equal(made.status, 'frozen', JSON.stringify(made));
    const looked = await ask('candidate', { candidateId: made.candidateId }, reviewer), candidate = looked.candidate; assert.equal(looked.status, "ok", JSON.stringify(looked));
    for (const act of ['approve', 'activate']) assert.deepEqual(await ask(act, intent(candidate), reviewer), { status: 'applied' }, act);
  }
  await release(fixtures['paper-weather'], await on.signIn(kit));
  await on.stop();

  // Everyone gets an authenticator, and then only sessions that used one count.
  for (const { id } of (await accounts.query('SELECT id FROM "user"')).rows) {
    await accounts.query(enrolmentSchema);
    let put; while (!put) put = await enrolment(seed, await code());
    const c = await accounts.connect(); try { await put(c, here.secret, id); } finally { c.release(); }
  }
  await accounts.query(authenticatorSchema);
  /** The session cookie of a new sign-in with a code. Each code counts once, so the last one is forgotten first. */
  async function enter(who: { email: string; password: string }) {
    await accounts.query('UPDATE wiblet_authenticator SET spent = 0');
    const r = await on.http('POST', '/api/auth/sign-in/email', { body: { email: who.email, password: who.password, authenticator: await code() } });
    assert.equal(r.status, 200, r.text);
    return String(r.headers['set-cookie'][0]).split(';')[0]!;
  }

  const control = new AbortController(), site = (await drafts.query('SELECT installation.site() AS id')).rows[0].id as string, publishing = (await installedPublishing(folders)(drafts))!.find(p => p.destination === 'test')!;
  /** The commands this agent’s saved permission has. Never derived from what it asks. */
  const pins = new Set([COMMANDS, ...ALL]);
  const authority: InstalledStage = { bridge: false, holdFor: (_value, inventory) => ({ async hold(principal, d, _target, use) {
    const scope = { ...principal, destination: 'test', resource: 'test', restrictions: sha256('invented'), source: { kind: 'core' as const, revision: d.revision } };
    return use({ scope, transaction: { principal, destination: 'test' }, grant: principal.grant, client: principal.client, now: Date.now,
      saved: pins.has(d.name) ? inventory.review(scope, 'granular', [d], null) : null, allowed: async () => true });
  } }) };
  const mount = (epoch = 1) => {
    const scope = { installation: here.id, site, database: here.database.database, epoch };
    return installedReleases(scope, { ...scope, publishing, authority } satisfies TestReleasePorts, control.signal);
  };
  const { pin } = formsGuideReviews.find(r => r.pin.digest === forms111)!;
  // The server checks this offer as it would the real one. It only shows that both can be asked for at once.
  const reader: InstalledFormsAuthority = { offer: async () => 'c'.repeat(64), async hold(_value, subject, _query, use) {
    await use({ action: 'menu', items: [{ thing: 'visit', label: 'Visit', tabs: [{ id: 'all', label: 'All', tone: 'none' }] }] }, { ...subject, operation: 'forms.read', major: 1, enabled: true, withdrawn: control.signal, forms: ['visit'] }, async () => true, async () => {});
  } };
  /** Starts the server with the task search, or again after a restore, which has another epoch. */
  async function start(epoch = 1, search = true) {
    const release = mount(epoch), { commands: _, ...without } = release.stageOperations;
    on = await run(here, entry, { installationId: here.id, publishing: release.publishing, testForms: {
      store: join(work, 'packages'), host: {} as Host, selected: async () => undefined, stageOperations: search ? release.stageOperations : without,
      reader,
      scope: { installation: here.id, site, stage: 'test', database: here.database.database, epoch, id: pin.id, publisher: pin.publisher } as never } });
    cookie = '';
  }
  await start();
  return {
    here, ada, kit, control, pins, enter, start, release, folder: folderOf(folders, 'test'), admin: () => on.admin, server: () => on,
    /** From now on `ask` and `release` are this session’s. */
    use: (session: string) => { cookie = session; },
    find: (body: unknown, session = cookie, more = {}) => on.http('POST', '/api/release/commands', { cookie: session, body, ...more }),
    /** A Full Owner agent that Ada lets in, and how it asks. */
    async agent() {
      const [row] = (await accounts.query('SELECT s.id, s."userId" AS actor FROM session s JOIN "user" u ON u.id = s."userId" WHERE u.email = $1 ORDER BY s."createdAt" DESC LIMIT 1', [ada.email])).rows;
      const made = await installedCredentials(sessionHost(drafts, row), site, { session: row }).issue({ operationId: randomUUID(), client: 'Invented agent', hours: 'never', preset: 'owner-v1' });
      assert.equal(made.status, 'issued');
      const { id, token } = made as { id: string; token: string };
      return { id, token, post: (path: string, body: unknown) => on.http('POST', path, { body, origin: null, authorization: `Bearer ${token}` }) };
    },
    async stop() { control.abort(); await on.stop(); await Promise.all([accounts.end(), drafts.end()]); rmSync(work, { recursive: true, force: true }); },
  };
}
