import type { Body, Draft, DraftGateway, Json, RecoveryStore, SaveRequest } from './contracts.ts';
import { same } from './json.ts';
import { mergeText } from './text-merge.ts';

export type Phase =
  | 'loading' | 'unavailable' | 'missing' | 'denied' | 'read-only'
  /** Everything on screen is stored. */
  | 'saved'
  /** Changed here, not sent yet. */
  | 'waiting'
  | 'saving'
  /** Sent, no answer. It may or may not be stored; the same operation will be repeated. */
  | 'unconfirmed'
  | 'rejected' | 'conflict'
  /** Unsent work that goes nowhere by itself: a save was refused, or the field is locked. */
  | 'held';

/** With `undo`, `mine` is the value from before this person’s last change, not a new one. */
export interface Conflict { mine: Json | undefined; theirs: Json | undefined; by?: string; undo?: true }

/** Someone else changed a text that is on this screen. */
export interface Arrival {
  /** How many times. */
  count: number;
  /** The latest: `joined` was put together with an edit made here that hadn’t been saved, `alone` took the place of what was here, and `apart` left it as it was, for the person to compare or copy. */
  how: 'joined' | 'alone' | 'apart';
  by?: string;
}

/** The person’s own saved change, which can still be undone. */
export interface Undo {
  /** What undoing would put back. */
  was: Json | undefined;
  /** Someone changed it since. Then undoing writes nothing and asks. */
  changed: boolean;
  by?: string;
}

export interface SessionState {
  phase: Phase;
  /** What the person sees, including unsent work. */
  body: Body;
  /** Last acknowledged draft. The stored one may be newer: see `unsure`. */
  saved: Body;
  /** Values a save with no answer may have stored. Until it is settled, nobody can say whether the draft holds these or those in `saved`. */
  unsure: Body;
  revision: number;
  /** Fields of `saved` that can’t be changed now. Null when the server didn’t say, so nothing can be. See `accessOf`. */
  readOnly: string[] | null;
  /** Fields whose unsent work was removed because this person may no longer see them. */
  withdrawn: string[];
  /** Fields where what is on screen isn’t known to be stored, including one changed back while a save is out. */
  unsaved: string[];
  /** Text in a control that isn’t a value yet, such as half a date. Kept, never sent. */
  typed: { [fieldId: string]: string };
  conflicts: { [fieldId: string]: Conflict };
  issues: { [fieldId: string]: string };
  changedBy: NonNullable<Draft['changedBy']>;
  /** Fields in `merges` that may hold someone else’s words among the person’s own. It lasts as long as the session. */
  arrivals: { [fieldId: string]: Arrival };
  /** For fields that don’t merge. Not kept on this device, so it ends with the session. */
  undo: { [fieldId: string]: Undo };
  /** False when unsent work exists and this device could not keep a copy. */
  kept: boolean;
  /** Unsent work from an earlier visit was found but couldn’t be read. */
  lostCopy: boolean;
  /** Access to the draft or a field is gone, and this device refused to remove its copy. */
  uncleared: boolean;
}

export interface SessionOptions {
  draftId: string;
  gateway: DraftGateway;
  recovery?: RecoveryStore;
  /** Fields of plain text, where two people’s edits are put together if they can be. Every other field asks. */
  merges?: string[];
  newId?: () => string;
  /** Runs `run` after `ms`; returns a cancel function. */
  schedule?: (run: () => void, ms: number) => () => void;
}

/** `none`: withheld, or no value yet; the server doesn’t say which, so never show it as empty. */
export function accessOf({ saved, readOnly }: Pick<SessionState, 'saved' | 'readOnly'>, fieldId: string): 'edit' | 'read' | 'none' {
  return !Object.hasOwn(saved, fieldId) ? 'none' : readOnly && !readOnly.includes(fieldId) ? 'edit' : 'read';
}

/** Whether a save with no answer may have stored this field: what is on screen (`sent`), or an earlier value (`newer`). */
export function unsureOf({ unsure, body, typed }: Pick<SessionState, 'unsure' | 'body' | 'typed'>, fieldId: string): 'sent' | 'newer' | null {
  return !Object.hasOwn(unsure, fieldId) ? null : typed[fieldId] === undefined && same(body[fieldId], unsure[fieldId]) ? 'sent' : 'newer';
}

