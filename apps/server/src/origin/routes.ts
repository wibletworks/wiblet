import type { Pool } from 'pg';
import type { Session } from '../identity.ts';
import type { Origins } from './origin.ts';
import { lately } from './password.ts';
import type { Ask, State } from './state.ts';
import { others } from './words.ts';

// The two addresses that the first launch and Settings, Source, ask. Every answer is the whole state. Anyone but an owner gets null, and nothing they send is looked at.

const WORDS: { [does in Ask['do']]: string[] } = { back: [], new: ['name'], folder: ['folder'], example: [], connect: ['address'], trust: ['server'], forget: ['server'], 'make-key': ['address', 'name'], 'add-key': ['address', 'name', 'key', 'passphrase'], 'use-key': ['address', 'id'], 'remove-key': ['id'], fetch: ['address', 'branch'], look: [], 'bring-in': ['mark'], password: ['password'] };
/** Only what each needs, and only words. */
function asked(sent: unknown): Ask | null {
  const all = Object(sent) as { [name: string]: unknown }, does = all.do; if (typeof does !== 'string' || !Object.hasOwn(WORDS, does)) return null;
  const words = WORDS[does as Ask['do']]; if (!words.every(w => typeof all[w] === 'string')) return null;
  if (does === 'trust' && !(Array.isArray(all.fingerprints) && all.fingerprints.length <= 10 && all.fingerprints.every(f => typeof f === 'string'))) return null;
  return { do: does, ...Object.fromEntries(words.map(w => [w, all[w]])), ...(does === 'trust' ? { fingerprints: all.fingerprints } : {}), ...(does === 'fetch' && typeof all.folder === 'string' ? { folder: all.folder } : {}) } as Ask;
}
export function sourceRoutes(origins: Origins, accounts: Pool) {
  const password = lately(accounts);
  return async (session: Pick<Session, 'id' | 'actor'>, sent?: unknown): Promise<State | null | 'unreadable'> => {
    const who = { actor: session.actor, sure: false };
    if (sent === undefined) return origins.read(who);
    const what = asked(sent); if (!what) return 'unreadable';
    if (what.do !== 'password') return origins.ask(what, { ...who, sure: await password.is(session) });
    const now = await origins.read(who); if (!now) return null;
    const { trouble: _, ...rest } = now, said = await password.give(session, what.password);
    return said === 'ok' ? rest : { ...rest, trouble: said === 'wait' ? others.wait : others.password };
  };
}
