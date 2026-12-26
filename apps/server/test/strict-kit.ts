import { createOTP } from '@better-auth/utils/otp';
import { base32 } from '@better-auth/utils/base32';
import { randomBytes } from 'node:crypto';
import { enrolment } from '../src/authenticator.ts';
import { adminPool, identityPool } from '../src/database.ts';
import { transaction, type Installation } from '../src/installation.ts';
import { prepareRegistration } from '../src/mcp/prepare-registration.ts';
import type { Running } from './installation-kit.ts';

/** The code an authenticator shows now. It waits out the end of a step, so that a slow request isn't a wrong code. */
export async function codeFor(key: string): Promise<string> {
  const left = 30_000 - Date.now() % 30_000;
  if (left < 6000) await new Promise(r => setTimeout(r, left + 50));
  return createOTP(base32.decode(key)).totp();
}
/** Six digits that aren't the code of this step or either one beside it. */
export async function wrongCode(key: string): Promise<string> {
  const otp = createOTP(base32.decode(key));
  for (let n = 0; ; n++) { const code = String(n).padStart(6, '0'); if (!await otp.verify(code, { window: 1 })) return code; }
}
/** A code counts once. This lets a test use the same step again, where waiting for the next would take half a minute. */
export const nextStep = (on: Pick<Running, 'admin'>, email: string) => on.admin.query('UPDATE identity.wiblet_authenticator a SET spent = 0 FROM identity."user" u WHERE u.id = a.actor AND u.email = $1', [email]);

/** Turns strict sign-in on as the operator's own setup does, with a verified authenticator for everyone there is. Gives their keys. Stop the server first. */
export async function makeStrict(state: Installation): Promise<{ [email: string]: string }> {
  const writer = adminPool(state.database), identity = identityPool(state.database), keys: { [email: string]: string } = {};
  try {
    const [{ id }] = (await writer.query('SELECT id::text FROM installation.installation')).rows;
    const setup = prepareRegistration({ writer, identity }, { installation: id, workspace: 'main', site: 'ninefold-yard', stage: 'test' },
      { origin: 'https://management.example.test', callback: 'http://localhost/callback', clientId: 'synthetic' }, state.secret);
    await setup.prepareEnrolment();
    for (const { id: actor, email } of (await identity.query('SELECT id, email FROM "user"')).rows) {
      const key = keys[email] = base32.encode(randomBytes(20)), store = await enrolment(key, await codeFor(key));
      await transaction(identity, client => store!(client, state.secret, actor));
    }
    await setup.migrate();
    return keys;
  } finally { await Promise.all([writer.end(), identity.end()]); }
}
