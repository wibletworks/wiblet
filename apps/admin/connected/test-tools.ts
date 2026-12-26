// What the installation says is there for this person on Test beside the drafts: the Forms view.
// It only decides what is listed. The server checks the session, the scope and the grant again at every request.

export interface TestTools { forms: string | null }
export const NO_TOOLS: TestTools = { forms: null };

const plain = (x: unknown): x is { [key: string]: unknown } => !!x && typeof x === 'object' && !Array.isArray(x);
const only = (x: unknown, keys: string): x is { [key: string]: unknown } => plain(x) && Object.keys(x).sort().join() === keys;
const isRevision = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);

/** What isn’t as agreed isn’t there. Nothing is there for somebody else. */
export function testTools(x: unknown, actor: string): TestTools {
  if (!plain(x) || x.v !== 1 || !actor || x.actor !== actor || Object.keys(x).some(k => !['v', 'actor', 'forms'].includes(k))) return NO_TOOLS;
  return { forms: only(x.forms, 'revision') && isRevision(x.forms.revision) ? x.forms.revision : null };
}
