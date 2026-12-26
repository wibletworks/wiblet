import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Pool } from 'pg';
import type { Value } from '../../../internal/persistence/gateway.ts';
import type { Participant, Person } from '../../../internal/plugin/contact-contract.mts';
import type { Access, DirectoryScope, Review } from './contacts.ts';
import { contactLedger, type Entry } from './contact-ledger.ts';
import { PEOPLE_TURN, sessionHost } from './database.ts';
import type { Session } from './identity.ts';
import type { InstalledContactsAuthority } from './installed-contacts.ts';

// Who may use Contacts on a private Test host. The grants are in the management database (contact-authority.sql) and a person
// gets one only from an owner. Unmounted: docs/plugins/contacts-authority.md.

export interface ContactSource {
  source: string; instance: string;
  /** Whether this person may see this record in the plugin that owns it, now. It can’t wait or change anything. */
  visible(actor: string, participant: Participant): boolean;
  /**
   * Erase this person's part of the record, or say with a short code why it has to be kept. It can be asked more than once.
   * A source without it, or one that throws, stays outstanding.
   */
  erase?(participant: Participant): Promise<'erased' | { kept: string }>;
}
export interface GrantRequest {
  actor: string;
  /** `use` is the directory itself. `review` is only deciding other people's links. */
  purpose: 'use' | 'review';
  operations: string[];
  /** Null for the whole directory. Someone with a list can't add people, because a new one isn't on it. */
  contacts: string[] | null;
  sources: { source: string; instance: string }[];
  hours: number;
}
export interface ContactGrant extends Omit<GrantRequest, 'hours'> { id: string; sponsor: string; expires: string; /** False once its owner or this person lost their access. */ works: boolean }
export interface ReviewRequest { action: 'link' | 'detach'; ref: string; participant: Participant; /** A reference to the evidence, never the evidence itself. */ evidence: string }
export interface OpenReview extends ReviewRequest { id: string; actor: string; expires: string; person: Person }
export interface Erasure {
  id: string; ref: string; asked: string;
  parts: { participant: Participant; state: 'outstanding' | 'erased' | 'kept'; reason: string | null }[];
  /** Every plugin answered. Some may have kept their part, with a reason. */
  answered: boolean;
}
type Asked = Omit<ReviewRequest, 'participant'> & { id: string; participant: [string, string, string, string]; revision: number; expected: number };
type Held = Pick<GrantRequest, 'operations' | 'contacts' | 'sources'> & { grant: string; expires: number; turn: number; entries: Entry[] };

export class ContactsPaused extends Error { constructor() { super('Contacts is paused: its store or the management database went back in time'); } }
function need(ok: unknown): asserts ok { if (!ok) throw new Error('Unavailable'); }
/** One session without its ID: what `installedContacts` puts in the subject. */
export const binding = (session: Session) => createHash('sha256').update('wiblet/contacts/session/v1\0').update(session.id).digest('hex');
const partsOf = (p: Participant): Asked['participant'] => [p.source, p.instance, p.record, p.slot];
const participantOf = ([source, instance, record, slot]: Asked['participant']): Participant => ({ source, instance, record, slot });
const LONGEST_TIMER = 2 ** 31 - 1;

