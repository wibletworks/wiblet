import { createHash, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { tries } from './account.ts';
import { usable } from './agents.ts';
import { consumeAuthenticator, enrolment, needsSetup, newSetup, setupKey } from './authenticator.ts';
import { PEOPLE_TURN, sessionHost } from './database.ts';
import { addPerson, setPassword, signsIn, within, type Session } from './identity.ts';
import { isName, isPassword, transaction } from './installation.ts';

const hashed = (code: string) => createHash('sha256').update(code).digest('hex');
/** What a link holds: 256 random bits. It is in one answer, then in the person’s own link, and nowhere else. */
const CODE = /^[\w-]{43}$/;

/** Who has access to an installation’s site, for a signed-in person. Whether they may see or change it is decided in people.sql. */
export function peopleOf(pool: Pool, session: Session, site: string) {
  const { actor } = session;
  return {
    /** Null for anyone but an owner. */
    read: (): Promise<object | null> => sessionHost(pool, session).transact(async value => JSON.parse(await value('SELECT installation.read_people($1, $2)', [site, actor]) ?? 'null')),
    /** What the owners did, newest first, or what came before one of them. */
    events: (before: string | null): Promise<object | null> => sessionHost(pool, session).transact(async value =>
      JSON.parse(await value("SELECT installation.read_access_events($1, $2, nullif($3, '')::bigint)", [site, actor, before ?? '']) ?? 'null')),
    /** Where the site is published and who may approve there. Null for anyone but an owner. */
    settings: (): Promise<object | null> => sessionHost(pool, session).transact(async value => JSON.parse(await value('SELECT installation.read_settings($1, $2)', [site, actor]) ?? 'null')),
    /** One change, once for each operation ID. Anything that isn’t one is refused there too, so that it is on record. */
    async change(sent: unknown): Promise<object> {
      const { operationId, change, ...more } = Object(sent) as { [name: string]: unknown };
      let asked = !Object.keys(more).length && typeof change === 'object' && change && !Array.isArray(change) && Object.values(change).every(storable) ? change as { [part: string]: unknown } : {};
      // What nobody could see, or sign in with, is nothing. The rest is checked there.
      if ('name' in asked) asked = { ...asked, name: isName(asked.name) ? asked.name.trim() : '' };
      if ('email' in asked) asked = { ...asked, email: typeof asked.email === 'string' && asked.email.length <= 200 && signsIn(asked.email.trim()) ? asked.email.trim().toLowerCase() : '' };
      const code = randomBytes(32).toString('base64url');
      return sessionHost(pool, session, PEOPLE_TURN).transact(async value => {
        const { invitation, endsAt, ...said } = JSON.parse((await value('SELECT installation.change_people($1, $2, $3, $4::jsonb, $5)', [site, actor, usable(operationId) ?? '', JSON.stringify(asked), hashed(code)]))!);
        return invitation ? { ...said, link: { code, endsAt } } : said;
      });
    },
  };
}
const storable = (value: unknown): boolean => value === null || typeof value === 'boolean' || Number.isSafeInteger(value) || usable(value) !== null || Array.isArray(value) && value.length <= 10 && value.every(v => usable(v) !== null);

/** Where every sign-in needs an authenticator. `wrong` limits guesses at the code of someone who has one. */
export interface Strict { secret: string; wrong: ReturnType<typeof tries> }

/** What a link that works once is for, or null for one that doesn’t work. It asks nothing about who is asking, because having the link is the proof. */
export async function readLink(accounts: Pool, given: unknown, strict?: Strict): Promise<object | null> {
  const { code } = Object(given) as { code?: unknown };
  if (typeof code !== 'string' || !CODE.test(code)) return null;
  const proof = hashed(code), said = (await accounts.query('SELECT installation.read_invitation($1) AS said', [proof])).rows[0].said;
  if (!said) return null;
  const { person, ...shown } = said;
  const second = !strict ? {} : { authenticator: await needsSetup(accounts, await personFor(accounts, said)) ? await newSetup(strict.secret, proof) : 'yours' };
  return { ...shown, kind: person ? 'link' : 'invitation', ...second };
}
const personFor = async (db: Pool | PoolClient, held: { person: string | null; email: string }) =>
  held.person ?? (await db.query('SELECT id FROM "user" WHERE email = $1', [held.email])).rows[0]?.id as string | undefined;
/**
 * Spends it: the account, its password, any new authenticator, what it gives and the spent link are stored together or not
 * at all. Then they sign in as usual. No link replaces an authenticator that someone has: they enter its code.
 */
export async function useLink(accounts: Pool, secret: string, given: unknown, strict?: Strict): Promise<'joined' | 'code' | 'password' | 'authenticator' | 'wait'> {
  const { code, password, setup, authenticator } = Object(given) as { [key: string]: unknown };
  if (!isPassword(password)) return 'password'; // Before the code, so that a slip here doesn’t spend it.
  if (typeof code !== 'string' || !CODE.test(code)) return 'code';
  const proof = hashed(code);
  return transaction(accounts, async client => {
    const held = (await client.query('SELECT installation.read_invitation($1, true) AS said', [proof])).rows[0].said as { person: string | null; name: string; email: string } | null;
    if (!held) return 'code';
    const one = within(client), known = await personFor(client, held);
    let enrol: Awaited<ReturnType<typeof enrolment>> = null;
    // Before anything is stored, because what this returns is committed.
    if (strict && await needsSetup(client, known)) {
      if (!(enrol = await enrolment(await setupKey(strict.secret, proof, setup), authenticator))) return 'authenticator';
    } else if (strict) {
      if (!strict.wrong.take(known!)) return 'wait';
      if (!await consumeAuthenticator(client, strict.secret, known!, authenticator)) return 'authenticator';
    }
    // Someone who was here before is the same person, with what they wrote.
    if (known) await setPassword(one, secret, known, password);
    const actor = known ?? await addPerson(one, secret, { name: held.name, email: held.email, password });
    await enrol?.(client, secret, actor);
    await client.query('SELECT installation.finish_invitation($1, $2)', [proof, actor]);
    if (known) strict?.wrong.clear(known);
    return 'joined';
  });
}
