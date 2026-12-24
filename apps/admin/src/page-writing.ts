import type { Occurrence, RecordSchema } from './contracts.ts';
import { accessOf, type DraftSession, type SessionState } from './draft-session.ts';
import type { FromFrame, ToFrame } from './preview-bridge.ts';
import { follow, mergeText } from './text-merge.ts';

/** The texts someone may type on the page now, by field ID. A field that isn’t here can’t be, whatever the page says. */
export type Texts = { [fieldId: string]: string };
export function textsOf(schema: RecordSchema, state: SessionState): Texts {
  if (['loading', 'unavailable', 'missing', 'denied'].includes(state.phase)) return {}; // There may be words to copy, but nowhere to put new ones.
  return Object.fromEntries(schema.fields.filter(f => (f.type === 'text' || f.type === 'long-text') && accessOf(state, f.id) === 'edit').map(f => [f.id, String(state.body[f.id] ?? '').replace(/\r\n?/g, '\n')]));
}
/** Texts with several lines. */
export const longOf = (schema: RecordSchema): string[] => schema.fields.filter(f => f.type === 'long-text').map(f => f.id);

export interface PageWritingOptions {
  /** Fields where two people’s words are put together, and which may have lines. */
  long(): string[];
  /** What the draft was last known to hold in this field. */
  saved(fieldId: string): string;
  session: Pick<DraftSession, 'edit' | 'clash' | 'compose' | 'leave'>;
  /** Read afresh every time: it is what decides whether a text may be typed, and what it is now. */
  texts(): Texts;
  /** Whether typing may begin at all now. It doesn’t end what has begun. */
  open(): boolean;
  send(m: Extract<ToFrame, { type: 'text' | 'shared' | 'stop' }>): void;
  /** Someone has begun, in one field of an area that leads to these. `late`: someone else’s text had taken the place of what they began on. */
  onBegin(at: { fieldIds: string[]; fieldId: string; late: boolean }): void;
  onEnd(fieldId: string): void;
}

/**
 * The admin’s side of a text being typed on the page. The frame says what was typed. This decides whether it may start,
 * which field it is, and what becomes of it when someone else changes the same field. Only the draft session writes.
 */
export class PageWriting {
  readonly #o: PageWritingOptions;
  /** `last` is the text the frame last had. `told` is what it was sent in its place and hasn’t confirmed. */
  #at: { n: number; occurrence: string; part: string | null; fieldId: string; last: string; from: number; to: number; composing: boolean; told: string | null } | null = null;
  /** Nothing up to this number is listened to any more. */
  #over = 0;

  constructor(options: PageWritingOptions) { this.#o = options; }

  get fieldId(): string | null { return this.#at?.fieldId ?? null; }

  /** `listed` is what the admin listed on the page this was typed on. Leave it out when that isn’t one where anything may be typed, or an older one. */
  hear(m: Extract<FromFrame, { type: 'write' }>, listed: Occurrence[] | undefined): void {
    if (m.n <= this.#over) return;
    if (!this.#at || m.n > this.#at.n) {
      const o = listed?.find(x => x.id === m.occurrence);
      const fieldId = m.part ?? (o?.fieldIds.length === 1 ? o.fieldIds[0]! : null);
      this.#end();
      if (!this.#o.open() || !o || fieldId === null || !o.fieldIds.includes(fieldId) || !Object.hasOwn(this.#o.texts(), fieldId)) { this.#over = m.n; return this.#o.send({ type: 'stop', n: m.n, drop: true }); }
      this.#at = { n: m.n, occurrence: m.occurrence, part: m.part, fieldId, last: m.drawn, from: 0, to: 0, composing: false, told: null };
      const now = this.#o.texts()[fieldId];
      this.#o.onBegin({ fieldIds: o.fieldIds, fieldId, late: now !== m.drawn && now === this.#o.saved(fieldId) });
    }
    const at = this.#at!;
    if (m.n !== at.n || m.occurrence !== at.occurrence || m.part !== at.part) return;
    if (m.composing !== at.composing) { at.composing = m.composing; this.#o.session.compose(m.composing ? at.fieldId : null); }
    const now = this.#o.texts()[at.fieldId], { last } = at;
    if (now === undefined) return this.stop();
    Object.assign(at, { last: m.text, from: m.from, to: m.to, told: null });
    if (m.text !== last && m.text !== now) {
      // Another text can get here while a letter is on its way. Then the letter was typed over an older one, and mustn’t replace the newer.
      const other = now !== last && now === this.#o.saved(at.fieldId); // Someone else’s is saved. The person’s own, typed at the side a moment ago, isn’t yet.
      const both = now === last ? m.text : mergeText(last, m.text, now), next = both ?? now;
      if (other && (both === null || !this.#o.long().includes(at.fieldId))) this.#o.session.clash(at.fieldId, m.text); else if (next !== now) this.#o.session.edit(at.fieldId, next);
    }
    this.look();
  }

  /** The draft or the person’s access may have changed. Keeps the words on the page the same as the draft’s, or ends. */
  look(): void {
    const at = this.#at;
    if (!at) return;
    const now = this.#o.texts()[at.fieldId];
    if (now === undefined || (!this.#o.long().includes(at.fieldId) && /[\n\r\t\f]/.test(now))) return this.stop(); // A short text with lines in it, which only a program can send, isn’t for one line on a page.
    if (at.composing || now === at.last || now === at.told) return;
    at.told = now;
    const to = follow(at.last, now, at.to);
    this.#o.send({ type: 'text', n: at.n, was: at.last, text: now, from: at.from === at.to ? to : follow(at.last, now, at.from, true), to });
  }

  /** Someone else’s words may be in this text now. */
  share(fieldId: string): void { if (this.#at?.fieldId === fieldId) this.#o.send({ type: 'shared', n: this.#at.n }); }

  done(n: number): void { if (this.#at?.n === n) this.#end(); }

  /** The person has gone elsewhere. Their last letters may still be on the way, so it is over only once the frame says so. */
  leave(): void { if (this.#at) this.#o.send({ type: 'stop', n: this.#at.n, drop: false }); }

  /** Ends it now, because nothing more may be written. What was typed before is in the draft session. */
  stop(): void {
    if (!this.#at) return;
    this.#o.send({ type: 'stop', n: this.#at.n, drop: true });
    this.#end();
  }

  #end(): void {
    const at = this.#at;
    if (!at) return;
    this.#at = null; this.#over = at.n;
    if (at.composing) this.#o.session.compose(null);
    this.#o.session.leave(at.fieldId);
    this.#o.onEnd(at.fieldId);
  }
}