export function contactsAuthority({ db, scope: given, pool, sources, keepDays }: {
  /** The same connection that `installedContacts` has. */
  db: DatabaseSync; scope: DirectoryScope; pool: Pool; sources: readonly ContactSource[];
  /** Days after the last change to a person until they are removed, as the site’s owner decided. Null removes nobody by age. */
  keepDays: number | null;
}) {
  if (given.stage !== 'test') throw Error('Contacts is only for a Test host');
  const { installation, site, stage, instance, digest } = given;
  const scope: Readonly<DirectoryScope> = Object.freeze({ installation, site, stage, instance, digest }), place = JSON.stringify(scope);
  const ledger = contactLedger(db, scope, keepDays);

  async function open(value: Value, actor: string, bound: string, purpose: GrantRequest['purpose']): Promise<Held> {
    const answer = await value('SELECT installation.hold_contacts($1, $2, $3, $4, $5)::text', [place, actor, bound, purpose, JSON.stringify(ledger.mark())]);
    need(answer);
    const held = JSON.parse(answer);
    if (held.paused) throw new ContactsPaused();
    // Before anyone reads: an entry can be waiting here because the process stopped before the store had it.
    ledger.apply(held.turn, held.entries);
    return held;
  }
  function accessOf(held: Held, actor: string, reviews: ReadonlyMap<string, Review> = new Map()): Access {
    const contacts = held.contacts && new Set(held.contacts);
    const readable = sources.filter(s => held.sources.some(g => g.source === s.source && g.instance === s.instance));
    return { ...scope, actor, expires: held.expires, enabled: true, operations: new Set(held.operations),
      visible: ref => !contacts || contacts.has(ref),
      sourceVisible: p => !ledger.withdrawn(partsOf(p)) && readable.some(s => s.source === p.source && s.instance === p.instance && s.visible(actor, p) === true),
      review: id => reviews.get(id) ?? null };
  }

  const authority: InstalledContactsAuthority = { async hold(value, subject, use) {
    need((['installation', 'site', 'stage', 'instance', 'digest'] as const).every(k => subject[k] === scope[k]));
    const held = await open(value, subject.actor, subject.binding, 'use');
    const approved: (Asked & { reviewer: string; expires: number })[] = JSON.parse(await value('SELECT installation.approved_contact_reviews($1, $2, $3)::text', [place, subject.actor, subject.binding]) ?? '[]');
    const reviews = new Map(approved.map(({ id, participant, revision, ...r }) =>
      [id, { ...r, ...participantOf(participant), directory: scope, actor: subject.actor, contactRevision: revision }]));
    // Ending the grant waits for this transaction, so only its time can run out before the answer is delivered.
    const ended = AbortSignal.timeout(Math.min(LONGEST_TIMER, Math.max(0, held.expires - Date.now())));
    await use(accessOf(held, subject.actor, reviews), ended, async () => {
      need(await value('SELECT installation.record_contact_answer($1, $2, $3)', [held.grant, subject.actor, subject.binding]) === 't');
    });
  } };

  /** Whether the store still is as it was when this was asked. The service checks it again when the link is made. */
  function current(r: Asked): Person | null {
    const person = ledger.person(r.ref), last = ledger.slot(r.participant);
    return person && person.revision === r.revision && last.version === r.expected &&
      (r.action === 'link' ? person.state === 'active' && !last.linked : last.linked && last.ref === r.ref) ? person : null;
  }
  async function reviewsOf(value: Value, session: Session): Promise<OpenReview[]> {
    const held = await open(value, session.actor, binding(session), 'review'), access = accessOf(held, session.actor);
    const answer = await value('SELECT installation.contact_reviews_for($1, $2, $3)::text', [place, session.actor, binding(session)]);
    need(answer && await value('SELECT installation.record_contact_answer($1, $2, $3)', [held.grant, session.actor, binding(session)]) === 't');
    return JSON.parse(answer).flatMap((r: Asked & { actor: string; expires: string }) => {
      const participant = participantOf(r.participant), person = current(r);
      return person && access.sourceVisible(participant) ? [{ id: r.id, action: r.action, ref: r.ref, participant, evidence: r.evidence, actor: r.actor, expires: r.expires, person }] : [];
    });
  }
  const asPerson = <T>(session: Session, run: (value: Value) => Promise<T>) => sessionHost(pool, session, PEOPLE_TURN).transact(run);

  /** One change by a signed-in owner, and then the store catches up with the ledger. */
  async function asOwner(session: Session, statement: string, values: string[]): Promise<string> {
    return sessionHost(pool, session, PEOPLE_TURN).transact(async value => {
      const answer = await value(statement, [place, session.actor, session.id, ...values]);
      need(answer && answer !== 'f');
      return answer;
    });
  }
  async function catchUp(session: Session, restored: boolean, then: (value: Value) => Promise<void> = async () => {}): Promise<void> {
    // Saved first, and by itself: if this stops half way the store still counts as restored, and everything here can be done again.
    const detached = restored ? await asPerson(session, value => value('SELECT installation.close_contact_reviews($1, $2, $3)::text', [place, session.actor, session.id])) : '[]';
    need(detached);
    // The turn is held until the store has it, so no request comes in between.
    await sessionHost(pool, session, PEOPLE_TURN).transact(async value => {
      const answer = await value('SELECT installation.reopen_contacts($1, $2, $3, $4, $5)::text', [place, session.actor, session.id, JSON.stringify(ledger.mark()), String(restored)]);
      need(answer);
      const { paused, turn, entries } = JSON.parse(answer);
      if (paused) throw new ContactsPaused();
      ledger.apply(turn, entries, JSON.parse(detached));
      await then(value);
    });
  }
  /** Ask each plugin that hasn't erased its part, and answer how things stand. */
  async function askSources(session: Session, id: string): Promise<Erasure> {
    const read = async () => JSON.parse(await asOwner(session, 'SELECT installation.read_contact_erasure($1, $2, $3, $4)::text', [id])) as
      Omit<Erasure, 'parts' | 'answered'> & { parts: { participant: Asked['participant']; state: Erasure['parts'][number]['state']; reason: string | null }[] };
    await catchUp(session, false);
    for (const part of (await read()).parts) if (part.state !== 'erased') {
      const p = participantOf(part.participant), source = sources.find(s => s.source === p.source && s.instance === p.instance);
      let said: 'erased' | { kept: string } | undefined;
      try { said = await source?.erase?.(p); } catch { /* Still outstanding. The plugin has its own record of what went wrong. */ }
      const kept = typeof said === 'object' && /^[A-Za-z0-9_-]{1,64}$/.test(said?.kept) ? said.kept : '';
      if (said === 'erased' || kept) await asOwner(session, 'SELECT installation.answer_contact_erasure($1, $2, $3, $4, $5, $6, $7)',
        [id, JSON.stringify(part.participant), kept ? 'kept' : 'erased', kept]);
    }
    const now = await read();
    return { ...now, parts: now.parts.map(p => ({ ...p, participant: participantOf(p.participant) })), answered: now.parts.every(p => p.state !== 'outstanding') };
  }
  return {
    authority,
    /**
     * Open Contacts again after its store was restored: first everything the ledger says was ended since, and every approved
     * detachment. Other approvals from before it lapse. It refuses when the
     * management database is the one that went back, because nothing left there says what was ended.
     */
    reopen: (session: Session) => catchUp(session, true),
    /**
     * An owner gives one person one purpose. It replaces what they had for that purpose. Not while Contacts is paused. The store
     * hears afterwards that the old grant ended, as with `end`.
     */
    async grant(session: Session, asked: GrantRequest): Promise<string> {
      let id: string | undefined;
      await catchUp(session, false, async value => {
        id = await value('SELECT installation.grant_contacts($1, $2, $3, $4)', [place, session.actor, session.id, JSON.stringify(asked)]);
        need(id);
      });
      await catchUp(session, false);
      return id!;
    },
    /** The grant has ended once this is saved. If it then throws, the store hasn't heard yet: it will at the next request. */
    async end(session: Session, grant: string): Promise<void> {
      await asOwner(session, 'SELECT installation.end_contact_grant($1, $2, $3, $4)', [grant]);
      await catchUp(session, false);
    },
    /** Someone who may link or detach asks for a second person's decision. The answer is the reference they later give to `link` or `detach`. */
    ask: (session: Session, { action, ref, participant: p, evidence }: ReviewRequest): Promise<string> => asPerson(session, async value => {
      const access = accessOf(await open(value, session.actor, binding(session), 'use'), session.actor);
      const slot = partsOf(p);
      const asked = { action, ref, participant: slot, evidence, revision: ledger.person(ref)?.revision ?? 0, expected: ledger.slot(slot).version };
      need(slot.every(s => /^[A-Za-z0-9_-]{1,128}$/.test(s)) && access.visible(ref) && access.sourceVisible(p) && current({ id: '', ...asked }));
      const id = await value('SELECT installation.ask_contact_review($1, $2, $3, $4)', [place, session.actor, binding(session), JSON.stringify(asked)]);
      need(id);
      return id;
    }),
    /** What this reviewer may decide now, with the person it is about. */
    reviews: (session: Session): Promise<OpenReview[]> => asPerson(session, value => reviewsOf(value, session)),
    /** `revision` is the person's as the reviewer saw it, so nobody approves a name that changed meanwhile. */
    decide: (session: Session, id: string, approve: boolean, revision: number): Promise<void> => asPerson(session, async value => {
      need((await reviewsOf(value, session)).some(r => r.id === id && r.person.revision === revision));
      need(await value('SELECT installation.decide_contact_review($1, $2, $3, $4, $5)', [place, session.actor, binding(session), id, String(approve)]) === 't');
    }),
    /**
     * Erase a person from Contacts, whatever state they are in, and ask each plugin with a linked record for its part. Ask again
     * with `erasure` while a part is outstanding.
     */
    async erase(session: Session, ref: string): Promise<Erasure> {
      let id: string | undefined;
      await catchUp(session, false, async value => {
        id = await value('SELECT installation.erase_contact($1, $2, $3, $4, $5)', [place, session.actor, session.id, ref, JSON.stringify(ledger.linked(ref))]);
      });
      need(id);
      return askSources(session, id);
    },
    erasure: askSources,
    /**
     * The person behind one record no longer agrees to be linked. Their links go, and none can be made for that record and slot again.
     * It is on record once saved, also while Contacts is paused: then this throws, and the store hears when it is reopened.
     */
    async withdraw(session: Session, participant: Participant): Promise<void> {
      await asOwner(session, 'SELECT installation.withdraw_contact_link($1, $2, $3, $4)', [JSON.stringify(partsOf(participant))]);
      await catchUp(session, false);
    },
    /** Remove everyone whose time is over, and answer how many. None when `keepDays` is null. It also happens before each request. Call it daily, so that a quiet directory is tidied too. */
    expire: () => ledger.expire(),
    grants: async (session: Session): Promise<ContactGrant[]> => JSON.parse(await asOwner(session, 'SELECT installation.read_contact_grants($1, $2, $3)::text', [])),
  };
}
