import type { Connection, Picture, SiteContent } from './connection.ts';

type Listener = () => void;
class Told {
  readonly #listeners = new Set<Listener>();
  subscribe = (l: Listener) => { this.#listeners.add(l); return () => { this.#listeners.delete(l); }; };
  protected tell(): void { for (const l of [...this.#listeners]) l(); }
}

/** `content` is undefined until it has been read once, and null on a server that has no such answer. `failed`: the last try had none, so what is here may be out of date. */
export interface SiteState { content: SiteContent | null | undefined; failed: boolean }
/** Everything this person may read, and whether it is still so. What is here stays until something newer has come. */
export class SiteStore extends Told {
  readonly pictures: Pictures;
  readonly #link: Pick<Connection, 'site' | 'picture'>;
  #state: SiteState = { content: undefined, failed: false };
  #asked = 0; #answered = 0; #out = 0;
  constructor(link: Pick<Connection, 'site' | 'picture'>) { super(); this.#link = link; this.pictures = new Pictures(id => link.picture(id)); }
  get = () => this.#state;
  /** Asks again. Without `now`, not while a question is still out. */
  async read(now = true): Promise<void> {
    if (this.#state.content === null || (!now && this.#out)) return;
    const turn = ++this.#asked;
    this.#out++;
    const said = await this.#link.site(this.#state.content?.mark).catch(() => undefined);
    this.#out--;
    if (turn < this.#answered) return;
    this.#answered = turn;
    const next: SiteState = said === undefined ? { ...this.#state, failed: true } : { content: said === 'same' ? this.#state.content : said, failed: false };
    if (next.content !== this.#state.content) this.pictures.again();
    if (next.content === this.#state.content && next.failed === this.#state.failed) return;
    this.#state = next;
    this.tell();
  }
}

/** The pictures that pages have needed. Each is asked for once, because what an ID shows never changes. It tells when one came too late for the page that wanted it. */
export class Pictures extends Told {
  readonly #get: (id: string) => Promise<Picture | null>;
  readonly #found = new Map<string, Picture | null>();
  readonly #failed = new Set<string>();
  readonly #out = new Map<string, Promise<void>>();
  readonly #names = new Map<string, string>();
  readonly #stands = new Map<string, string>();
  #late = 0;
  constructor(get: (id: string) => Promise<Picture | null>) { super(); this.#get = get; }
  /** Goes up each time some came too late, so that whoever drew without them can draw again. */
  count = () => this.#late;
  /** Null when this person may not see it. */
  peek(id: string): Picture | null | 'reading' | 'failed' { return this.#found.get(id) ?? (this.#found.has(id) ? null : this.#failed.has(id) ? 'failed' : 'reading'); }
  /** What stands for a picture in a page, in place of its bytes: short, the same each time, and an address like the ones a template gets anywhere else. */
  standIn(id: string): string { const name = this.#names.get(id) ?? `data:image/x-wiblet,${this.#names.size}-end`; this.#names.set(id, name); this.#stands.set(name, id); return name; }
  /** The bytes that it stands for, if they are here. */
  behind(standIn: string): string | undefined { const id = this.#stands.get(standIn), found = id === undefined ? null : this.peek(id); return found && typeof found === 'object' ? found.src : undefined; }
  /** Asks again about those that were refused or had no answer, the next time a page wants them. */
  again(): void { this.#failed.clear(); for (const [id, p] of this.#found) if (!p) this.#found.delete(id); }
  /** Done when all of these have an answer, or after `patience`. Then it tells, once the rest have come. */
  async want(ids: Iterable<string>, patience = 600): Promise<void> {
    const waiting = [...new Set(ids)].filter(id => !this.#found.has(id) && !this.#failed.has(id)).map(id => {
      const out = this.#out.get(id) ?? this.#get(id).then(p => { this.#found.set(id, p); }, () => { this.#failed.add(id); }).finally(() => { this.#out.delete(id); });
      this.#out.set(id, out);
      return out;
    });
    if (!waiting.length) return;
    const all = Promise.all(waiting).then(() => true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = await Promise.race([all, new Promise<false>(late => { timer = setTimeout(() => late(false), patience); })]);
    clearTimeout(timer);
    if (!soon) void all.then(() => { this.#late++; this.tell(); });
  }
}
