import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Pool } from 'pg';
import type { Value } from '../../../internal/persistence/gateway.ts';
import { contacts, type Access, type DirectoryScope } from './contacts.ts';
import { PEOPLE_TURN, sessionHost } from './database.ts';
import type { Identity } from './identity.ts';
import type { formsDelivery } from './installed-forms-read.ts';

// Contacts for a person signed in to the Workbench on a private Test host. Unmounted: docs/plugins/contacts.md has the line
// that mounts it. It decides who is asking and for how long. What they may do comes from the authority, and never from the request.

export const CONTACTS_PATH = '/api/plugins/contacts/call';
export const CONTACTS_LIMIT = 8192;
export type ContactsSubject = Readonly<DirectoryScope & { actor: string; /** One session, without its ID. */ binding: string }>;
export interface InstalledContactsAuthority {
  /**
   * Hold this person's current grant, and whatever it depends on, until `use` resolves. `value` is the management
   * transaction, which holds their session too. Throw without calling `use` when they have no grant.
   * `audit` records that the answer was delivered. It throws if it can't.
   */
  hold(value: Value, subject: ContactsSubject,
    use: (access: Access, withdrawn: AbortSignal, audit: () => Promise<void>) => Promise<void>): Promise<void>;
}
export interface InstalledContacts {
  /** One dedicated writer. Nothing else may use this connection. */
  db: DatabaseSync;
  scope: DirectoryScope;
  /** The reviewed package. Its digest has to be the one in `scope`. */
  files: ReadonlyMap<string, Uint8Array>;
  authority: InstalledContactsAuthority;
}

function need(ok: unknown): asserts ok { if (!ok) throw new Error('Unavailable'); }
type Asked = { tools: true } | { operation: string; args: unknown };
function askedOf(wire: string): Asked {
  need(Buffer.byteLength(wire) <= CONTACTS_LIMIT);
  const q = JSON.parse(wire);
  // The text has to be exactly what it means, so that a repeated key can't say two things.
  need(q?.v === 1 && q.stage === 'test' && JSON.stringify(q) === wire);
  const keys = Object.keys(q).sort().join();
  if (keys === 'stage,tools,v' && q.tools === true) return { tools: true };
  need(keys === 'args,operation,stage,v' && typeof q.operation === 'string');
  return { operation: q.operation, args: q.args };
}

/** Make it once for each installation. The package is checked here, so a wrong one stops the start and not a request. */
export function installedContacts({ db, scope: given, files, authority }: InstalledContacts) {
  const scope = Object.freeze({ ...given });
  if (scope.stage !== 'test') throw Error('Contacts is only for a Test host');
  // The service asks for the access during each call and is synchronous, so this belongs to one request at a time.
  let held: Access | null = null;
  const service = contacts(db, scope, files, () => held);

  return async (pool: Pool, identity: Pick<Identity, 'current'>, origin: string, request: Request, wire: string,
    finish: ReturnType<typeof formsDelivery>): Promise<void> => {
    const { headers, signal } = request;
    need(request.method === 'POST' && request.url === origin + CONTACTS_PATH && headers.get('origin') === origin &&
      headers.get('content-type') === 'application/json' && !headers.has('authorization') && !signal.aborted);
    const asked = askedOf(wire);
    const session = await identity.current(headers);
    need(session?.actor && session.id && !signal.aborted);
    const subject: ContactsSubject = Object.freeze({ ...scope, actor: session.actor,
      binding: createHash('sha256').update('wiblet/contacts/session/v1\0').update(session.id).digest('hex') });
    await sessionHost(pool, session, PEOPLE_TURN).transact(async value => {
      need(await value('SELECT installation.site()', []) === scope.site && !signal.aborted);
      const ended = new AbortController();
      let used = false, finished = false;
      try {
        await authority.hold(value, subject, async (access, withdrawn, audit) => {
          need(!used && !ended.signal.aborted);
          used = true;
          const stop = AbortSignal.any([ended.signal, signal, withdrawn]);
          // A grant for someone else is a fault in the host, and not a smaller answer.
          need(!stop.aborted && access.actor === subject.actor);
          let answer: object;
          held = access;
          try { answer = 'tools' in asked ? { status: 'ok', operations: service.tools().map(t => t.name) } : service.call(asked.operation, asked.args); }
          finally { held = null; }
          // A change may be saved by now. Without an answer the page keeps it as unconfirmed and asks again with the same ID.
          need(!stop.aborted && Date.now() < access.expires);
          await finish(JSON.stringify({ v: 1, stage: 'test', result: answer }), stop);
          need(!stop.aborted);
          await audit();
          finished = true;
        });
        need(finished);
      } finally { ended.abort(); }
    });
  };
}
