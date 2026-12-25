import { LIMITS, type Fetched, type Question } from './fetch.ts';
import type { Asking, KeySaid } from './keys.ts';
import type { MakeAsked, MakeSaid } from './make.ts';
import { askProgram, NobodyThere, type Program } from './wire.ts';

// What each of the three programs is asked and answers, and how long and how large that may be. Whoever asks goes through here, so nobody can leave one of them out.

export interface Talk { fetch: { asked: Question; says: Fetched }; keys: { asked: Asking; says: KeySaid }; make: { asked: MakeAsked; says: MakeSaid } }
/** `fetch` ends by itself at its own limits and says so. These are a little wider, so that what it says still arrives. */
export const BOUNDS: { readonly [name in Program]: { readonly seconds: number; readonly most: number } } = {
  fetch: { seconds: LIMITS.seconds + 30, most: LIMITS.answer }, keys: { seconds: 60, most: 1_000_000 }, make: { seconds: 75, most: 1_000_000 },
};
export interface Answered<T> { said: T; bytes: Buffer[]; /** Ends whatever it still holds, such as a key that was lent. */ close(): void }
/** Asks one of them. Null if nobody is there or nothing sensible came, as after too long at a socket. With Node it can still say `failed` then. */
export async function askOf<P extends Program>(program: P, asked: Talk[P]['asked'], { bytes = [], env = {}, signal }: { bytes?: Buffer[]; env?: { [name: string]: string }; signal?: AbortSignal | undefined } = {}): Promise<Answered<Talk[P]['says']> | null> {
  let line; try { line = await askProgram(program, asked, bytes, { ...BOUNDS[program], env, signal }); } catch (error) { if (error instanceof NobodyThere) return null; throw error; }
  if (!line.answer) { line.close(); return null; }
  return { said: line.answer.said as Talk[P]['says'], bytes: line.answer.bytes, close: line.close };
}
