// What the installation says is there for this person on Test beside the drafts: the Forms view and the page checks.
// It only decides what is listed. The server checks the session, the scope and the grant again at every request.
import type { FieldState } from './seo-opportunities.ts';

export interface SeoGrant {
  /** Changes with the session, the site, the grant or the served release, and never with a saved draft. */
  revision: string;
  installation: string;
  release: string;
  /** What this person may write now. The rest can only be read. */
  fields: { path: string; field: FieldState['field'] }[];
}
export interface TestTools { forms: string | null; seo: SeoGrant | null }
export const NO_TOOLS: TestTools = { forms: null, seo: null };

const plain = (x: unknown): x is { [key: string]: unknown } => !!x && typeof x === 'object' && !Array.isArray(x);
const only = (x: unknown, keys: string): x is { [key: string]: unknown } => plain(x) && Object.keys(x).sort().join() === keys;
const isRevision = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const isId = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(x);
/** The approved pages contract allows at most 200 records on such a site, each with two fields. */
const MOST = 400;

function seoOf(x: unknown): SeoGrant | null {
  if (!only(x, 'fields,installation,release,revision') || !isRevision(x.revision) || !isId(x.installation)
    || typeof x.release !== 'string' || !/^t-[1-9][0-9]{0,15}$/.test(x.release) || !Array.isArray(x.fields) || x.fields.length > MOST) return null;
  const fields: SeoGrant['fields'] = [];
  for (const f of x.fields) {
    if (!only(f, 'field,path') || typeof f.path !== 'string' || !f.path.startsWith('/') || f.path.length > 512 || f.field !== 'title' && f.field !== 'description') return null;
    fields.push({ path: f.path, field: f.field });
  }
  return { revision: x.revision, installation: x.installation, release: x.release, fields };
}

/** Each of the two by itself: one that isn’t as agreed isn’t there, and says nothing about the other. Nothing is there for somebody else. */
export function testTools(x: unknown, actor: string): TestTools {
  if (!plain(x) || x.v !== 1 || !actor || x.actor !== actor || Object.keys(x).some(k => !['v', 'actor', 'forms', 'seo'].includes(k))) return NO_TOOLS;
  return { forms: only(x.forms, 'revision') && isRevision(x.forms.revision) ? x.forms.revision : null, seo: seoOf(x.seo) };
}
