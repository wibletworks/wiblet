import type { Choice, ChoicesGateway, ChoicesResult, Field, Json, RecordSchema } from './contracts.ts';
import { same } from './json.ts';

/**
 * `failed`: the last read had no usable answer, so `choices` may be out of date. `denied`: nothing here is theirs to choose.
 * `unlisted`: this server has no lists.
 */
export interface ChoiceList { phase: 'reading' | 'ready' | 'failed' | 'denied' | 'unlisted'; choices: Choice[] }
export type ChoiceState = { [fieldId: string]: ChoiceList };

/** What a field’s value names, or null when nothing is chosen. */
export function namedBy(field: Field, value: Json | undefined): string | null {
  const v = field.type === 'image' ? (value as { asset?: Json } | null | undefined)?.asset : value;
  return typeof v === 'string' && v ? v : null;
}

/** What one draft’s fields may point at. It never changes a value: a choice that goes away stays in the draft until the person picks another. */
export class ChoiceLists {
  readonly #o: { fields: Field[]; gateway: ChoicesGateway };
  readonly #listeners = new Set<() => void>();
  readonly #sought = new Set<string>();
  #asked = 0;
  #answered = 0;
  #state: ChoiceState;
  #closed = false;

  constructor(o: { fields: Field[]; gateway: ChoicesGateway }) {
    this.#o = o;
    this.#state = Object.fromEntries(o.fields.map(f => [f.id, { phase: 'reading', choices: [] }]));
  }
  get = () => this.#state;
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  close(): void { this.#closed = true; }

  /** Ask again. What is on screen stays until the answer. */
  async read(): Promise<void> {
    if (this.#closed) return;
    const turn = ++this.#asked;
    const said = await this.#o.gateway.read().catch(() => null);
    if (this.#closed || turn !== this.#asked) return;
    this.#answered = turn;
    const next = Object.fromEntries(this.#o.fields.map(f => [f.id, this.#next(f, said)]));
    if (same(next as unknown as Json, this.#state as unknown as Json)) return;
    this.#state = next;
    for (const l of [...this.#listeners]) l();
  }
  /** Ask again after a failure, unless a question is still out. Call it whenever the server may be back. */
  recover(): void {
    if (this.#asked === this.#answered && Object.values(this.#state).some(l => l.phase === 'failed')) void this.read();
  }
  #next(field: Field, said: ChoicesResult | null): ChoiceList {
    if (said && said.status !== 'ok') return { phase: said.status, choices: [] };
    const choices = said?.choices[field.id];
    if (said && !choices) return { phase: 'denied', choices: [] };
    if (!choices || (field.type === 'image' && !choices.every(c => c.src))) return { phase: 'failed', choices: this.#state[field.id]!.choices };
    return { phase: 'ready', choices };
  }

  /** The draft names something this list doesn’t have, so one of them is newer. Look once for each such value. */
  see(fieldId: string, value: string | null): void {
    const list = this.#state[fieldId], key = `${fieldId}\n${value}`;
    if (!value || !list || !['ready', 'denied'].includes(list.phase)) return;
    if (list.choices.some(c => c.value === value)) { this.#sought.delete(key); return; }
    if (this.#sought.has(key)) return;
    this.#sought.add(key);
    void this.read();
  }
}

/** The schema with the server’s lists in it. Its own options stand only where the server has no list. */
export function withChoices(schema: RecordSchema, lists: ChoiceState): RecordSchema {
  return { ...schema, fields: schema.fields.map(f => {
    const list = lists[f.id];
    return !list || list.phase === 'unlisted' || !('options' in f) ? f : { ...f, options: list.choices } as Field;
  }) };
}

/** What to say beside the field, if anything. */
export function choiceNote({ phase, choices }: ChoiceList, value: string | null, locked: boolean): { text: string; retry?: boolean } | null {
  if (phase === 'ready' && value && !choices.some(c => c.value === value)) return { text: `What was chosen here isn’t available to you. It may have been removed.${locked ? '' : ' It stays until you choose another.'}` };
  if (locked) return null;
  switch (phase) {
    case 'reading': return { text: 'Reading what you can choose…' };
    case 'failed': return { text: choices.length ? 'This list may be out of date. The server didn’t answer.' : 'Can’t read what you can choose here. Your draft keeps what it has.', retry: true };
    case 'denied': return { text: 'You can’t choose from this list. Your draft keeps what it has.' };
    case 'unlisted': return { text: 'This server has no list to choose from, so these are built-in examples. It doesn’t check your choice.' };
  }
  return choices.length ? null : { text: 'There is nothing to choose from yet.' };
}
