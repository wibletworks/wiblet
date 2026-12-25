import type { Choice, ChoicesGateway, Field, Json, RecordSchema } from './contracts.ts';
import { same } from './json.ts';

/**
 * `failed`: the last read had no usable answer, so `choices` may be out of date. `denied`: nothing here is theirs to choose.
 * `unlisted`: this server has no list for the field.
 */
export interface ChoiceList { phase: 'reading' | 'ready' | 'failed' | 'denied' | 'unlisted'; choices: Choice[] }
export type ChoiceState = { [fieldId: string]: ChoiceList };

/** What a field’s value names, or null when nothing is chosen. */
export function namedBy(field: Field, value: Json | undefined): string | null {
  const v = field.type === 'image' ? (value as { asset?: Json } | null | undefined)?.asset : field.type === 'document' ? (value as { file?: Json } | null | undefined)?.file : value;
  return typeof v === 'string' && v ? v : null;
}

/** What one draft’s fields may point at. It never changes a value: a choice that goes away stays in the draft until the person picks another. */
export class ChoiceLists {
  readonly #o: { fields: Field[]; gateway: ChoicesGateway };
  readonly #listeners = new Set<() => void>();
  readonly #sought = new Set<string>();
  /** Pictures that a draft names, and the bytes of each once they are here. One never changes under its ID. */
  readonly #named = new Set<string>();
  readonly #pictures = new Map<string, string>();
  readonly #fetching = new Map<string, Promise<void>>();
  /** Listed, and then not there to fetch. Whoever may not see a picture can’t choose it. The next list may have it again. */
  readonly #gone = new Set<string>();
  /** The latest question for each field, and the latest one answered. */
  readonly #asked = new Map<string, number>();
  readonly #answered = new Map<string, number>();
  /** The latest question still being asked. Whoever asked an earlier one waits for this. */
  readonly #out = new Map<string, Promise<void>>();
  #state: ChoiceState;
  #closed = false;

