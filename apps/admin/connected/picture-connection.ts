import type { Connection } from './connection.ts';

/** Where a draft uses a picture now. An empty title isn’t set, or isn’t this person’s to see. */
export interface PictureUse { id: string; collection?: string; field: string; title: string }
export interface Words { label: string; credit: string; /** A suggested description. Each use has its own. */ alt: string }
/** A picture without its bytes. The optional parts are only known of one that someone added here. */
export interface Picture extends Words { id: string; /** Of its words. */ revision: number; type?: string; width?: number; height?: number; bytes?: number; at?: string; by?: string; uses: PictureUse[] }
/** `pictures` holds what this person may use. Nothing says that there are others. */
export interface Library { mayAdd: boolean; pictures: Picture[] }
/** `unknown`: it may have been added. The same file, name and operation ID can’t add it twice. */
export type Added = { status: 'added'; id: string; /** A drawing with text in it, which each visitor sees in a font of their own. */ words?: true } | { status: 'refused'; message?: string } | { status: 'denied' | 'unknown' };
export type Corrected = { status: 'saved' | 'stale' | 'denied' | 'unknown' } | { status: 'invalid'; issues: { [part: string]: string } };
export interface Pictures {
  /** Rejects when we can’t tell. */
  list(): Promise<Library>;
  /** Its `data:` URL. A few at a time, and one that was read lately isn’t asked for again. Rejects when there is no answer. */
  read(id: string): Promise<string>;
  add(file: Blob, name: string, operationId: string): Promise<Added>;
  /** Safe to repeat. */
  correct(id: string, base: number, words: Words): Promise<Corrected>;
}

const AT = '/api/pictures', ONCE = 4, HELD = 60_000_000;
const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,100}$/.test(v);
const all = (v: { [k: string]: unknown }, type: string, ...keys: string[]) => keys.every(k => typeof v[k] === type), maybe = (v: { [k: string]: unknown }, type: string, ...keys: string[]) => keys.every(k => v[k] === undefined || typeof v[k] === type);
const isUse = (v: unknown): v is PictureUse => plain(v) && isId(v.id) && all(v, 'string', 'field', 'title') && maybe(v, 'string', 'collection');
const isPicture = (v: unknown): v is Picture => plain(v) && isId(v.id) && all(v, 'string', 'label', 'credit', 'alt') && Number.isInteger(v.revision) && maybe(v, 'string', 'type', 'at', 'by') && maybe(v, 'number', 'width', 'height', 'bytes')
  && (v.at === undefined || !Number.isNaN(Date.parse(String(v.at)))) && Array.isArray(v.uses) && v.uses.every(isUse);

/** The requests about pictures, by the rules of the connection they go through. They end with it. */
export function pictureConnection(link: Pick<Connection, 'exchange'>): Pictures {
  const known = new Map<string, string>(), out = new Map<string, Promise<string>>(), waiting: (() => void)[] = [];
  let busy = 0, held = 0;
  async function ask(id: string): Promise<string> {
    if (busy >= ONCE) await new Promise<void>(go => { waiting.push(go); }); else busy++;
    try {
      const { status, said } = await link.exchange(`${AT}/${encodeURIComponent(id)}`);
      if (status !== 200 || !plain(said) || said.id !== id || typeof said.src !== 'string' || !said.src.startsWith('data:image/')) throw new Error('Unexpected picture answer');
      known.set(id, said.src); held += said.src.length;
      for (const [old, src] of known) { if (held <= HELD || old === id) break; known.delete(old); held -= src.length; } // The oldest first.
      return said.src;
    } finally { out.delete(id); const next = waiting.shift(); if (next) next(); else busy--; }
  }
  return {
    async list() {
      const { status, said } = await link.exchange(AT);
      if (status !== 200 || !plain(said) || typeof said.mayAdd !== 'boolean' || !Array.isArray(said.pictures) || !said.pictures.every(isPicture)) throw new Error('Unexpected list of pictures');
      return { mayAdd: said.mayAdd, pictures: said.pictures };
    },
    read(id) {
      const src = known.get(id), asked = src ? Promise.resolve(src) : out.get(id) ?? ask(id);
      if (!src) out.set(id, asked);
      return asked;
    },
    async add(file, name, operationId) {
      try {
        const { status, said } = await link.exchange(`${AT}?${new URLSearchParams({ name, operationId })}`, { file });
        if (status === 201 && plain(said) && isId(said.id)) return { status: 'added', id: said.id, ...(said.words === true ? { words: true } : {}) };
        if (status === 403 && plain(said) && said.error === 'denied') return { status: 'denied' };
        return [409, 413, 422].includes(status) ? { status: 'refused', ...(plain(said) && typeof said.message === 'string' ? { message: said.message } : {}) } : { status: 'unknown' };
      } catch { return { status: 'unknown' }; }
    },
    async correct(id, base, { label, credit, alt }) {
      try {
        const { said } = await link.exchange(`${AT}/${encodeURIComponent(id)}`, { json: { base, label, credit, alt } });
        if (plain(said)) switch (said.status) {
          case 'saved': case 'stale': case 'denied': return { status: said.status };
          case 'invalid': return { status: 'invalid', issues: Object.fromEntries(Object.entries(Object(said.issues)).filter((e): e is [string, string] => typeof e[1] === 'string')) };
        }
      } catch { /* As any answer we don’t understand. */ }
      return { status: 'unknown' };
    },
  };
}
