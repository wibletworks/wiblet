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
type Asked = Omit<ReviewRequest, 'participant'> & { id: string; participant: [string, string, string, string]; revision: number; expected: number };
type Held = Pick<GrantRequest, 'operations' | 'contacts' | 'sources'> & { grant: string; expires: number; turn: number; entries: Entry[] };

export class ContactsPaused extends Error { constructor() { super('Contacts is paused: its store or the management database went back in time'); } }
function need(ok: unknown): asserts ok { if (!ok) throw new Error('Unavailable'); }
const binding = (session: Session) => createHash('sha256').update('wiblet/contacts/session/v1\0').update(session.id).digest('hex');
const participantOf = ([source, instance, record, slot]: Asked['participant']): Participant => ({ source, instance, record, slot });
const LONGEST_TIMER = 2 ** 31 - 1;

export function contactsAuthority({ db, scope: given, pool, sources }: {
  /** The same connection that `installedContacts` has. */
  db: DatabaseSync; scope: DirectoryScope; pool: Pool; sources: readonly ContactSource[];
}) {
  if (given.stage !== 'test') throw Error('Contacts is only for a Test host');
  const { installation, site, stage, instance, digest } = given;
  const scope: Readonly<DirectoryScope> = Object.freeze({ installation, site, stage, instance, digest }), place = JSON.stringify(scope);
  const ledger = contactLedger(db, scope);

  async function open(value: Value, actor: string, purpose: GrantRequest['purpose']): Promise<Held> {
    const answer = await value('SELECT installation.hold_contacts($1, $2, $3, $4)::text', [place, actor, purpose, JSON.stringify(ledger.mark())]);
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
      sourceVisible: p => readable.some(s => s.source === p.source && s.instance === p.instance && s.visible(actor, p) === true),
      review: id => reviews.get(id) ?? null };
  }

  const authority: InstalledContactsAuthority = { async hold(value, subject, use) {
    need((['installation', 'site', 'stage', 'instance', 'digest'] as const).every(k => subject[k] === scope[k]));
    const held = await open(value, subject.actor, 'use');
    const approved: (Asked & { reviewer: string; expires: number })[] = JSON.parse(await value('SELECT installation.approved_contact_reviews($1, $2)::text', [place, subject.actor]) ?? '[]');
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
    const held = await open(value, session.actor, 'review'), access = accessOf(held, session.actor);
    const answer = await value('SELECT installation.contact_reviews_for($1, $2)::text', [place, session.actor]);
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
  async function catchUp(session: Session, restored: boolean): Promise<void> {
    // Saved first, and by itself: if this stops half way the store still counts as restored, and everything here can be done again.
    const detached = restored ? await asPerson(session, value => value('SELECT installation.close_contact_reviews($1, $2, $3)::text', [place, session.actor, session.id])) : '[]';
    if (!detached) throw new ContactsPaused();
    // The turn is held until the store has it, so no request comes in between.
    await sessionHost(pool, session, PEOPLE_TURN).transact(async value => {
      const answer = await value('SELECT installation.reopen_contacts($1, $2, $3, $4, $5)::text', [place, session.actor, session.id, JSON.stringify(ledger.mark()), String(restored)]);
      if (!answer) throw new ContactsPaused();
      const { turn, entries } = JSON.parse(answer);
      ledger.apply(turn, entries, JSON.parse(detached));
    });
  }
  return {
    authority,
    /**
     * Open Contacts again after its store was restored: first everything the ledger says was ended since, and every approved
     * detachment. Other approvals from before it lapse. It refuses when the
     * management database is the one that went back, because nothing left there says what was ended.
     */
    reopen: (session: Session) => catchUp(session, true),
    /** An owner gives one person one purpose. It replaces what they had for that purpose. */
    grant: (session: Session, asked: GrantRequest) => asOwner(session, 'SELECT installation.grant_contacts($1, $2, $3, $4)', [JSON.stringify(asked)]),
    /** The grant has ended once this is saved. If it then throws, the store hasn't heard yet: it will at the next request. */
    async end(session: Session, grant: string): Promise<void> {
      await asOwner(session, 'SELECT installation.end_contact_grant($1, $2, $3, $4)', [grant]);
      await catchUp(session, false);
    },
    /** Someone who may link or detach asks for a second person's decision. The answer is the reference they later give to `link` or `detach`. */
    ask: (session: Session, { action, ref, participant: p, evidence }: ReviewRequest): Promise<string> => asPerson(session, async value => {
      const access = accessOf(await open(value, session.actor, 'use'), session.actor);
      const slot = [p.source, p.instance, p.record, p.slot] as Asked['participant'];
      const asked = { action, ref, participant: slot, evidence, revision: ledger.person(ref)?.revision ?? 0, expected: ledger.slot(slot).version };
      need(slot.every(s => /^[A-Za-z0-9_-]{1,128}$/.test(s)) && access.visible(ref) && access.sourceVisible(p) && current({ id: '', ...asked }));
      const id = await value('SELECT installation.ask_contact_review($1, $2, $3)', [place, session.actor, JSON.stringify(asked)]);
      need(id);
      return id;
    }),
    /** What this reviewer may decide now, with the person it is about. */
    reviews: (session: Session): Promise<OpenReview[]> => asPerson(session, value => reviewsOf(value, session)),
    /** `revision` is the person's as the reviewer saw it, so nobody approves a name that changed meanwhile. */
    decide: (session: Session, id: string, approve: boolean, revision: number): Promise<void> => asPerson(session, async value => {
      need((await reviewsOf(value, session)).some(r => r.id === id && r.person.revision === revision));
      need(await value('SELECT installation.decide_contact_review($1, $2, $3, $4)', [place, session.actor, id, String(approve)]) === 't');
    }),
    grants: async (session: Session): Promise<ContactGrant[]> => JSON.parse(await asOwner(session, 'SELECT installation.read_contact_grants($1, $2, $3)::text', [])),
  };
}