  constructor(o: { fields: Field[]; gateway: ChoicesGateway }) {
    this.#o = { ...o };
    this.#state = Object.fromEntries(o.fields.map(f => [f.id, { phase: 'reading', choices: [] }]));
  }
  get = () => this.#state;
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  close(): void { this.#closed = true; }

  /** Fields that weren’t there when the draft was opened. Each is asked about once, now. */
  know(fields: Field[]): void {
    const fresh = fields.filter(f => !this.#o.fields.some(x => x.id === f.id));
    if (!fresh.length || this.#closed) return;
    this.#o.fields = [...this.#o.fields, ...fresh];
    this.#state = { ...this.#state, ...Object.fromEntries(fresh.map(f => [f.id, { phase: 'reading' as const, choices: [] }])) };
    for (const l of [...this.#listeners]) l();
    for (const f of fresh) void this.#read(f);
  }
  /** Ask again about names, which can be corrected at any time. Pictures never change, and can be large. */
  async readNames(): Promise<void> {
    await Promise.all(this.#o.fields.filter(f => (f.type === 'choice' || f.type === 'document') && this.#state[f.id]!.phase !== 'unlisted' && this.#asked.get(f.id) === this.#answered.get(f.id)).map(f => this.#read(f)));
  }

  /** Ask again, for one field or all of them. What is on screen stays until the answer. Done when the newest question is, not only this one. */
  async read(fieldId?: string): Promise<void> {
    await Promise.all(this.#o.fields.filter(f => !fieldId || f.id === fieldId).map(f => this.#read(f)));
  }
  /** Ask again for each list that failed, unless a question is still out. Call it whenever the server may be back. */
  recover(): void {
    for (const f of this.#o.fields) if (this.#state[f.id]!.phase === 'failed' && this.#asked.get(f.id) === this.#answered.get(f.id)) void this.#read(f);
    void this.#draw();
  }
  #read(field: Field): Promise<void> {
    const out = this.#ask(field);
    this.#out.set(field.id, out);
    return out;
  }
  async #ask(field: Field): Promise<void> {
    if (this.#closed) return;
    const turn = (this.#asked.get(field.id) ?? 0) + 1;
    this.#asked.set(field.id, turn);
    const said = await this.#o.gateway.read(field.id).catch(() => null);
    // The ones on screen come with the list, so that nothing is drawn twice.
    if (said?.status === 'ok' && field.type === 'image') { for (const c of said.choices) this.#gone.delete(c.value); await this.#fetch(said.choices); }
    if (this.#closed) return;
    if (turn !== this.#asked.get(field.id)) return this.#out.get(field.id);
    this.#answered.set(field.id, turn);
    const usable = said && (said.status !== 'ok' || field.type !== 'image' || this.#o.gateway.picture || said.choices.every(c => c.src));
    const next: ChoiceList = !usable ? { phase: 'failed', choices: this.#state[field.id]!.choices }
      : said.status === 'ok' ? { phase: 'ready', choices: field.type === 'image' ? this.#drawn(said.choices) : said.choices } : { phase: said.status, choices: [] };
    if (same(next as unknown as Json, this.#state[field.id] as unknown as Json)) return;
    this.#state = { ...this.#state, [field.id]: next };
    for (const l of [...this.#listeners]) l();
  }

  readonly #drawn = (choices: Choice[]): Choice[] => choices.filter(c => !this.#gone.has(c.value)).map(c => { const src = c.src ?? this.#pictures.get(c.value); return src === undefined ? c : { ...c, src }; });
  /** Asks for the bytes of the pictures here that a draft names, each once. One that doesn’t come is asked for again by recover. */
  async #fetch(choices: Choice[]): Promise<void> {
    if (this.#closed) return;
    await Promise.all(choices.filter(c => this.#named.has(c.value) && !c.src && !this.#pictures.has(c.value)).map(({ value }) => {
      const out = this.#fetching.get(value) ?? (async () => {
        const src = await this.#o.gateway.picture?.(value).catch(() => undefined);
        if (src) this.#pictures.set(value, src); else if (src === null) this.#gone.add(value);
        this.#fetching.delete(value);
      })();
      this.#fetching.set(value, out);
      return out;
    }));
  }
  async #draw(): Promise<void> {
    const images = this.#o.fields.filter(f => f.type === 'image');
    await this.#fetch(images.flatMap(f => this.#state[f.id]!.choices));
    if (this.#closed) return;
    const next = { ...this.#state, ...Object.fromEntries(images.map(f => [f.id, { ...this.#state[f.id]!, choices: this.#drawn(this.#state[f.id]!.choices) }])) };
    if (images.every(f => same(next[f.id] as unknown as Json, this.#state[f.id] as unknown as Json))) return;
    this.#state = next;
    for (const l of [...this.#listeners]) l();
  }

  /** The draft names something this list doesn’t have, so one of them is newer. Look once for each such value. A picture’s bytes are asked for once a draft names it. */
  see(fieldId: string, value: string | null): void {
    const list = this.#state[fieldId], key = `${fieldId}\n${value}`;
    if (!value || !list) return;
    const image = this.#o.fields.some(f => f.id === fieldId && f.type === 'image');
    if (image) this.#named.add(value);
    if (!['ready', 'denied'].includes(list.phase)) return;
    const has = list.choices.find(c => c.value === value);
    if (has) { this.#sought.delete(key); if (image && !has.src) void this.#draw(); return; }
    if (this.#sought.has(key)) return;
    this.#sought.add(key);
    void this.read(fieldId);
  }
}

/** The schema with the server’s lists in it. Its own options stand only where the server has no list. */
export function withChoices(schema: RecordSchema, lists: ChoiceState): RecordSchema {
  return { ...schema, fields: schema.fields.map(f => {
    const list = lists[f.id];
    return !list || list.phase === 'unlisted' || !('options' in f) ? f : { ...f, options: list.choices } as Field;
  }) };
}

/** The schema with these fields as they are now, and at its end any it lacked. Its own lists stay: a field comes without one. */
export function withFields(schema: RecordSchema, given: Field[] = []): RecordSchema {
  const now = (f: Field): Field => { const g = given.find(x => x.id === f.id); return !g ? f : 'options' in f && 'options' in g ? { ...g, options: f.options } as Field : g; };
  return { ...schema, fields: [...schema.fields.map(now), ...given.filter(g => !schema.fields.some(f => f.id === g.id))] };
}

/** The schema with the names a comparison or a fixed copy came with, before any of its own. */
export function withNames(schema: RecordSchema, names: { [fieldId: string]: { [id: string]: string } } | undefined): RecordSchema {
  return !names ? schema : { ...schema, fields: schema.fields.map(f => {
    const given = names[f.id];
    return !given || !('options' in f) ? f : { ...f, options: [...Object.entries(given).map(([value, label]) => ({ value, label })), ...f.options.filter(o => !Object.hasOwn(given, o.value))] } as Field;
  }) };
}

/** What to say beside the field, if anything. */
export function choiceNote({ phase, choices }: ChoiceList, value: string | null, locked: boolean): { text: string; retry?: boolean } | null {
  if (phase === 'ready' && value && !choices.some(c => c.value === value)) return { text: `What was chosen here isn’t available to you. It may have been removed.${locked ? '' : ' It stays until you choose another.'}` };
  if (locked) return phase === 'failed' && value && !choices.some(c => c.value === value) ? { text: 'Can’t show what was chosen here now. The server didn’t answer.', retry: true } : null;
  switch (phase) {
    case 'reading': return { text: 'Reading what you can choose…' };
    case 'failed': return { text: choices.length ? 'This list may be out of date. The server didn’t answer.' : 'Can’t read what you can choose here. Your draft keeps what it has.', retry: true };
    case 'denied': return { text: 'You can’t choose from this list. Your draft keeps what it has.' };
    case 'unlisted': return { text: 'This server has no list to choose from, so these are built-in examples. It doesn’t check your choice.' };
  }
  return choices.length ? null : { text: 'There is nothing to choose from yet.' };
}
