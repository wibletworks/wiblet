import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { TestContext } from 'node:test';
import { inventory, resourceInventory, type ResourceScope } from '../../../internal/operations/registration.mts';
import { contactInbox } from '../src/contact-inbox.ts';
import { reviewBindings, reviewControls } from '../src/contact-obligations.ts';
import { composeOperations, operationTools } from '../src/mcp/dispatch.ts';
import { files, fixture, scope } from './contacts-kit.ts';

export function joined(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(),'joined-inbox-'));
  const file = join(root,'test.sqlite');
  let db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(root,{ recursive: true }); });
  const target = { installation: scope.installation, site: scope.site, workspace: 'main', stage: 'test' as const };
  const source = { ...target, source: 'bookings', instance: 'tours', digest: 'a'.repeat(64) };
  const p = { ...target, agent: 'operator', sponsor: 'owner', client: 'test', grant: 'reviewer' };
  const resource: ResourceScope = { ...p, destination: 'test', resource: 'contact-review', restrictions: 'c'.repeat(64),
    source: { kind: 'plugin', binding: source.instance, packageDigest: source.digest } };
  const all = [...reviewBindings,...reviewControls];
  const registry = resourceInventory(all);
  const expires = Date.now()+120_000;
  const state = { enabled: true, manage: true, visible: true, claim: true };
  const directory = fixture(db);
  const connect = () => contactInbox(db,source,scope,files,{
    activation: () => ({ rule: 'contacts', version: 1, owner: p.sponsor, grant: 'review', recipient: p.agent }),
    directory: () => state.enabled ? directory.access : null,
    visible: () => state.visible, manage: () => state.manage,
    access: () => ({ grant: p.grant, client: p.client, expires, scope: resource,
      saved: registry.review(resource,'granular',inventory(all).descriptors.filter(d => state.claim || !d.id.endsWith('.claim')),expires) }),
  });
  let service = connect();
  function record(sequence = 1, slot = 'guest') {
    db.exec('BEGIN IMMEDIATE');
    try {
      service.record({ event: 'event' + sequence, record: 'one', slot, generation: sequence });
      db.exec('COMMIT');
    } finally { if (db.isTransaction) db.exec('ROLLBACK'); }
  }
  async function rpc(action?: string, args: Record<string,unknown> = {}) {
    const tools = operationTools(composeOperations(service.operations,[]),async () => p);
    const api = (await tools.resolve({ creatorId: p.sponsor, grantId: p.grant, clientId: p.client }))!;
    if (!action) return (await tools.list(api)).map(t => t.name);
    return (await tools.call(api,'core_contact_review_' + action + '_v1',args)).structuredContent;
  }
  return { state, directory, record, rpc, contacts: () => service.directoryFor(p),
    call: (action: Parameters<typeof service.call>[1], args: object = {}) => service.call(p,action,args),
    restart() { db.close(); db = new DatabaseSync(file); service = connect(); },
    forgetReceipt(request: string) {
      return db.prepare('DELETE FROM contacts_requests WHERE request=?').run(request).changes;
    },
    count: () => db.prepare('SELECT count(*) n FROM contacts_history').get()?.n };
}