const SETTLE_MS = 500;
const backoff = (attempt: number) => Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
const timer = (run: () => void, ms: number) => { const t = setTimeout(run, ms); return () => clearTimeout(t); };

/** The last draft the server acknowledged, as far as this person may see it. */
interface Base { revision: number; body: Body; readOnly: string[] | null }
interface Kept { base: Base; local: Body; inflight: SaveRequest | null; conflicts: SessionState['conflicts']; typed: SessionState['typed']; /** What each of those began from. */ from?: Body; /** Values a save may have stored, once it won’t be repeated. */ unsure?: Body; /** The server refused this. Only the person may send it again. */ held?: boolean }

/** Owns one draft’s unsent work. At most one save is outstanding, and its outcome is settled before the next. */
export class DraftSession {
  readonly draftId: string;
  readonly #o: Required<Omit<SessionOptions, 'recovery'>> & Pick<SessionOptions, 'recovery'>;
  readonly #listeners = new Set<() => void>();
  #typed: SessionState['typed'] = {};
  /** The value each of those began from, to tell when someone else has replaced it since. */
  #from: Body = {};
  #halt: 'loading' | 'unavailable' | 'missing' | 'denied' | null = 'loading';
  #base: Base = { revision: 0, body: {}, readOnly: null };
  #local: Body = {};
  #inflight: SaveRequest | null = null;
  #unsure: Body = {};
  #sending = false;
  #refused = false;
  /** A save was refused, or a locked field opened again. Unsent work waits for the person. */
  #held = false;
  #refusals = 0;
  #withdrawn: string[] = [];
  /** The device may still hold text this person may no longer see. */
  #purge = false;
  #asked = 0;
  #answered = 0;
  /** The latest read already out when access was last learned. */
  #overlap = 0;
  #attempts = 0;
  #closed = false;
  #kept = true;
  #lostCopy = false;
  #uncleared = false;
  #opening = false;
  #conflicts: SessionState['conflicts'] = {};
  #issues: SessionState['issues'] = {};
  #changedBy: SessionState['changedBy'] = {};
  #arrivals: SessionState['arrivals'] = {};
  /** What this person’s last saved change of a field replaced and produced, and the visit to the field it was made in. */
  readonly #mine = new Map<string, { was: Json | undefined; now: Json | undefined; visit: number }>();
  readonly #visits = new Map<string, number>();
  /** The visit each field was last changed in, now and when the outstanding save was made. */
  #changedIn = new Map<string, number>();
  #sentIn = new Map<string, number>();
  readonly #undoing = new Set<string>();
  /** A text in which a character is still being composed. */
  #composing: string | null = null;
  #cancel: (() => void) | null = null;
  #state: SessionState;

  constructor(options: SessionOptions) {
    this.draftId = options.draftId;
    this.#o = { newId: () => crypto.randomUUID(), schedule: timer, merges: [], ...options };
    this.#state = this.#snapshot();
  }

