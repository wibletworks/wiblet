import type { DatabaseSync } from 'node:sqlite';
import { contactTool, type Participant } from '../../../internal/plugin/contact-contract.mts';
import { contacts, contactReceipt, type DirectoryScope, type Access } from './contacts.ts';
import { contactObligations, type ReviewPolicy } from './contact-obligations.ts';
import type { AuthenticatedPrincipal } from './mcp/dispatch.ts';

type Source = Parameters<typeof contactObligations>[1] & { source: string };
type Host = Omit<ReviewPolicy,'receipt'> & { directory(principal: AuthenticatedPrincipal): Access | null };
const partition = (d: DirectoryScope) => JSON.stringify([d.installation,d.site,d.stage,d.instance,d.digest]);
const key = (p: Participant) => JSON.stringify([p.source,p.instance,p.record,p.slot]);

/** Private Test composition. One dedicated SQLite writer. No package or user can supply a proof callback. */
export function contactInbox(db: DatabaseSync, binding: Source, directory: DirectoryScope,
  files: ReadonlyMap<string,Uint8Array>, host: Host) {
  const source = Object.freeze({ ...binding });
  const scope = Object.freeze({ ...directory });
  const tenant = partition(scope);
  if (scope.stage !== 'test' || source.installation !== scope.installation || source.site !== scope.site ||
    !/^[a-zA-Z0-9_-]{1,120}$/.test(source.source)) throw Error('Different contact target');
  contacts(db,scope,files,() => null);
  function access(p: AuthenticatedPrincipal) {
    const a = host.directory(p);
    if (!a || a.enabled !== true || partition(a) !== tenant || a.actor !== p.agent || p.site !== scope.site ||
      p.installation !== scope.installation || p.workspace !== source.workspace || p.stage !== 'test' ||
      !Number.isSafeInteger(a.expires) || a.expires <= Date.now()) return null;
    return a;
  }
  function inspect(p: AuthenticatedPrincipal, item: { record: string; slot: string; ref: string }) {
    const a = access(p);
    const participant = { source: source.source, instance: source.instance, record: item.record, slot: item.slot };
    if (!a || !a.operations.has(contactTool('read')) || !a.operations.has('contacts_directory_read_history_v1') ||
        a.sourceVisible(participant) !== true) return null;
    const entry = db.prepare('SELECT * FROM contacts_history WHERE tenant=? AND review=?').get(tenant,item.ref);
    if (!entry) return { proved: false };
    if (entry.actor !== p.agent || entry.action !== 'link' || entry.participant !== key(participant) ||
      a.visible(String(entry.ref)) !== true || !db.prepare('SELECT 1 FROM contacts_directory WHERE tenant=? AND ref=?')
        .get(tenant,String(entry.ref))) return null;
    // Require the matching committed service receipt. A later detach supersedes this decision.
    const newest = db.prepare('SELECT review FROM contacts_history WHERE tenant=? AND participant=? ORDER BY version DESC LIMIT 1')
      .get(tenant,key(participant));
    if (newest?.review !== item.ref) return null;
    for (const row of db.prepare('SELECT request,digest FROM contacts_requests WHERE tenant=? AND actor=? AND ref=?')
      .iterate(tenant,p.agent,String(entry.ref))) {
      const digest = contactReceipt('link',{ request: row.request, ref: entry.ref, review: item.ref });
      if (digest === row.digest) return { proved: true };
    }
    return null;
  }
  const queue = contactObligations(db,source,{
    activation: (t,f) => host.activation(t,f), access: (t,p,d) => host.access(t,p,d),
    ...(host.manage ? { manage: (t,p) => host.manage!(t,p) } : {}),
    visible: (t,p,item) => host.visible(t,p,item) === true && !!inspect(p,item),
    receipt: (_,item,claim,p) => claim.actor === p.agent && inspect(p,item)?.proved ? 'linked' : null,
  });
  function directoryFor(principal: AuthenticatedPrincipal) {
    const p = Object.freeze({ ...principal });
    return contacts(db,scope,files,() => {
      const a = access(p);
      if (!a) return null;
      return { ...a, review(id) {
        const r = a.review(id);
        // The sponsor answers for this operator, so they can't be the independent reviewer of a link or a correction.
        if (!r || r.reviewer === p.sponsor) return null;
        if (r.action !== 'link') return r;
        // A claim cannot substitute for the independent review supplied by the directory host.
        const item = queue.claimed(p,id);
        if (!item || r.source !== source.source || r.instance !== source.instance ||
          r.record !== item.record || r.slot !== item.slot) return null;
        return r;
      } };
    });
  }
  return { record: queue.record, operations: queue.operations, call: queue.call, directoryFor };
}
