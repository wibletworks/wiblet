import { isDocument, type Documents } from './document-connection.ts';
import type { Pictures } from './picture-connection.ts';
import { Unusable } from './shrink.ts';

/** `unclear`: it may have been added, and asking again can’t add it twice. */
export interface Upload { key: string; name: string; /** It goes to the documents. */ document?: true; state: 'waiting' | 'preparing' | 'sending' | 'added' | 'refused' | 'unclear'; problem?: string; /** What it is now. */ id?: string; /** What to know about one that was added. */ note?: string }
const over = (u: Upload) => ['added', 'refused', 'unclear'].includes(u.state);

/** What a file’s picture is called to begin with. */
export const nameOf = (file: string, unnamed = 'Picture') => file.replace(/\.[a-z0-9]{1,5}$/i, '').trim().slice(0, 200).replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Surrogate}]/gu, ' ').trim() || unnamed;

/** Files on their way to the server, one after another. It outlives the screen that started it, so leaving that loses nothing and can’t add one twice. */
export class Uploads {
  readonly #o: { pictures: Pick<Pictures, 'add'>; documents?: Pick<Documents, 'add'>; prepare(file: File): Promise<Blob> };
  readonly #listeners = new Set<() => void>();
  readonly #files = new Map<string, { file: File; ready?: Blob }>();
  #list: readonly Upload[] = [];
  /** A document can take minutes, and nobody waits with a picture for that. */
  readonly #turns = { document: Promise.resolve(), picture: Promise.resolve() };
  constructor(o: { pictures: Pick<Pictures, 'add'>; documents?: Pick<Documents, 'add'>; prepare(file: File): Promise<Blob> }) { this.#o = o; }
  get = () => this.#list;
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  #say(list: readonly Upload[]) { this.#list = list; for (const l of [...this.#listeners]) l(); }
  #set(key: string, now: Pick<Upload, 'state' | 'problem' | 'id' | 'note'>) { this.#say(this.#list.map(u => u.key === key ? { key, name: u.name, ...(u.document ? { document: true as const } : {}), ...now } : u)); }

  /** Gives each one’s key, which is also the ID of its request. A document is only taken where `documents` says so: a place for a picture has no use for one. */
  add(files: File[], documents = false): string[] {
    const fresh = files.map(file => ({ key: crypto.randomUUID() as string, file, ...(documents && this.#o.documents && isDocument(file) ? { document: true as const } : {}) }));
    for (const { key, file } of fresh) this.#files.set(key, { file });
    this.#say([...this.#list, ...fresh.map(({ key, file, ...what }) => ({ key, name: nameOf(file.name, what.document && 'Document'), ...what, state: 'waiting' as const }))]);
    for (const { key } of fresh) this.#queue(key);
    return fresh.map(f => f.key);
  }
  /** Once more, for one that had no clear answer. */
  again(key: string): void {
    if (this.#list.find(u => u.key === key)?.state !== 'unclear') return;
    this.#set(key, { state: 'waiting' });
    this.#queue(key, true);
  }
  /** Takes away those that are done or refused. One that may have been added stays, or nobody could ask again. */
  clear(): void { this.#say(this.#list.filter(u => !over(u) || u.state === 'unclear')); }

  #queue(key: string, repeat = false) { const line = this.#list.find(u => u.key === key)!.document ? 'document' : 'picture'; this.#turns[line] = this.#turns[line].then(() => this.#send(key, repeat)); }
  async #send(key: string, repeat: boolean): Promise<void> {
    const held = this.#files.get(key)!, { name, document } = this.#list.find(u => u.key === key)!;
    if (document) { // It goes as it is, so it has to be there still. Sending one that isn’t looks as if nobody answered.
      if (!await held.file.slice(0, 1).arrayBuffer().then(() => true, () => false)) { this.#files.delete(key); return this.#set(key, { state: 'refused', problem: `This file was changed or moved after you chose it. ${repeat ? 'Look under Documents whether it is there, or choose it again.' : 'Choose it again.'}` }); }
      held.ready = held.file;
    }
    if (!held.ready) {
      this.#set(key, { state: 'preparing' });
      try { held.ready = await this.#o.prepare(held.file); }
      catch (error) { this.#files.delete(key); return this.#set(key, { state: 'refused', problem: error instanceof Unusable ? error.message : 'This browser couldn’t get it ready. Try again, or use another program to save it as a JPEG.' }); }
    }
    this.#set(key, { state: 'sending' });
    const said = await (document ? this.#o.documents! : this.#o.pictures).add(held.ready, name, key);
    // Being denied a repeat says nothing about the first try.
    if (said.status === 'unknown' || (said.status === 'denied' && repeat)) return this.#set(key, { state: 'unclear' });
    this.#files.delete(key);
    if (said.status === 'added') return this.#set(key, { state: 'added', id: said.id, ...('words' in said && said.words ? { note: 'It has text in it, which each visitor sees in a font of their own computer. To keep its look, turn the text into outlines in your drawing program and add it again.' } : {}) });
    this.#set(key, { state: 'refused', problem: said.status === 'denied' ? 'You can’t add to Media now. Ask a site administrator.' : said.status === 'refused' && said.message || 'That wasn’t accepted. Choose the file again.' });
  }
}
