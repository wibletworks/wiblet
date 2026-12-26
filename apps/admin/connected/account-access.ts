import type { Connection } from './connection.ts';

/** One place someone is signed in. `agent` is what that browser said it was. */
export interface SignedIn { current: boolean; at: string; until: string; agent: string }
export interface AccountAccess {
  /** Newest first, and whether a new password needs a code from their authenticator. Rejects when we can’t tell. */
  read(): Promise<{ sessions: SignedIn[]; authenticator: boolean }>;
  /** The rest ask once. After `unknown` it may have been done, and asking again is safe. */
  rename(name: string): Promise<{ status: 'saved'; name: string } | { status: 'name' | 'unknown' }>;
  /** `authenticator`: it needs a code, or another one. `current`: that isn’t the password they have now. `wait`: too many wrong ones. */
  changePassword(current: string, password: string, authenticator?: string): Promise<'saved' | 'current' | 'authenticator' | 'password' | 'wait' | 'unknown'>;
  signOutOthers(): Promise<'saved' | 'unknown'>;
}

const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTime = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isSession = (v: unknown): v is SignedIn => plain(v) && typeof v.current === 'boolean' && isTime(v.at) && isTime(v.until) && typeof v.agent === 'string';

export function accountAccess(link: Pick<Connection, 'request'>): AccountAccess {
  /** What was refused comes as a status. Anything else is no clear answer. */
  const ask = async (what: string, body: object): Promise<{ [k: string]: unknown } | number> => {
    try { const v = await link.request(`/api/account/${what}`, body); return plain(v) && v.status === 'saved' ? v : 0; } catch (error) { return Number((error as { status?: unknown })?.status) || 0; }
  };
  return {
    async read() {
      const v = await link.request('/api/account');
      if (!plain(v) || !Array.isArray(v.sessions) || !v.sessions.every(isSession) || ![undefined, true].includes(v.authenticator as undefined)) throw new Error('Unexpected account answer');
      return { sessions: v.sessions, authenticator: v.authenticator === true };
    },
    async rename(name) { const v = await ask('name', { name }); return typeof v === 'object' && typeof v.name === 'string' ? { status: 'saved', name: v.name } : { status: v === 422 ? 'name' : 'unknown' }; },
    async changePassword(current, password, authenticator) { const v = await ask('password', { current, password, ...(authenticator ? { authenticator } : {}) }); return typeof v === 'object' ? 'saved' : v === 403 ? 'current' : v === 409 ? 'authenticator' : v === 422 ? 'password' : v === 429 ? 'wait' : 'unknown'; },
    async signOutOthers() { return typeof await ask('sign-out-others', {}) === 'object' ? 'saved' : 'unknown'; },
  };
}

const first = (text: string, names: [RegExp, string][]) => names.find(([is]) => is.test(text))?.[1];
/** A browser and its computer in words, from what it said about itself. Good enough to recognise one’s own, and no proof of anything. */
export function deviceOf(agent: string): string {
  const browser = first(agent, [[/Edg(e|A|iOS)?\//, 'Edge'], [/OPR\//, 'Opera'], [/Firefox\/|FxiOS\//, 'Firefox'], [/Chrome\/|CriOS\//, 'Chrome'], [/Safari\//, 'Safari']]);
  const on = first(agent, [[/iPhone/, 'an iPhone'], [/iPad/, 'an iPad'], [/Android/, 'an Android device'], [/Macintosh|Mac OS X/, 'a Mac'], [/Windows/, 'a Windows computer'], [/CrOS/, 'a Chromebook'], [/Linux/, 'a Linux computer']]);
  return browser || on ? `${browser ?? 'A browser'}${on ? ` on ${on}` : ''}` : 'A browser we don’t know';
}
