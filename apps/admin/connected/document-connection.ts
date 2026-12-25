import type { Connection } from './connection.ts';
import type { Corrected, PictureUse } from './picture-connection.ts';

/** Where a draft uses a document now. `away`: in something that an owner put away. */
export interface DocumentUse extends PictureUse { away?: true }
export interface Document { id: string; label: string; /** Of its name. */ revision: number; /** The ending of its file. */ type: string; bytes: number; at: string; by?: string; /** This person may take it out. Then `used` counts places that they can’t see too. */ mayRemove: boolean; used?: boolean; uses: DocumentUse[] }
/** `documents` holds what this person may use. Nothing says that there are others. */
export interface Shelf { mayAdd: boolean; limits: { each: number; all: number }; documents: Document[] }
/** `unknown`: it may have been added. The same file, name and operation ID can’t add it twice. */
export type AddedDocument = { status: 'added'; id: string } | { status: 'refused'; message?: string } | { status: 'denied' | 'unknown' };
/** `more`: something else that this person can’t see uses it as well. */
export type Removed = { status: 'removed' | 'denied' | 'unknown' } | { status: 'used'; uses: DocumentUse[]; more: boolean };
export interface Documents {
  /** Rejects when we can’t tell. */
  list(): Promise<Shelf>;
  add(file: Blob, name: string, operationId: string): Promise<AddedDocument>;
  /** Safe to repeat. */
  rename(id: string, base: number, label: string): Promise<Corrected>;
  /** Safe to repeat. */
  remove(id: string): Promise<Removed>;
}

const AT = '/api/documents';
/** The address of the file itself, for a link. */
export const fileOf = (id: string) => `${AT}/${encodeURIComponent(id)}/file`;
export const sized = (bytes: number, round = Math.round) => bytes >= 1e6 ? `${round(bytes / 1e5) / 10} MB` : `${Math.max(1, round(bytes / 1000))} kB`;
/** What the server takes, by the ending of the file, and what people call it. The server looks inside, whatever it is called. */
export const KINDS: { [ending: string]: string } = { pdf: 'PDF', docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint', odt: 'Text (ODT)', ods: 'Spreadsheet (ODS)', odp: 'Slides (ODP)' };
export const isDocument = (file: { name: string; type?: string }) => file.type === 'application/pdf' || /\.(pdf|do[ct][xm]?|xl[st][xmb]?|p[po][tms][xm]?|od[tsp]|rtf|pages|numbers|key)$/i.test(file.name);

const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,100}$/.test(v), text = (v: unknown) => typeof v === 'string', perhaps = (v: unknown) => v === undefined || text(v);
const isUse = (v: unknown): v is DocumentUse => plain(v) && isId(v.id) && text(v.field) && text(v.title) && perhaps(v.collection);
const isOne = (v: unknown): v is Document => plain(v) && isId(v.id) && text(v.label) && Number.isInteger(v.revision) && text(v.type) && typeof v.bytes === 'number' && !Number.isNaN(Date.parse(String(v.at))) && perhaps(v.by) && typeof v.mayRemove === 'boolean' && Array.isArray(v.uses) && v.uses.every(isUse);

/** The requests about documents, by the rules of the connection they go through. They end with it. */
export function documentConnection(link: Pick<Connection, 'exchange'>): Documents {
  let most: number | undefined;
  const list = async (): Promise<Shelf> => {
    const { status, said } = await link.exchange(AT);
    if (status !== 200 || !plain(said) || typeof said.mayAdd !== 'boolean' || !Array.isArray(said.documents) || !said.documents.every(isOne) || !plain(said.limits) || typeof said.limits.each !== 'number' || typeof said.limits.all !== 'number') throw new Error('Unexpected list of documents');
    most = said.limits.each;
    return { mayAdd: said.mayAdd, limits: { each: said.limits.each, all: said.limits.all }, documents: said.documents };
  };
  return {
    list,
    async add(file, name, operationId) {
      try {
        // The server says so too, but only once all of it has come.
        const limit = most ?? (await list()).limits.each;
        if (file.size > limit) return { status: 'refused', message: `A document can take up ${sized(limit)} at most, and this one takes ${sized(file.size, Math.ceil)}. Many programs can save a PDF smaller, for example for the web.` };
        const { status, said } = await link.exchange(`${AT}?${new URLSearchParams({ name, operationId })}`, { file });
        if (status === 201 && plain(said) && isId(said.id)) return { status: 'added', id: said.id };
        if (status === 403 && plain(said) && said.error === 'denied') return { status: 'denied' };
        const message = plain(said) && text(said.message) ? said.message as string : undefined;
        return [409, 413, 422].includes(status) || message !== undefined ? { status: 'refused', ...(message === undefined ? {} : { message }) } : { status: 'unknown' };
      } catch { return { status: 'unknown' }; }
    },
    async rename(id, base, label) {
      try {
        const { said } = await link.exchange(`${AT}/${encodeURIComponent(id)}`, { json: { base, label } });
        if (plain(said)) switch (said.status) {
          case 'saved': case 'stale': case 'denied': return { status: said.status };
          case 'invalid': return { status: 'invalid', issues: { label: plain(said.issues) && text(said.issues.label) ? said.issues.label as string : 'Use other words.' } };
        }
      } catch { /* As any answer we don’t understand. */ }
      return { status: 'unknown' };
    },
    async remove(id) {
      try {
        const { said } = await link.exchange(`${AT}/${encodeURIComponent(id)}/remove`, { json: {} });
        if (plain(said)) {
          if (said.status === 'removed' || said.status === 'denied') return { status: said.status };
          if (said.status === 'used' && Array.isArray(said.uses) && said.uses.every(isUse)) return { status: 'used', uses: said.uses, more: said.more === true };
        }
      } catch { /* As any answer we don’t understand. */ }
      return { status: 'unknown' };
    },
  };
}
