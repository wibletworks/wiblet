import { createHash } from 'node:crypto';
import { catalogue, withInputSchema, type Binding } from '../../../../internal/operations/catalogue.mts';
import type { agentDrafts } from '../agents.ts';
import { draftTools } from './handler.ts';

// These exact paths remain the only HTTP draft selectors. A tool supplied by a
// module cannot add a route here or make an existing key a dynamic grant.
const routes = [
  ['core.site.read', '/api/agent/site', 'readSite', 'site', 'read'],
  ['core.entries.find', '/api/agent/entries', 'find', 'collection', 'read'],
  ['core.entry.read', '/api/agent/entry', 'readEntry', 'draft', 'read'],
  ['core.schema.read', '/api/agent/schema', 'readSchema', 'draft', 'read'],
  ['core.entry.set_field', '/api/agent/draft/set-field', 'setField', 'draft', 'draft'],
  ['core.entry.save', '/api/agent/draft/save', 'saveFields', 'draft', 'draft'],
  ['core.entry.create', '/api/agent/entries/create', 'create', 'collection', 'draft'],
] as const satisfies readonly [string, string, keyof ReturnType<typeof agentDrafts>, Binding['target'], Binding['kind']][];
const tools = draftTools();
const paths = new Map<string, typeof routes[number][2]>();
export const draftDescriptors = catalogue(routes.map(([id, path, action, target, kind]) => {
  const tool = tools.find(t => t.name === id.replaceAll('.', '_') + '_v1');
  if (!tool || paths.has(path)) throw Error('Draft route mismatch');
  paths.set(path, action);
  const read = kind === 'read';
  const revision = createHash('sha256').update(JSON.stringify([id, path, action, 1])).digest('hex');
  return withInputSchema({
    id, owner: 'core', major: 1, revision, kind, target, purpose: tool.description,
    input: tool.name, output: action, errors: 'draft-v1', checks: ['agent', 'sponsor', 'site', 'reach'],
    preconditions: read ? [] : ['operationId'], retry: read ? 'read' : 'same-key',
    retention: read ? 'none' : 'draft-history', jobs: 'none', preview: null,
    verify: read ? id : 'core.entry.read', reverse: null, guide: 'apps/server/src/mcp/README.md',
  }, tool.inputSchema);
}));
if (tools.length !== paths.size || tools.some(t => !draftDescriptors.some(d => d.name === t.name)))
  throw Error('Draft tool inventory mismatch');

export function draftAction(path: string) {
  return paths.get(path);
}

// The same fixed descriptors select an action on both transports.
export function draftName(action:typeof routes[number][2]) {
  return draftDescriptors.find(d=>d.output===action)!.name;
}
export function draftByName(name:string) {
  return routes.find(([id])=>id.replaceAll('.','_')+'_v1'===name)?.[2];
}
