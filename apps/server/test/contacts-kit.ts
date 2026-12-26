import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { actions, contactTool } from '../../../internal/plugin/contact-contract.mts';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { contacts, type Access, type DirectoryScope, type Review } from '../src/contacts.ts';
import { contactsMcp } from '../src/contacts-mcp.ts';

export const files = new Map(['plugin.json','guides/use.md','guides/build.md'].map(p =>
  [p, readFileSync(new URL('../../../plugins/contacts/' + p, import.meta.url))]));
export const scope: DirectoryScope = { installation: 'example', site: 'north', stage: 'test', instance: 'directory',
  digest: validatePlugins([files])[0]!.digest };
export function fixture(db: DatabaseSync, directory = scope) {
  const operations = new Set([...actions.map(contactTool), 'contacts_directory_read_tags_v1', 'contacts_directory_read_history_v1']);
  const reviews = new Map<string, Review>();
  const access: Access = { ...directory, actor: 'operator', operations, enabled: true, expires: Date.now() + 600000,
    visible: () => true, sourceVisible: () => true, review: id => reviews.get(id) ?? null };
  const service = contacts(db, directory, files, () => access);
  const rpc = contactsMcp(service);
  async function send(method: string, params: object = {}) {
    const response = await rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
    return JSON.parse(response!).result;
  }
  function review(ref: string, action: 'link' | 'detach', expected: number, contactRevision = 1): Review {
    return { directory, contactRevision, actor: access.actor, reviewer: 'other', evidence: 'proof', expires: access.expires,
      source: 'bookings', instance: 'tours', record: 'one', slot: 'guest', ref, action, expected };
  }
  return { service, access, operations, reviews, review, rpc, send,
    call: async (name: string, args: object) => (await send('tools/call', { name, arguments: args })).structuredContent };
}
