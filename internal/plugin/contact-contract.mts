// Contract 1 cannot express authenticated creation or reviewed associations. These are host bindings.
export const inputs = {
  list: ['query', 'state', 'offset'], read: ['ref'], create: ['request', 'name'],
  edit: ['request', 'ref', 'revision', 'name'], tags: ['request', 'ref', 'revision', 'tags'],
  archive: ['request', 'ref', 'revision'], link: ['request', 'ref', 'review'], detach: ['request', 'ref', 'review'],
} as const;
export type Action = keyof typeof inputs;
export const actions = Object.keys(inputs) as Action[];
export const contactTool = (action: Action) => 'contacts_directory_' + action + '_v1';

export interface Participant { source: string; instance: string; record: string; slot: string }
export interface Person { ref: string; name: string; state: string; revision: number }
export interface Detail extends Person {
  tags?: string; tagRevision?: number;
  history?: (Participant & { action: string })[];
}
export type Result = { status: 'ok'; rows: Person[]; more: boolean } | { status: 'ok'; person: Detail } |
  { status: 'saved'; ref: string } | { status: 'invalid' | 'not-applied' | 'unavailable' | 'stale' | 'mismatch' };
