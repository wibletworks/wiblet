import type { ContentProblem } from 'wiblet/content'
import type { Operations } from '../src/operations.ts'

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

async function ask<T>(path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new ApiError('admin_off', 'The admin isn’t answering. Check that it’s still running in the terminal.')
  }
  const answer = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(answer.code ?? 'fault', answer.message ?? 'Something went wrong.', answer.problems)
  return answer
}

export const call = <Name extends keyof Operations>(name: Name, input: Input<Name>) => ask<Answer<Name>>(`/api/${name}`, input)
export interface Connection { url: string; key: string; tools: { title: string; goesLive: boolean }[] }
export const connection = () => ask<Connection>('/api/connection')
