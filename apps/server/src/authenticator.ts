import { randomBytes } from 'node:crypto';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import type { Pool, PoolClient } from 'pg';

// Keep the key outside Better Auth's user and session responses. A missing key for an enrolled person must refuse.
export const enrolmentSchema = `
  ALTER TABLE identity."user" ADD COLUMN IF NOT EXISTS wiblet_totp boolean NOT NULL DEFAULT false;
  CREATE TABLE IF NOT EXISTS identity.wiblet_authenticator (
    actor text PRIMARY KEY REFERENCES identity."user"(id),
    sealed text NOT NULL,
    spent bigint NOT NULL CHECK (spent >= 0)
  );
  ALTER TABLE identity.session ADD COLUMN IF NOT EXISTS wiblet_mfa boolean;`;

export const authenticatorSchema = `
  LOCK TABLE identity."user", identity.session, identity.wiblet_authenticator IN SHARE ROW EXCLUSIVE MODE;
  DO $migration$
  BEGIN
    IF EXISTS (SELECT FROM identity."user" u LEFT JOIN identity.wiblet_authenticator a ON a.actor=u.id
      WHERE u.wiblet_totp IS NOT TRUE OR a.actor IS NULL) THEN
      RAISE EXCEPTION 'Management requires a separately verified enrolment for every existing account';
    END IF;
    IF to_regclass('identity.wiblet_strict_sessions') IS NULL THEN
      DELETE FROM identity.session;
      CREATE TABLE identity.wiblet_strict_sessions (singleton boolean PRIMARY KEY CHECK (singleton));
      INSERT INTO identity.wiblet_strict_sessions VALUES (true);
    END IF;
    IF NOT EXISTS (SELECT FROM identity.wiblet_strict_sessions WHERE singleton) THEN
      RAISE EXCEPTION 'Missing strict session marker';
    END IF;
  END
  $migration$`;

/** One current 30-second step, with no grace window. A check straddling the boundary waits for the next code. */
async function stepOf(seed: unknown, code: unknown) {
  if (typeof seed !== 'string' || !/^[A-Z2-7]{32}$/.test(seed) || typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const step = Math.floor(Date.now() / 30_000);
  const valid = await createOTP(base32.decode(seed)).verify(code, { window: 0 });
  return valid && step === Math.floor(Date.now() / 30_000) ? step : null;
}

/**
 * A new key for whoever reads a link, sealed to that link. Each reading makes another, so whoever made the link and looked
 * first has never seen the one that is enrolled. Nothing is stored until a first code proves that it was added.
 */
export async function newSetup(secret: string, link: string): Promise<{ key: string; setup: string }> {
  const key = base32.encode(randomBytes(20));
  return { key, setup: await symmetricEncrypt({ key: secret, data: JSON.stringify({ link, seed: key }) }) };
}
/** The key in it, or null for anything this server didn't seal to this link. */
export async function setupKey(secret: string, link: string, setup: unknown): Promise<unknown> {
  if (typeof setup !== 'string' || setup.length > 1000) return null;
  const held = await symmetricDecrypt({ key: secret, data: setup }).then(JSON.parse).catch(() => null);
  return held?.link === link ? held.seed : null;
}

/** Whether someone has to set one up. Half a record is no reason to replace it: that person has one, and it refuses. */
export async function needsSetup(db: Pool | PoolClient, actor: string | undefined): Promise<boolean> {
  return actor === undefined || (await db.query(`SELECT FROM "user" u WHERE u.id = $1 AND u.wiblet_totp IS FALSE
    AND NOT EXISTS (SELECT FROM wiblet_authenticator a WHERE a.actor = u.id)`, [actor])).rowCount === 1;
}

/** Verify before creating a person. Store the factor in the transaction that closes the owner claim. */
export async function enrolment(seed: unknown, code: unknown) {
  const step = await stepOf(seed, code);
  if (step === null) return null;
  return async (client: PoolClient, key: string, actor: string) => {
    const sealed = await symmetricEncrypt({ key, data: JSON.stringify({ actor, seed }) });
    await client.query('INSERT INTO wiblet_authenticator(actor, sealed, spent) VALUES ($1,$2,$3)', [actor, sealed, step]);
    if ((await client.query('UPDATE "user" SET wiblet_totp = true WHERE id = $1', [actor])).rowCount !== 1) throw new Error('Authenticator enrolment failed');
  };
}

/** Called after the password check, before session creation or while holding the session for a password change. */
export async function consumeAuthenticator(db: Pool | PoolClient, key: string, actor: string, code: unknown): Promise<boolean> {
  const [row] = (await db.query(`SELECT u.wiblet_totp, a.sealed FROM "user" u
    LEFT JOIN wiblet_authenticator a ON a.actor = u.id WHERE u.id = $1`, [actor])).rows;
  if (row?.wiblet_totp !== true || typeof row.sealed !== 'string') return false;
  const value = JSON.parse(await symmetricDecrypt({ key, data: row.sealed }));
  if (value.actor !== actor) return false;
  const step = await stepOf(value.seed, code);
  if (step === null) return false;
  // One winner across simultaneous requests, including a sign-in racing a password change.
  return (await db.query(`UPDATE wiblet_authenticator SET spent = $3
    WHERE actor = $1 AND sealed = $2 AND spent < $3 AND floor(extract(epoch FROM clock_timestamp()) / 30)::bigint = $3`,
  [actor, row.sealed, step])).rowCount === 1;
}
