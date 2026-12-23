import type { Body, Draft, DraftGateway, Json, RecoveryStore, SaveRequest } from './contracts.ts';
import { same } from './json.ts';

export type Phase =
  | 'loading' | 'unavailable' | 'missing' | 'denied' | 'read-only'
  /** Everything on screen is stored. */
  | 'saved'
  /** Changed here, not sent yet. */
  | 'waiting'
  | 'saving'
  /** Sent, no answer. It may or may not be stored; the same operation will be repeated. */
  | 'unconfirmed'
  | 'rejected' | 'conflict';

export interface Conflict { mine: Json | undefined; theirs: Json | undefined; by?: string }

export interface SessionState {
  phase: Phase;
  /** What the person sees, including unsent work. */
  body: Body;
  /** Last acknowledged draft. */
  saved: Body;
  revision: number;
  unsaved: string[];
  /** Text in a control that isn’t a value yet, such as half a date. Kept, never sent. */
  typed: { [fieldId: string]: string };
  conflicts: { [fieldId: string]: Conflict };
  issues: { [fieldId: string]: string };
  changedBy: NonNullable<Draft['changedBy']>;
  /** False when unsent work exists and this device could not keep a copy. */
  kept: boolean;
  /** Unsent work from an earlier visit was found but couldn’t be read. */
  lostCopy: boolean;
  /** Access is gone, and this device refused to remove its copy. */
  uncleared: boolean;
}

export interface SessionOptions {
  draftId: string;
  gateway: DraftGateway;
  recovery?: RecoveryStore;
  newId?: () => string;
  /** Runs `run` after `ms`; returns a cancel function. */
  schedule?: (run: () => void, ms: number) => () => void;
}

const SETTLE_MS = 500;
const backoff = (attempt: number) => Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
const timer = (run: () => void, ms: number) => { const t = setTimeout(run, ms); return () => clearTimeout(t); };

interface Kept { base: { revision: number; body: Body }; local: Body; inflight: SaveRequest | null; conflicts: SessionState['conflicts']; typed: SessionState['typed']; /** The server refused this. Only the person may send it again. */ held?: boolean }

/** Owns one draft’s unsent work. At most one save is outstanding, and its outcome is settled before the next. */
export class DraftSession {
  readonly draftId: string;
  readonly #o: Required<Omit<SessionOptions, 'recovery'>> & Pick<SessionOptions, 'recovery'>;
  readonly #listeners = new Set<() => void>();
  #typed: SessionState['typed'] = {};
  #halt: 'loading' | 'unavailable' | 'missing' | 'denied' | 'read-only' | null = 'loading';
  #base: { revision: number; body: Body } = { revision: 0, body: {} };
  #local: Body = {};
  #inflight: SaveRequest | null = null;
  #sending = false;
  #refused = false;
  #attempts = 0;
  #closed = false;
  #kept = true;
  #lostCopy = false;
  #uncleared = false;
  #opening = false;
  #conflicts: SessionState['conflicts'] = {};
  #issues: SessionState['issues'] = {};
  #changedBy: SessionState['changedBy'] = {};
  #cancel: (() => void) | null = null;
  #state: SessionState;

  constructor(options: SessionOptions) {
    this.draftId = options.draftId;
    this.#o = { newId: () => crypto.randomUUID(), schedule: timer, ...options };
    this.#state = this.#snapshot();
  }

