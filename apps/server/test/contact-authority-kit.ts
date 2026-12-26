import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { contactTool as op } from '../../../internal/plugin/contact-contract.mts';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { authenticatorSchema, enrolmentSchema } from '../src/authenticator.ts';
import { KEEP_DAYS } from '../src/contact-ledger.ts';
import { contactsAuthority, type ContactSource, type GrantRequest } from '../src/contact-authority.ts';
import type { DirectoryScope } from '../src/contacts.ts';
import { adminPool, draftsPool, identityPool } from '../src/database.ts';
import type { Session } from '../src/identity.ts';
import { establish } from '../src/installation.ts';
import { CONTACTS_PATH, installedContacts } from '../src/installed-contacts.ts';
import { files } from './contacts-kit.ts';
import { bare } from './installation-kit.ts';

// Contacts with its real authority: PostgreSQL's own roles and locks, real session rows and a store in a file. Every person is invented.
export const origin = 'https://workbench.invalid', site = 'studio';
export const people = ['owner', 'operator', 'reviewer', 'visitor'] as const;
export type Someone = typeof people[number];

export async function world() {
  const installation = await bare(), settings = installation.database;
  await establish(installation);
  const admin = adminPool(settings), pool = draftsPool(settings), identity = identityPool(settings);
  await identity.query(enrolmentSchema);
  for (const who of people) {
    await admin.query(`INSERT INTO identity."user"(id,name,email,"emailVerified","createdAt","updatedAt",wiblet_totp)
      VALUES ($1,$1,$1||'@example.invalid',true,now(),now(),true)`, [who]);
    await admin.query("INSERT INTO identity.wiblet_authenticator(actor,sealed,spent) VALUES ($1,'synthetic',0)", [who]);
  }
  await identity.query(authenticatorSchema);
  await admin.query("INSERT INTO installation.sites(id,name,digest,schema,template) VALUES ($1,'Studio',$2,'{}','export {}')", [site, 'e'.repeat(64)]);
  await admin.query('INSERT INTO drafts.site_owners(site,actor) VALUES ($1,$2)', [site, 'owner']);
  for (const who of ['operator', 'reviewer']) await admin.query("INSERT INTO drafts.members(site,actor,jobs) VALUES ($1,$2,'{editor}')", [site, who]);
  for (const name of ['authority', 'reviews', 'erasure']) await admin.query(readFileSync(new URL(`../src/contact-${name}.sql`, import.meta.url), 'utf8'));

  const root = mkdtempSync(join(tmpdir(), 'contacts-authority-')), file = join(root, 'contacts.sqlite');
  const scope: DirectoryScope = { installation: installation.id, site, stage: 'test', instance: 'directory', digest: validatePlugins([files])[0]!.digest };
  /** What the plugin that owns the records says about them. */
  const bookings: ContactSource & { hidden: Set<string> } = { source: 'bookings', instance: 'tours', hidden: new Set(), visible: (_actor, p) => !bookings.hidden.has(p.record) };
  /** A plugin that can't erase yet. */
  const shop: ContactSource = { source: 'shop', instance: 'prints', visible: () => true };
  let keepDays: number | null = KEEP_DAYS;
  const start = (db: DatabaseSync) => {
    const control = contactsAuthority({ db, scope, pool, sources: [bookings, shop], keepDays });
    return { db, control, handle: installedContacts({ db, scope, files, authority: control.authority }) };
  };
  let now = start(new DatabaseSync(file)), copies = 0;

  async function signIn(actor: Someone, strict = true): Promise<Session> {
    const id = randomUUID();
    await admin.query(`INSERT INTO identity.session(id,"userId",token,"expiresAt","createdAt","updatedAt",wiblet_mfa)
      VALUES ($1,$2,$1,now()+interval '1 hour',now(),now(),$3)`, [id, actor, strict]);
    return { id, actor, name: actor };
  }
  const sessions = Object.fromEntries(await Promise.all(people.map(async who => [who, await signIn(who)]))) as Record<Someone, Session>;
  async function send(who: Session, question: object, deliver = async () => {}) {
    let sent = '';
    const request = new Request(origin + CONTACTS_PATH, { method: 'POST', headers: { origin, 'content-type': 'application/json' } });
    await now.handle(pool, { current: async () => who }, origin, request, JSON.stringify({ v: 1, stage: 'test', ...question }), async text => { await deliver(); sent = text; });
    return JSON.parse(sent).result;
  }
  const all = ['list', 'read', 'create', 'edit', 'tags', 'archive', 'link', 'detach'] as const;
  return {
    admin, pool, scope, sessions, signIn, bookings, send,
    get db() { return now.db; }, /** Everything the store has on disk. */
    get bytes() { const at = now.db.location()!; return Buffer.concat([at, at + '-wal'].filter(existsSync).map(f => readFileSync(f))); }, get control() { return now.control; },
    call: (who: Someone, action: typeof all[number], args: object, deliver?: () => Promise<void>) => send(sessions[who], { operation: op(action), args }, deliver),
    names: async (who: Someone) => (await send(sessions[who], { operation: op('list'), args: { query: '', state: 'active', offset: 0 } })).rows.map((r: { name: string }) => r.name),
    grant: (actor: Someone, more: Partial<GrantRequest> = {}) => now.control.grant(sessions.owner, { actor, purpose: 'use', contacts: null, hours: 1,
      operations: [...all.map(op), 'contacts_directory_read_tags_v1', 'contacts_directory_read_history_v1'], sources: [bookings, shop].map(({ source, instance }) => ({ source, instance })), ...more }),
    /** A copy of the store as it is now. The function it answers puts that copy back in its place. */
    backUp() {
      const copy = join(root, `copy-${++copies}.sqlite`);
      now.db.prepare('VACUUM INTO ?').run(copy);
      return () => { now.db.close(); now = start(new DatabaseSync(copy)); };
    },
    /** The host starts again with this answer to how long people are kept. */
    keep(days: number | null) { keepDays = days; now = start(now.db); },
    async stop() { now.db.close(); rmSync(root, { recursive: true }); await Promise.all([admin.end(), pool.end(), identity.end()]); },
  };
}
