import { ChoiceLists, DraftSession, type Field } from '../src/index.ts';
import type { Connection } from './connection.ts';
import { tellOthers } from './elsewhere.ts';

/** Fields that point at something, and long texts, in which two people’s words are put together. */
export const pointing = (fields: Field[]) => fields.filter(f => 'options' in f);
export const longTexts = (fields: Field[]) => fields.filter(f => f.type === 'long-text').map(f => f.id);
/** One entry that is open for changes. */
export interface OpenDraft { entry: string; collection: string; session: DraftSession; choices: ChoiceLists }

/** The drafts someone changes on one page, which can be of several entries. Each saves by itself, and all stay open until the page is left, so that nothing is cut off when they go on to the next. */
export class OpenDrafts {
  readonly #link: Connection;
  readonly #person: string;
  readonly #open = new Map<string, OpenDraft & { stop(): void }>();
  readonly #listeners = new Set<() => void>();
  #count = 0;
  #closed = false;
  constructor(link: Connection, person: string) { this.#link = link; this.#person = person; }
  subscribe = (f: () => void) => { this.#listeners.add(f); return () => { this.#listeners.delete(f); }; };
  /** Goes up at each change in any of them. */
  count = () => this.#count;
  get = (entry: string): OpenDraft | undefined => this.#open.get(entry);
  all = (): OpenDraft[] => [...this.#open.values()];
  /** Opens one, unless it is open already. */
  open(entry: string, collection: string, fields: Field[]): void {
    if (this.#closed || this.#open.has(entry)) return;
    const { gateway, recovery, choices: lists } = this.#link.open(entry, entry);
    const session = new DraftSession({ draftId: entry, gateway, recovery, merges: longTexts(fields) }), choices = new ChoiceLists({ fields: pointing(fields), gateway: lists });
    const quiet = tellOthers(this.#person, entry, session), heard = session.subscribe(this.#changed);
    this.#open.set(entry, { entry, collection, session, choices, stop: () => { heard(); quiet(); session.close(); choices.close(); } });
    this.#changed();
    void session.open(); void choices.read();
  }
  /** The fields that the entries of a collection have by now. */
  know(collection: string, fields: Field[]): void { for (const o of this.#open.values()) if (o.collection === collection) { o.session.merge(longTexts(fields)); o.choices.know(pointing(fields)); } }
  /** Asks the server for what others did meanwhile. */
  look(): void { for (const { session, choices } of this.#open.values()) { void session.refresh(); choices.recover(); void choices.readNames(); } }
  /** Whether closing the tab now would lose something. */
  unsaved = (): boolean => this.all().some(({ session }) => session.get().unsaved.length > 0);
  /** What isn’t saved stays in this tab, and comes back when that entry is opened again. */
  close(): void { this.#closed = true; for (const { stop } of this.#open.values()) stop(); this.#open.clear(); this.#listeners.clear(); }
  #changed = (): void => { this.#count++; for (const f of [...this.#listeners]) f(); };
}