  get = () => this.#state;
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };

  async open(): Promise<void> {
    if (this.#closed || this.#opening || (this.#halt !== 'loading' && this.#halt !== 'unavailable')) return;
    this.#opening = true;
    this.#halt = 'loading'; this.#emit();
    const draft = await this.#read();
    this.#opening = false;
    if (this.#closed) return;
    if (draft === 'unknown') { this.#halt = 'unavailable'; return this.#emit(); }
    if (!draft) return;
    this.#halt = null;
    // Access was checked above; only now may kept work reach the screen.
    const kept = this.#load();
    if (!kept) { this.#adopt(draft); return this.#emit(); }
    this.#base = kept.base; this.#local = kept.local; this.#inflight = kept.inflight; this.#conflicts = kept.conflicts; this.#typed = kept.typed;
    if (this.#inflight) {
      await this.#send();
      return this.refresh();
    }
    this.#rebase(draft);
    if (kept.held && this.#dirty().length) this.#halt = 'read-only';
    this.#later(); this.#emit();
  }

  edit(fieldId: string, value: Json): void {
    if (this.#halt) return;
    this.#local = { ...this.#local, [fieldId]: value };
    delete this.#issues[fieldId];
    this.#refused = false;
    const conflict = this.#conflicts[fieldId];
    if (conflict) this.#conflicts[fieldId] = { ...conflict, mine: value };
    this.#later(); this.#persist(); this.#emit();
  }

  /** Marks text the person has typed but not finished, such as half a date. */
  hold(fieldId: string, text: string | null): void {
    if (this.#halt || this.#closed || (this.#typed[fieldId] ?? null) === text) return;
    const { [fieldId]: _, ...rest } = this.#typed;
    this.#typed = text === null ? rest : { ...rest, [fieldId]: text };
    this.#persist(); this.#emit();
  }

  resolve(fieldId: string, keep: 'mine' | 'theirs'): void {
    if (this.#halt || !this.#conflicts[fieldId]) return;
    delete this.#conflicts[fieldId];
    if (keep === 'theirs') this.#local = put(this.#local, fieldId, this.#base.body[fieldId]);
    this.#later(); this.#persist(); this.#emit();
  }

  dismissLostCopy(): void { this.#lostCopy = false; this.#emit(); }

  /** Ask again now: reload, repeat the outstanding operation, or send what is waiting. */
  retry(): void {
    if (this.#closed) return;
    if (this.#halt === 'unavailable') { void this.open(); return; }
    if (this.#halt === 'read-only') this.#halt = null; // The server decides again; this only allows the question.
    this.#refused = false;
    void this.#flush();
  }

  /** Bring in other people’s acknowledged work. Does nothing while a save is outstanding. */
  async refresh(): Promise<void> {
    if (this.#closed || this.#inflight || (this.#halt && this.#halt !== 'read-only')) return;
    const draft = await this.#read();
    if (this.#closed || this.#inflight || (this.#halt && this.#halt !== 'read-only') || !draft || draft === 'unknown' || draft.revision <= this.#base.revision) return;
    this.#rebase(draft); this.#later(); this.#persist(); this.#emit();
  }

  /** Stops timers. Unsent work stays in the recovery store. */
  close(): void { this.#closed = true; this.#cancel?.(); this.#cancel = null; }

  /** Sign-out: drop unsent work from this device as well as the screen. */
  forget(): void { this.close(); this.#wipe('denied'); }

  #dirty(): string[] {
    const fields = new Set([...Object.keys(this.#local), ...Object.keys(this.#base.body)]);
    return [...fields].filter(f => !same(this.#local[f], this.#base.body[f]));
  }

  #later(ms = SETTLE_MS): void {
    if (this.#inflight) return; // Its reply or retry decides what happens next.
    this.#cancel?.(); this.#cancel = null;
    if (this.#closed || this.#halt || this.#refused || !this.#dirty().some(f => !this.#conflicts[f])) return;
    this.#cancel = this.#o.schedule(() => { this.#cancel = null; void this.#flush(); }, ms);
  }

  async #flush(): Promise<void> {
    if (this.#closed || this.#halt || this.#sending) return;
    this.#cancel?.(); this.#cancel = null;
    if (!this.#inflight) {
      if (!this.#dirty().some(f => !this.#conflicts[f])) return;
      // A field awaiting a choice goes out with the stored value, so it can’t win by accident.
      let body = this.#local;
      for (const f of Object.keys(this.#conflicts)) body = put(body, f, this.#base.body[f]);
      this.#inflight = { draftId: this.draftId, operationId: this.#o.newId(), baseRevision: this.#base.revision, body };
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
      this.#base = { revision: result.revision, body: op.body };
      this.#attempts = 0; this.#issues = {};
      this.#done(); this.#later();
    } else if (result?.status === 'invalid') {
      this.#issues = { ...result.issues }; this.#refused = true;
      this.#done();
    } else if (result?.status === 'missing') {
      this.#halt = 'missing';
      this.#done();
    } else if (result?.status === 'denied') {
      // Settled: it was refused. Never repeat it, whatever the read below says.
      this.#halt = 'read-only';
      this.#done(); this.#persist();
      const draft = await this.#read();
      if (this.#closed || !draft || this.#inflight) return;
      if (draft !== 'unknown') this.#rebase(draft);
    } else if (result) {
      // Stale or mismatched: nothing was written. Find out what is there, and whether we may still look.
      const draft = await this.#read();
      if (this.#closed || draft === null || this.#inflight !== op) return;
      if (draft === 'unknown') return this.#again();
      this.#done(); this.#rebase(draft);
      this.#later(this.#attempts ? backoff(this.#attempts) : 0);
      this.#attempts++;
    } else return this.#again();
    this.#persist(); this.#emit();
  }

  #done(): void { this.#inflight = null; this.#sending = false; }

  #again(): void {
    this.#sending = false;
    this.#cancel?.();
    this.#cancel = this.#o.schedule(() => { this.#cancel = null; void this.#flush(); }, backoff(this.#attempts++));
    this.#emit();
  }

  /** Null means the session has stopped; the reason is already on screen. */
  async #read(): Promise<Draft | 'unknown' | null> {
    const result = await this.#o.gateway.read(this.draftId).catch(() => null);
    if (this.#closed) return null;
    if (!result) return 'unknown';
    if (result.status === 'ok') return result.draft;
    if (result.status === 'denied') this.#wipe('denied');
    else { this.#halt = 'missing'; this.#done(); this.#emit(); }
    return null;
  }

  #adopt(draft: Draft): void {
    this.#base = { revision: draft.revision, body: draft.body };
    this.#local = draft.body;
    this.#changedBy = draft.changedBy ?? {};
  }

  /** Three-way, field by field. Only one side changed: take it. Both did, differently: ask. */
  #rebase(draft: Draft): void {
    const before = this.#base.body, mine = this.#local, theirs = draft.body;
    let local: Body = theirs;
    const conflicts: SessionState['conflicts'] = {};
    for (const f of new Set([...Object.keys(before), ...Object.keys(mine), ...Object.keys(theirs)])) {
      if (same(mine[f], before[f]) || same(mine[f], theirs[f])) continue;
      local = put(local, f, mine[f]);
      const open = this.#conflicts[f];
      if (same(theirs[f], before[f])) { if (open) conflicts[f] = open; continue; }
      const by = draft.changedBy?.[f]?.name;
      conflicts[f] = { mine: mine[f], theirs: theirs[f], ...(by ? { by } : {}) };
    }
    this.#conflicts = conflicts;
    this.#adopt(draft);
    this.#local = local;
  }

  #wipe(halt: 'denied'): void {
    this.#halt = halt;
    this.#cancel?.(); this.#cancel = null;
    this.#base = { revision: 0, body: {} }; this.#local = {};
    this.#conflicts = {}; this.#issues = {}; this.#changedBy = {}; this.#typed = {};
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
        const kept: Kept = { base: this.#base, local: this.#local, inflight: this.#inflight, conflicts: this.#conflicts, typed: this.#typed, ...(this.#halt === 'read-only' ? { held: true } : {}) };
        this.#o.recovery.store(this.draftId, JSON.stringify(kept));
      }
      this.#kept = true;
    } catch { this.#kept = false; }
  }

  #load(): Kept | null {
    let text: string | null = null;
    try {
      text = this.#o.recovery?.load(this.draftId) || null;
      if (!text) return null;
      const k = JSON.parse(text) as Kept;
      const plain = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
      const op = k.inflight;
      if (Number.isInteger(k.base?.revision) && plain(k.base.body) && plain(k.local) && plain(k.conflicts) && Object.values(k.conflicts).every(plain)
        && plain(k.typed) && Object.values(k.typed).every(t => typeof t === 'string')
        && (op === null || (op.draftId === this.draftId && !!op.operationId && Number.isInteger(op.baseRevision) && plain(op.body)))) return k;
    } catch { /* Unreadable: fall through and say so. */ }
    this.#lostCopy = true;
    return null;
  }

  #snapshot(): SessionState {
    const unsaved = [...new Set([...this.#dirty(), ...Object.keys(this.#typed)])];
    const phase: Phase = this.#halt
      ?? (this.#sending ? 'saving' : this.#inflight ? 'unconfirmed' : this.#refused ? 'rejected'
        : unsaved.some(f => !this.#conflicts[f]) ? 'waiting' : unsaved.length ? 'conflict' : 'saved');
    return {
      phase, body: this.#local, saved: this.#base.body, revision: this.#base.revision, unsaved, typed: this.#typed,
      conflicts: { ...this.#conflicts }, issues: { ...this.#issues }, changedBy: this.#changedBy,
      kept: this.#kept || !unsaved.length, lostCopy: this.#lostCopy, uncleared: this.#uncleared,
    };
  }
  #emit(): void { this.#state = this.#snapshot(); for (const l of [...this.#listeners]) l(); }
}

function put(body: Body, fieldId: string, value: Json | undefined): Body {
  const { [fieldId]: _, ...rest } = body;
  return value === undefined ? rest : { ...rest, [fieldId]: value };
}
