import type { ContentProblem } from 'wiblet/content'
import type { Operations } from '../src/operations.ts'
import type { AgentRow, Level } from '../src/access.ts'
import type { Asking } from '../src/oauth.ts'
import type { Me } from '../src/people.ts'

export type Answer<Name extends keyof Operations> = Awaited<ReturnType<Operations[Name]['run']>>
export type Input<Name extends keyof Operations> = Parameters<Operations[Name]['run']>[1]

export class ApiError extends Error {
  code: string
  problems: ContentProblem[]
  constructor(code: string, message: string, problems: ContentProblem[] = []) {
    super(message)
    this.code = code
    this.problems = problems
  }
}

/** Whether people sign in here and how, and who this is. */
export interface Session {
  signIn: boolean
  passwords: boolean
  /** The admin is on a server, and not on this person's computer. */
  onServer?: true
  /** The admin is someone's own, with its website on the same computer. */
  onlyHere?: true
  /** Nobody has made the first account there. */
  nobodyYet?: true
  /** What people call the other place they have an account, such as Authentik. */
  provider?: string
  /** They're back from there, and an account here already has this address. They have to show that it's theirs. */
  same?: string
  me?: Me & { connected: boolean }
  /** Why signing in there didn't work, said once. */
  problem?: string
}
/** The website's front page, as any visitor gets it. Nothing is in it until there is one. */
export const frontPage = () => ask<{ name?: string; url?: string; html?: string }>('/api/front')
/** Runs when the admin says that nobody is signed in on this screen. */
export const signedOut: { heard?: () => void } = {}

async function ask<T>(path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new ApiError('admin_off', 'The admin isn’t answering. Check that it’s still running, and that you’re online.')
  }
  const answer = await response.json().catch(() => ({}))
  if (answer.code === 'signed_out' && !/\/(sign_in|join_up)$/.test(path)) signedOut.heard?.()
  if (!response.ok) throw new ApiError(answer.code ?? 'fault', answer.message ?? 'Something went wrong.', answer.problems)
  return answer
}

export const call = <Name extends keyof Operations>(name: Name, input: Input<Name>) => ask<Answer<Name>>(`/api/${name}`, input)
interface Doors { start: Session; sign_in: Session; sign_out: object; join: Session; elsewhere: { url: string }; join_up: Session; guest: { url: string }; link: { name: string; for: 'join' | 'password' | 'first' } }
/** Signing in and out, which works for someone who isn't signed in. */
export const door = <Name extends keyof Doors>(name: Name, given: object = {}) => ask<Doors[Name]>(`/api/${name}`, given)
export const whoAmI = () => ask<Session>('/api/me')
export interface SignInSettings { passwords: boolean; back: string; provider?: { name: string; issuer: string; clientId: string; everyone: boolean } }
export const signInSettings = (change?: object) => ask<SignInSettings>('/api/sign_in_settings', change)
export interface AgentList { url: string; agents: AgentRow[]; tools: { name: string; title: string; level: Level; plugin?: string }[]; /** One that was just made. */ token?: string }
/** What's connected over MCP, after a change if there is one. */
export const agents = (change?: object) => ask<AgentList>('/api/agents', change)
export type { Asking }
/** What the agent at this address asks for, or the answer to it. */
export const approve = <T = Asking>(answer: object) => ask<T>(location.pathname, answer)
