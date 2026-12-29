import type { ContentProblem } from 'wiblet/content'

export type ProblemCode = 'invalid' | 'not_found' | 'changed_since' | 'website_off' | 'website_refused' | 'signed_out' | 'too_many' | 'not_allowed'

/** Something the person or the agent can act on. Any other error is a fault in Wiblet. */
export class Problem extends Error {
  readonly code: ProblemCode
  readonly problems: ContentProblem[] | undefined
  constructor(code: ProblemCode, message: string, problems?: ContentProblem[]) {
    super(message)
    this.code = code
    this.problems = problems
  }
}
