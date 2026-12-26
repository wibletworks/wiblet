import { createHash, randomBytes } from 'node:crypto';
import { base32 } from '@better-auth/utils/base32';
import { verifyPassword } from 'better-auth/crypto';
import type { Pool, PoolClient } from 'pg';
import { enrolment, newSetup, setupKey } from './authenticator.ts';
import { adminPool, type DatabaseSettings } from './database.ts';
import { setPassword, within } from './identity.ts';
import { Stop, transaction } from './installation.ts';

// A way back in for someone who lost their authenticator. Whoever runs the installation begins it at its terminal, and the
// person finishes it with their own password. authenticator-recovery.sql has what is stored and why nobody else can begin.

/** 120 random bits, so guessing one is hopeless. */
const newCode = () => base32.encode(randomBytes(15));
const hashed = (code: string) => createHash('sha256').update(code).digest('hex');
/** The hash of a code as someone typed it: in any case, with or without the hyphens. Null for what can’t be one. */
function proofOf(typed: unknown): string | null {
  const code = typeof typed === 'string' && typed.length <= 60 ? typed.toUpperCase().replace(/[\s-]/g, '').replace(/0/g, 'O').replace(/1/g, 'I') : '';
  return /^[A-Z2-7]{24}$/.test(code) ? hashed(code) : null;
}

/** The terminal of whoever runs it. */
export interface Terminal { interactive: boolean; ask(question: string): Promise<string>; say(text: string): void }

/** For the operator’s terminal and nowhere else. It asks them to say that they checked who is asking, and prints a code that works once. */
export async function beginRecovery(database: DatabaseSettings, email: string, terminal: Terminal): Promise<void> {
  // Not from a script or into a file: someone has to have checked, and the code is for one pair of eyes.
  if (!terminal.interactive) throw new Stop('Run this yourself in a terminal, not from a script or with its output going elsewhere. Nothing was changed.');
  const admin = adminPool(database);
  try {
    const who = (await admin.query('SELECT installation.who_recovers($1) AS who', [email])).rows[0].who as { name: string; email: string } | null;
    if (!who) throw new Stop('Nobody with access signs in here with that email address and an authenticator. Nothing was changed.');
    terminal.say(`This lets ${who.name.replace(/\p{C}/gu, '')} (${who.email}) set up a new authenticator with their own password.\n`
      + 'First check that they are asking. Meet them or call them on a number you already had. A message alone isn’t enough.');
    if ((await terminal.ask('If you checked, type their email address: ')).trim().toLowerCase() !== who.email.toLowerCase()) throw new Stop('That isn’t the address. Nothing was changed.');
    const code = newCode(), until = (await admin.query('SELECT installation.begin_recovery($1, $2) AS until', [who.email, hashed(code)])).rows[0].until;
    if (!until) throw new Stop('Their access changed meanwhile. Nothing was changed.');
    terminal.say(`\n${code.replace(/.{4}(?=.)/g, '$&-')}\n\nTell only them. It works once, for 15 minutes, and replaces any earlier code. On the sign-in page they choose “Lost your authenticator?”.\nUntil they finish, nothing changes for them. Then they are signed out everywhere, and agents they connected as an owner have to be connected again.`);
  } finally { await admin.end(); }
}

/** Who may go on: whoever has the code and that person’s password. Anything else is one answer, and names nobody. */
async function proven(client: PoolClient, proof: string, email: unknown, password: unknown): Promise<string | null> {
  const person = (await client.query('SELECT installation.hold_recovery($1) AS person', [proof])).rows[0].person as string | null;
  if (!person) return null;
  const { mail, kept } = (await client.query(`SELECT lower(u.email) AS mail, a.password AS kept FROM "user" u JOIN account a ON a."userId" = u.id AND a."providerId" = 'credential' WHERE u.id = $1`, [person])).rows[0];
  if (typeof email === 'string' && email.trim().toLowerCase() === mail && typeof password === 'string' && password.length <= 128 && await verifyPassword({ hash: kept, password })) return person;
  await client.query('SELECT installation.miss_recovery($1)', [proof]); // What this leads to is committed.
  return null;
}
/**
 * True while an address asks no more than ten times in ten seconds. Ask it first, so that a flood costs no database or password
 * work. It counts addresses and never people, so nobody can be locked out by name, and it opens again by itself.
 */
export function unhurried(most = 10, ms = 10_000): (address: string) => boolean {
  const seen = new Map<string, number>();
  let since = 0;
  return address => {
    const now = Date.now(), n = (now - since < ms ? seen.get(address) ?? 0 : 0) + 1;
    if (now - since >= ms) { since = now; seen.clear(); }
    seen.set(address, n);
    return n <= most;
  };
}
const sealedTo = (proof: string) => `recovery ${proof}`;

/** A new key, for whoever has both. Each reading makes another. Nothing is stored but a wrong try. */
export async function readRecovery(accounts: Pool, secret: string, given: unknown): Promise<{ key: string; setup: string } | 'refused'> {
  const { email, password, code } = Object(given) as { [key: string]: unknown }, proof = proofOf(code);
  if (!proof) return 'refused';
  return transaction(accounts, async client => await proven(client, proof, email, password) ? newSetup(secret, sealedTo(proof)) : 'refused');
}
/**
 * Replaces the authenticator, or changes nothing. The new one, the spent code, and the end of their sessions, links and
 * owner's keys are stored together. Then they sign in as usual, with the next code.
 */
export async function useRecovery(accounts: Pool, secret: string, given: unknown): Promise<'recovered' | 'refused' | 'authenticator'> {
  const { email, password, code, setup, authenticator } = Object(given) as { [key: string]: unknown }, proof = proofOf(code);
  if (!proof) return 'refused';
  return transaction(accounts, async client => {
    const person = await proven(client, proof, email, password);
    if (!person) return 'refused';
    const enrol = await enrolment(await setupKey(secret, sealedTo(proof), setup), authenticator);
    if (!enrol) { await client.query('SELECT installation.miss_recovery($1)', [proof]); return 'authenticator'; }
    await client.query('SELECT installation.finish_recovery($1, $2)', [proof, person]);
    // The same password, stored anew. A sign-in under way with the old authenticator compares what is stored, so it ends too.
    await setPassword(within(client), secret, person, password as string);
    await client.query('DELETE FROM wiblet_authenticator WHERE actor = $1', [person]);
    await enrol(client, secret, person);
    return 'recovered';
  });
}