  get = () => this.#state;
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };

  open(): Promise<void> { return this.#begin(false); }
  /** Long texts added to the site since this draft was opened. Two people’s edits are put together in them too. */
  merge(fields: string[]): void { this.#o.merges = [...new Set([...this.#o.merges, ...fields])]; }
  /** The first read. Asked quietly, it says nothing until there is an answer, so a screen that retries doesn’t flicker or repeat its alert. */
  async #begin(quiet: boolean): Promise<void> {
    if (this.#closed || (this.#halt !== 'loading' && this.#halt !== 'unavailable')) return;
    if (!quiet && !(this.#opening && this.#halt === 'loading')) { this.#halt = 'loading'; this.#emit(); }
    if (this.#opening) return; // Its answer serves both.
    this.#opening = true;
    const draft = await this.#read();
    this.#opening = false;
    if (this.#closed) return;
    if (draft === 'unknown') { if (this.#halt !== 'unavailable') { this.#halt = 'unavailable'; this.#emit(); } return; }
    if (!draft) return;
    this.#halt = null;
    // Access was checked above; only now may kept work reach the screen.
    const kept = this.#load();
    if (!kept) { this.#adopt(draft); return this.#emit(); }
    this.#base = { ...kept.base, readOnly: kept.base.readOnly ?? null }; this.#local = kept.local; this.#conflicts = kept.conflicts; this.#typed = kept.typed; this.#from = kept.from ?? {}; this.#held = !!kept.held; this.#unsure = kept.unsure ?? {};
    if (kept.inflight && !Object.keys(kept.inflight.body).every(f => Object.hasOwn(draft.body, f))) { this.#held = true; this.#unsure = this.#sent(kept.inflight); } // It names a hidden field, so the server would refuse even a repeat. What the draft holds now shows whether it arrived.
    else if (kept.inflight) {
      this.#inflight = kept.inflight; this.#unsure = this.#sent(); this.#allow(draft);
      await this.#send();
      return this.refresh();
    }
    this.#rebase(draft); this.#later(); this.#persist(); this.#emit();
  }

  edit(fieldId: string, value: Json): void {
    if (this.#halt || !this.#may(fieldId)) return;
    this.#local = { ...this.#local, [fieldId]: value };
    this.#changedIn.set(fieldId, this.#visits.get(fieldId) ?? 0); this.#undoing.delete(fieldId);
    delete this.#issues[fieldId];
    this.#refused = false;
    const conflict = this.#conflicts[fieldId];
    // New words are the person’s own, also where an undo had asked.
    if (conflict) { const { undo: _, ...open } = conflict; this.#conflicts[fieldId] = { ...open, mine: value }; }
    this.#later(); this.#persist(); this.#emit();
  }

  /** An edit begun on a value that someone else has replaced since, where nobody has seen both. Keep both and ask, as when a save finds the same. */
  clash(fieldId: string, mine: Json): void {
    this.edit(fieldId, mine);
    if (this.#halt || !this.#may(fieldId) || same(mine, this.#base.body[fieldId])) return;
    const by = this.#changedBy[fieldId]?.name;
    this.#conflicts[fieldId] = { mine, theirs: this.#base.body[fieldId], ...(by ? { by } : {}) };
    this.#later(); this.#persist(); this.#emit();
  }

  /** Marks text the person has typed but not finished, such as half a date. */
  hold(fieldId: string, text: string | null): void {
    if (this.#halt || this.#closed || (this.#typed[fieldId] ?? null) === text || (text !== null && !this.#may(fieldId))) return;
    const { [fieldId]: before, ...rest } = this.#typed;
    this.#typed = text === null ? rest : { ...rest, [fieldId]: text };
    if (text === null) delete this.#from[fieldId]; else if (before === undefined) this.#from[fieldId] = this.#local[fieldId] ?? null;
    this.#persist(); this.#emit();
  }

  /** What was held is a value now. If someone replaced the one it began from meanwhile, nobody has seen both, so ask. `begun` is that one, for a window of the browser’s own that holds nothing here. */
  finish(fieldId: string, value: Json, begun?: Json): void {
    const now = this.#local[fieldId] ?? null, from = this.#typed[fieldId] !== undefined && Object.hasOwn(this.#from, fieldId) ? this.#from[fieldId]! : begun === undefined ? now : begun;
    this.hold(fieldId, null);
    if (same(value, now) || (same(value, from) && !same(from, now))) return; // Nothing of theirs is new.
    if (same(from, now)) this.edit(fieldId, value); else this.clash(fieldId, value);
  }

  /** The person has left this field. What they change when they come back is undone by itself. */
  leave(fieldId: string): void { this.#visits.set(fieldId, (this.#visits.get(fieldId) ?? 0) + 1); }

  /** Put back what the person’s own last change replaced, as a new edit. If the draft no longer holds what they wrote, write nothing and ask. The server checks again: a change not heard of here makes the save stale. */
  undo(fieldId: string): void {
    const undo = this.#undoable()[fieldId];
    if (!undo) return;
    const { was, changed, by } = undo;
    this.#mine.delete(fieldId);
    if (!changed) { this.edit(fieldId, was ?? null); this.#undoing.add(fieldId); return; }
    this.#undoing.add(fieldId);
    this.#local = { ...this.#local, [fieldId]: was ?? null };
    this.#conflicts[fieldId] = { mine: was ?? null, theirs: this.#base.body[fieldId], ...(by ? { by } : {}), undo: true };
    this.#later(); this.#persist(); this.#emit();
  }

  /** Nothing may change a text while a character is being composed in it, or the keyboard would lose its place. Null when that is over. */
  compose(fieldId: string | null): void {
    const over = this.#composing !== null && fieldId === null;
    this.#composing = fieldId;
    if (over) void this.refresh();
  }

  resolve(fieldId: string, keep: 'mine' | 'theirs'): void {
    if (this.#halt || !this.#conflicts[fieldId] || (keep === 'mine' && !this.#may(fieldId))) return;
    delete this.#conflicts[fieldId];
    if (keep === 'theirs') { this.#undoing.delete(fieldId); this.#local = put(this.#local, fieldId, this.#base.body[fieldId]); }
    this.#later(); this.#persist(); this.#emit();
  }

  /** Drop the unsent work in one field and show what the draft holds. */
  discard(fieldId: string): void {
    if (this.#halt) return;
    const { [fieldId]: _, ...typed } = this.#typed;
    this.#typed = typed; delete this.#conflicts[fieldId]; delete this.#issues[fieldId]; this.#undoing.delete(fieldId);
    this.#local = put(this.#local, fieldId, this.#base.body[fieldId]);
    this.#later(); this.#persist(); this.#emit();
  }

  /**
   * The site no longer has these fields, so nobody can choose between two values there, finish a word, or correct what was refused. Settles all of that, and says for each field where it did whether the person’s own value goes to the draft.
   * It does if they were asked about it, as if they had kept it. Someone else’s was saved before it, so both are in the history. Once it is refused, it is dropped.
   */
  retire(fields: string[]): { [fieldId: string]: boolean } {
    const dirty = this.#dirty(), stuck = (f: string) => dirty.includes(f) && (!this.#may(f) || !!this.#issues[f]);
    const waiting = this.#halt || this.#inflight ? [] : fields.filter(f => this.#conflicts[f] || this.#typed[f] !== undefined || stuck(f));
    const said: { [fieldId: string]: boolean } = {};
    for (const f of waiting) {
      const conflict = this.#conflicts[f], { [f]: _, ...typed } = this.#typed;
      said[f] = !!conflict && !conflict.undo && !stuck(f); // An undo that asked isn’t something they wrote.
      if ((conflict || stuck(f)) && !said[f]) this.#local = put(this.#local, f, this.#base.body[f]);
      if (this.#issues[f]) this.#refused = false;
      this.#typed = typed; delete this.#conflicts[f]; delete this.#issues[f]; this.#undoing.delete(f);
    }
    if (waiting.length) { this.#later(); this.#persist(); this.#emit(); }
    return said;
  }

  dismissWithdrawn(): void { this.#withdrawn = []; this.#emit(); }

  dismissLostCopy(): void { this.#lostCopy = false; this.#emit(); }

  /** Ask again now: reload, repeat the outstanding operation, or send what is waiting. */
  retry(): void {
    if (this.#closed) return;
    if (this.#halt === 'unavailable') { void this.open(); return; }
    this.#refused = false;
    // What we know about access is why this stopped, so ask about that first.
    if (!this.#halt && !this.#inflight && (this.#held || !this.#dirty().every(f => this.#may(f)) || !this.#open())) void this.#askThenSend();
    else void this.#flush();
  }
  async #askThenSend(): Promise<void> {
    const refusals = this.#refusals;
    const draft = await this.#read();
    if (!draft || draft === 'unknown') return;
    this.#take(draft);
    if (this.#closed || this.#inflight || this.#halt) return;
    if (refusals === this.#refusals) this.#held = false; // The person asked, and nothing has been refused since.
    this.#persist(); this.#emit();
    await this.#flush();
  }

  /** Bring in other people’s acknowledged work, and today’s access, or open a draft whose first read got no answer. While a save is outstanding, only looks for access that has gone. */
  async refresh(): Promise<void> {
    if (this.#halt === 'unavailable') return this.#begin(true);
    if (this.#closed || this.#halt) return;
    const draft = await this.#read();
    if (!draft || draft === 'unknown' || !this.#take(draft)) return;
    this.#later(); this.#persist(); this.#emit();
  }

  /** Apply a read. False when it changes nothing. While a save is out, its reply settles everything but a hidden field. */
  #take(draft: Draft): boolean {
    if (this.#closed || this.#halt || draft.revision < this.#base.revision) return false;
    if (this.#inflight) {
      if (Object.keys(this.#inflight.body).every(f => Object.hasOwn(draft.body, f))) return false;
      // It names a field now hidden, so a repeat would be refused. A later read shows whether it arrived.
      this.#held = true; this.#refusals++; this.#unsure = { ...this.#unsure, ...this.#sent() }; this.#done();
    }
    if (this.#waits(draft)) return false;
    // Access moves without the revision, so only an identical answer is nothing new.
    const { revision, body, readOnly } = this.#base;
    // Nor while a save with no answer is in question: then the same draft again is the answer.
    if (!Object.keys(this.#unsure).length && draft.revision === revision && same(draft.body, body) && same(order(listed(draft)), order(readOnly)) && same(draft.changedBy ?? {}, this.#changedBy)) return false;
    this.#rebase(draft);
    return true;
  }

  /** Someone else’s words wait for a character being composed, but never hold back a field that is now hidden. */
  #waits({ body }: Draft): boolean {
    const f = this.#composing, now = this.#base.body;
    return f !== null && Object.hasOwn(body, f) && !same(body[f], now[f]) && Object.keys(now).every(k => Object.hasOwn(body, k));
  }

  /** Stops timers. Unsent work stays in the recovery store. */
  close(): void { this.#closed = true; this.#cancel?.(); this.#cancel = null; }

  /** Sign-out: drop unsent work from this device as well as the screen. */
  forget(): void { this.close(); this.#wipe('denied'); }

  #dirty(): string[] {
    const fields = new Set([...Object.keys(this.#local), ...Object.keys(this.#base.body)]);
    return [...fields].filter(f => !same(this.#local[f], this.#base.body[f]));
  }

  #may(fieldId: string): boolean { return accessOf({ saved: this.#base.body, readOnly: this.#base.readOnly }, fieldId) === 'edit'; }
  #open(): boolean { return Object.keys(this.#base.body).some(f => this.#may(f)); }
  /** What a save would carry. A locked field, or one awaiting a choice, goes back with the stored value. */
  #sendable(): string[] { return this.#dirty().filter(f => this.#may(f) && !this.#conflicts[f]); }

  #later(ms = SETTLE_MS): void {
    if (!this.#dirty().length) this.#held = false; // Nothing left to decide.
    if (this.#inflight) return; // Its reply or retry decides what happens next.
    this.#cancel?.(); this.#cancel = null;
    if (this.#closed || this.#halt || this.#refused || this.#held || !this.#sendable().length) return;
    this.#cancel = this.#o.schedule(() => { this.#cancel = null; void this.#flush(); }, ms);
  }

  async #flush(): Promise<void> {
    if (this.#closed || this.#halt || this.#sending) return;
    this.#cancel?.(); this.#cancel = null;
    if (!this.#inflight) {
      const fields = this.#sendable();
      if (this.#held || !fields.length) return;
      const body = { ...this.#base.body };
      for (const f of fields) body[f] = this.#local[f]!;
      this.#inflight = { draftId: this.draftId, operationId: this.#o.newId(), baseRevision: this.#base.revision, body };
      this.#sentIn = new Map(this.#changedIn);
      this.#persist();
    }
    await this.#send();
  }

  async #send(): Promise<void> {
    const op = this.#inflight!;
    this.#sending = true; this.#emit();
    const result = await this.#o.gateway.save(op).catch(() => null);
    // The session may have been closed, or access lost, while this was out. Then the reply must change nothing.
    if (this.#closed || this.#inflight !== op) return;

    if (result?.status === 'saved') {
      for (const [f, now] of Object.entries(this.#sent())) this.#remember(f, this.#base.body[f], now);
      this.#base = { ...this.#base, revision: result.revision, body: op.body };
      this.#attempts = 0; this.#issues = {}; this.#unsure = {};
      this.#done(); this.#later();
    } else if (result?.status === 'invalid') {
      // Only words, and only about what was sent: a reason for any other field would tell of something this person can’t see.
      this.#issues = Object.fromEntries(Object.entries(result.issues ?? {}).filter(([f, why]) => typeof why === 'string' && why.trim() && Object.hasOwn(op.body, f))); this.#refused = true;
      this.#unsure = {}; // A repeat of something stored is never refused this way.
      this.#done();
    } else if (result?.status === 'missing') {
      this.#halt = 'missing'; this.#unsure = {};
      this.#done();
    } else if (result?.status === 'denied') {
      // Settled: it was refused. Never repeat it, whatever the read below says.
      this.#held = true; this.#refusals++; this.#overlap = this.#asked;
      this.#done(); this.#persist();
      const draft = await this.#read();
      if (this.#closed || !draft) return;
      if (draft !== 'unknown') this.#take(draft); // Another save may be out by now, and this can still hide a field.
      else if (this.#inflight) return;
      else if (!this.#halt) this.#base = { ...this.#base, readOnly: null }; // What we knew was wrong, and nothing has replaced it.
      this.#later();
    } else if (result) {
      // Stale: nothing was written. Mismatched: something was, under this ID, and it may be this.
      this.#unsure = result.status === 'mismatch' ? this.#sent() : {};
      // Find out what is there, and whether we may still look.
      const draft = await this.#read();
      if (this.#closed || draft === null) return;
      if (this.#inflight !== op) { // Another read ended this save. This one can still hide a field.
        if (draft !== 'unknown' && this.#take(draft)) { this.#later(); this.#persist(); this.#emit(); }
        return;
      }
      if (draft === 'unknown') return this.#again();
      this.#done();
      if (!this.#waits(draft)) this.#rebase(draft);
      this.#later(this.#attempts ? backoff(this.#attempts) : 0);
      this.#attempts++;
    } else { this.#unsure = this.#sent(); return this.#again(); }
    this.#persist(); this.#emit();
  }

  /** What the outstanding save would change. */
  #sent(op = this.#inflight): Body { const body = op?.body ?? {}; return Object.fromEntries(Object.entries(body).filter(([f, v]) => !same(v, this.#base.body[f]))); }

  #done(): void { this.#inflight = null; this.#sending = false; }

  #again(): void {
    this.#sending = false;
    this.#cancel?.();
    this.#cancel = this.#o.schedule(() => { this.#cancel = null; void this.#flush(); }, backoff(this.#attempts++));
    this.#emit();
  }

  /** Null means the session has stopped; the reason is already on screen. */
  async #read(): Promise<Draft | 'unknown' | null> {
    const turn = ++this.#asked;
    const result = await this.#o.gateway.read(this.draftId).catch(() => null);
    if (this.#closed || this.#halt === 'denied') return null;
    if (!result) return 'unknown';
    if (result.status === 'ok') {
      const { draft } = result;
      if (turn < this.#answered) return 'unknown'; // A later read has answered.
      // Asked before we last learned about access. It may take more away, but only a fresh read can give any back.
      const known = Object.keys(draft.body).filter(f => Object.hasOwn(this.#base.body, f));
      const locked = known.filter(f => !this.#may(f) || listed(draft)?.includes(f) !== false);
      if (turn <= this.#overlap && (known.length < Object.keys(draft.body).length || locked.some(f => listed(draft)?.includes(f) === false))) {
        const less = { ...draft, body: Object.fromEntries(known.map(f => [f, draft.body[f]!])), readOnly: locked };
        if (this.#take(less)) { this.#later(); this.#persist(); this.#emit(); }
        return this.#read();
      }
      this.#answered = turn; this.#overlap = this.#asked;
      return draft;
    }
    if (result.status === 'denied') this.#wipe('denied');
    else { this.#halt = 'missing'; this.#unsure = {}; this.#done(); this.#emit(); }
    return null;
  }

  #adopt(draft: Draft): void {
    this.#base = { revision: draft.revision, body: draft.body, readOnly: listed(draft) };
    this.#local = draft.body; this.#unsure = {};
    this.#changedBy = draft.changedBy ?? {};
  }

  /** Take today’s access. Unsent work in a field that opens again waits: it may be long out of date. */
  #allow(draft: Draft): void {
    const locked = this.#dirty().filter(f => !this.#may(f));
    this.#base = { ...this.#base, readOnly: listed(draft) };
    if (locked.some(f => this.#may(f))) this.#held = true;
  }

  /**
   * Three-way, field by field. A field no longer in the draft is out of sight, so nothing of it stays, not even an edit. Only one side changed: take it.
   * Both did, differently: put a text together, and otherwise ask. The text is sent as a new operation on this revision.
   */
  #rebase(draft: Draft): void {
    this.#allow(draft);
    const before = this.#base.body, mine = this.#local, theirs = draft.body, unsure = this.#unsure;
    let local: Body = theirs;
    const conflicts: SessionState['conflicts'] = {};
    for (const f of new Set([...Object.keys(before), ...Object.keys(mine), ...Object.keys(this.#typed), ...Object.keys(theirs)])) {
      if (!Object.hasOwn(theirs, f)) {
        const { [f]: typed, ...rest } = this.#typed;
        if ((typed !== undefined || !same(mine[f], before[f])) && !this.#withdrawn.includes(f)) this.#withdrawn = [...this.#withdrawn, f];
        this.#typed = rest; delete this.#from[f]; delete this.#issues[f]; delete this.#arrivals[f];
        this.#purge = true;
        continue;
      }
      if (same(mine[f], theirs[f])) continue;
      const by = draft.changedBy?.[f]?.name, open = this.#conflicts[f];
      if (same(mine[f], before[f])) { this.#arrive(f, 'alone', by); continue; }
      local = put(local, f, mine[f]);
      if (same(theirs[f], before[f])) { if (open) conflicts[f] = open; continue; }
      // `before` is the text both began from only if no choice is open, and no save may have stored some of mine already. Otherwise my own words could come back twice, or theirs be dropped.
      const both = !this.#o.merges.includes(f) || !this.#may(f) || open || Object.hasOwn(unsure, f) ? null : merged(before[f], mine[f], theirs[f]);
      this.#arrive(f, both === null ? 'apart' : same(both, theirs[f]) ? 'alone' : 'joined', by);
      if (both !== null) { local = put(local, f, both); continue; }
      conflicts[f] = { mine: mine[f], theirs: theirs[f], ...(by ? { by } : {}), ...(this.#undoing.has(f) || open?.undo ? { undo: true } : {}) };
    }
    this.#conflicts = conflicts;
    this.#adopt(draft);
    this.#local = local;
    for (const f of this.#mine.keys()) if (!this.#may(f)) this.#mine.delete(f);
    if (!this.#sendable().length) this.#refused = false;
  }

  /** One visit is undone as a whole, back to what was there before it. */
  #remember(f: string, before: Json | undefined, now: Json | undefined): void {
    const last = this.#mine.get(f), visit = this.#sentIn.get(f) ?? 0;
    if (this.#undoing.delete(f) || this.#o.merges.includes(f)) this.#mine.delete(f);
    else this.#mine.set(f, { was: last?.visit === visit && same(last.now, before) ? last.was : before, now, visit });
  }
  #undoable(): SessionState['undo'] {
    const all: SessionState['undo'] = {}, sent = this.#sent(), { body } = this.#base;
    if (!this.#halt) for (const [f, { was, now }] of this.#mine) {
      if (!this.#may(f) || this.#conflicts[f] || this.#typed[f] !== undefined || Object.hasOwn(sent, f) || Object.hasOwn(this.#unsure, f) || !same(this.#local[f], body[f]) || same(was, body[f])) continue;
      const changed = !same(now, body[f]), by = changed && this.#changedBy[f]?.name;
      all[f] = { was, changed, ...(by ? { by } : {}) };
    }
    return all;
  }

  #arrive(f: string, how: Arrival['how'], by: string | undefined): void {
    if (this.#o.merges.includes(f) && Object.hasOwn(this.#base.body, f)) this.#arrivals = { ...this.#arrivals, [f]: { count: (this.#arrivals[f]?.count ?? 0) + 1, how, ...(by ? { by } : {}) } };
  }

  #wipe(halt: 'denied'): void {
    this.#halt = halt;
    this.#cancel?.(); this.#cancel = null;
    this.#base = { revision: 0, body: {}, readOnly: null }; this.#local = {}; this.#unsure = {}; this.#held = false; this.#withdrawn = []; this.#purge = false;
    this.#conflicts = {}; this.#issues = {}; this.#changedBy = {}; this.#typed = {}; this.#from = {}; this.#arrivals = {}; this.#mine.clear(); this.#undoing.clear();
    this.#done(); this.#uncleared = !this.#erase(); this.#emit();
  }

  #erase(): boolean {
    try { this.#o.recovery?.clear(this.draftId); return true; } catch { /* Try to overwrite it instead. */ }
    try { this.#o.recovery?.store(this.draftId, ''); return true; } catch { return false; }
  }

  #persist(): void {
    if (!this.#o.recovery) { this.#kept = false; return; }
    try {
      if (!this.#inflight && !this.#dirty().length && !Object.keys(this.#typed).length) this.#o.recovery.clear(this.draftId);
      else {
        const kept: Kept = { base: this.#base, local: this.#local, inflight: this.#inflight, conflicts: this.#conflicts, typed: this.#typed, ...(Object.keys(this.#typed).length ? { from: Object.fromEntries(Object.entries(this.#from).filter(([f]) => this.#typed[f] !== undefined)) } : {}), ...(!this.#inflight && Object.keys(this.#unsure).length ? { unsure: this.#unsure } : {}), ...(this.#held ? { held: true } : {}) };
        this.#o.recovery.store(this.draftId, JSON.stringify(kept));
      }
      this.#kept = true;
      if (this.#purge) this.#purge = this.#uncleared = false;
    } catch {
      this.#kept = false;
      if (this.#purge) { this.#uncleared = !this.#erase(); this.#purge = this.#uncleared; }
    }
  }

  #load(): Kept | null {
    let text: string | null = null;
    try {
      text = this.#o.recovery?.load(this.draftId) || null;
      if (!text) return null;
      const k = JSON.parse(text) as Kept;
      const plain = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
      const op = k.inflight;
      if (Number.isInteger(k.base?.revision) && plain(k.base.body) && (k.base.readOnly == null || Array.isArray(k.base.readOnly)) && plain(k.local) && plain(k.conflicts) && (k.unsure === undefined || plain(k.unsure)) && (k.from === undefined || plain(k.from)) && Object.values(k.conflicts).every(plain)
        && plain(k.typed) && Object.values(k.typed).every(t => typeof t === 'string')
        && (op === null || (op.draftId === this.draftId && !!op.operationId && Number.isInteger(op.baseRevision) && plain(op.body)))) return k;
    } catch { /* Unreadable: fall through and say so. */ }
    this.#lostCopy = true;
    return null;
  }

  #snapshot(): SessionState {
    const unsaved = [...new Set([...this.#dirty(), ...Object.keys(this.#typed), ...Object.keys(this.#sent()), ...Object.keys(this.#unsure)])];
    const mine = unsaved.filter(f => this.#may(f)); // The rest can’t be sent whatever happens.
    const phase: Phase = this.#halt
      ?? (this.#sending ? 'saving' : this.#inflight ? 'unconfirmed' : !this.#open() ? 'read-only' : this.#refused ? 'rejected'
        : mine.some(f => !this.#conflicts[f]) ? (this.#held ? 'held' : 'waiting') : mine.length ? 'conflict' : unsaved.length ? 'held' : 'saved');
    return {
      phase, body: this.#local, saved: this.#base.body, unsure: this.#unsure, revision: this.#base.revision, readOnly: this.#base.readOnly, withdrawn: this.#withdrawn, unsaved, typed: this.#typed,
      conflicts: { ...this.#conflicts }, issues: { ...this.#issues }, changedBy: this.#changedBy, arrivals: this.#arrivals, undo: this.#undoable(),
      kept: this.#kept || !unsaved.length, lostCopy: this.#lostCopy, uncleared: this.#uncleared,
    };
  }
  #emit(): void { this.#state = this.#snapshot(); for (const l of [...this.#listeners]) l(); }
}

function put(body: Body, fieldId: string, value: Json | undefined): Body {
  const { [fieldId]: _, ...rest } = body;
  return value === undefined ? rest : { ...rest, [fieldId]: value };
}

/** Null when it isn’t text, or can’t be put together. An empty text and no text are the same start. */
function merged(...all: [base: Json | undefined, mine: Json | undefined, theirs: Json | undefined]): string | null {
  const [base, mine, theirs] = all.map(v => v === null ? '' : v);
  return typeof base === 'string' && typeof mine === 'string' && typeof theirs === 'string' ? mergeText(base, mine, theirs) : null;
}

/** Null when the server didn’t say, which must never read as “everything may be changed”. */
const listed = (draft: Draft): string[] | null => Array.isArray(draft.readOnly) ? draft.readOnly : null;
const order = (fields: string[] | null) => fields && [...new Set(fields)].sort();
