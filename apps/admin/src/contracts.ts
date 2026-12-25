/** Boundaries the host supplies. Components never talk to a server, storage or clock directly. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
/** Field values keyed by stable field ID, never by label. */
export type Body = { [fieldId: string]: Json };

export interface Draft {
  draftId: string;
  revision: number;
  /** Only fields this person may read. A missing key is withheld or has no value yet; the server doesn’t say which. `null` and `''` are values. */
  body: Body;
  /**
   * Keys of `body` this person may not save now, in no particular order. `[]` means all of `body` may be saved.
   * Left out, the server didn’t say, which is not the same as `[]`. It can change while `revision` stays the same.
   */
  readOnly?: string[];
  /** Who last changed a field, where the server knows and the reader may see it. */
  changedBy?: { [fieldId: string]: { name: string; at?: string } };
}

export interface SaveRequest {
  draftId: string;
  /** Unique to one intent. A retry repeats the whole request unchanged. */
  operationId: string;
  baseRevision: number;
  /** The complete next value, not a patch. */
  body: Body;
}

export type SaveResult =
  /** Durably stored. For a retry this is the original revision, even if the draft has moved on. */
  | { status: 'saved'; revision: number }
  /** The draft moved on from `baseRevision`. Nothing was written. */
  | { status: 'stale' }
  /** `operationId` already carries a different intent. Nothing was written. */
  | { status: 'mismatch' }
  /** Reasons safe for this person to read. One that isn’t text, or is about a field the save didn’t carry, is not shown. */
  | { status: 'invalid'; issues?: { [fieldId: string]: string } }
  | { status: 'missing' }
  | { status: 'denied' };

export type ReadResult = { status: 'ok'; draft: Draft } | { status: 'missing' } | { status: 'denied' };

/**
 * The actor comes from the authenticated session, not from these arguments.
 * A rejected promise means the outcome is unknown, never that the save failed.
 */
export interface DraftGateway {
  read(draftId: string): Promise<ReadResult>;
  save(request: SaveRequest): Promise<SaveResult>;
}

/** Unsent work kept on this device. Scope it to one person and one site, and clear it at sign-out. */
export interface RecoveryStore {
  load(draftId: string): string | null;
  store(draftId: string, value: string): void;
  clear(draftId: string): void;
}

/** Something a field may point at. `value` is its stable ID, and what the draft stores. */
export interface Choice {
  value: string;
  label: string;
  /** A picture of it, as a `data:image/` URL: the preview frame may not fetch anything. A server can leave it out and give it one at a time, through `picture`. Until then it isn’t known here. */
  src?: string;
  /** What a document is and how large, such as “PDF, 240 kB”. */
  about?: string;
}
export type ChoicesResult =
  /** Everything this person may point the field at in this draft. The server never says what else exists. */
  | { status: 'ok'; choices: Choice[] }
  | { status: 'denied' }
  /** This server has no list for this field, so it doesn’t check what is chosen. */
  | { status: 'unlisted' };
/** One draft’s lists. A rejected promise means we don’t know. Being listed is advice: the server decides again on every save. */
export interface ChoicesGateway {
  read(fieldId: string): Promise<ChoicesResult>;
  /** The bytes of one picture, as a `data:image/` URL, or null if this person may not see it. Without this the lists have them. */
  picture?(id: string): Promise<string | null>;
}

interface FieldBase { id: string; label: string; help?: string }
export type Field =
  | (FieldBase & { type: 'text'; display?: 'title' })
  | (FieldBase & { type: 'long-text' })
  | (FieldBase & { type: 'date'; notBefore?: string })
  | (FieldBase & { type: 'choice'; options: { value: string; label: string }[] })
  /** Value is `{ asset, alt?, crop?: { x, y, zoom } }`. This use owns its alt text and crop; the asset is shared. The numbers are whole percentages. Without `crop`, the template shows the whole picture its own way. */
  | (FieldBase & { type: 'image'; options: Choice[] })
  /** Where a page is on the site: null, or a path such as `/about`. */
  | (FieldBase & { type: 'address' })
  /** One of the values the site’s project lists. Nothing is linked, so there is no list to ask the server for. */
  | (FieldBase & { type: 'option'; of: Option[] })
  /** `#` and six hexadecimal digits. */
  | (FieldBase & { type: 'colour' })
  /** Value is `{ file, words? }`. The words are those of the link here. Without any, the link has the document’s own name. */
  | (FieldBase & { type: 'document'; options: Choice[] })
  /** Value is a `Film` of internal/publishing/players.ts, or null. */
  | (FieldBase & { type: 'video' })
  /** A list of `MenuItem`. */
  | (FieldBase & { type: 'menu' });
export interface Option { value: string; label: string; help?: string }
/** Goes to an entry of this site, wherever its page is, or to an address: `https:`, `http:`, `mailto:`, `tel:` or a path. */
export type MenuItem = { label: string; entry: string } | { label: string; href: string };

/** A field the site’s page design can show once an owner has added it, under exactly this ID. `sample` is only for trying the pages: for a choice, what the thing chosen is called. */
export interface ReadyField { id: string; label: string; type: 'text' | 'long-text' | 'date' | 'choice'; sample: string }
export interface RecordSchema {
  /** What one of these is called, such as “Exhibition”. */
  label: string;
  /** What several are called. Left out, it is the label and an s. */
  plural?: string;
  titleField: string;
  fields: Field[];
  ready?: ReadyField[];
  parts?: SiteParts;
  /** The project says nothing of entries. A site always has this collection, so it stays out of sight while it is empty. */
  none?: true;
}

/** One design a page can have, and which of the pages’ fields it shows. */
export interface PageTemplate { id: string; label: string; help?: string; fields: string[] }
/** The pages, menus and settings of a site that people edit, as its project declares them. `start` is what an import writes, once. */
export interface SiteParts {
  pages?: { fields: Field[]; templates: PageTemplate[]; start: { id: string; path: string; title: string; template: string; values: Body }[] };
  menus?: { id: string; label: string; start: MenuItem[] }[];
  details?: { fields: Field[]; start: Body };
  design?: { fields: Field[]; start: Body };
  /** What the site’s code draws of collections that an owner makes in the admin. A site may lack any of it. */
  collections?: DrawnCollection[];
}
/**
 * What a site’s code draws of one collection, by the IDs it has in the admin. With a `path` each entry has a page under it, and its
 * address ends with what is in the field `address`, or with its name. `label` and `plural` are what the code calls it.
 */
export interface DrawnCollection { id: string; label: string; plural: string; path?: string; address?: string; fields: DrawnField[] }
/** `target` is the collection a choice leads to. `sample` is only for trying the pages: for a choice, what the thing chosen is called. */
export interface DrawnField { id: string; label: string; type: 'text' | 'long-text' | 'date' | 'choice' | 'image' | 'document' | 'video'; target?: string; sample?: string }

/**
 * One rendered appearance of one or more fields. Text and position never identify a field.
 * `id` is used once on the page and stays the same from one drawing to the next, so build it from the slot and record, not a position.
 * `fieldIds` are this record’s fields that the area may open. List only what the person may see and edit.
 */
export interface Occurrence {
  id: string; fieldIds: string[];
  /** The entry whose fields these are, where the end of `id` doesn’t say. A template that draws the whole site can give it. */
  entry?: string;
  /** For the editor: this area is another entry’s, so choosing it changes nothing and offers to open that. `says` names it, as in “Title of Slow granite”. */
  other?: { says: string; href: string; /** Which one that is, for a screen where it can be changed too. */ entry?: string };
}
export interface RenderedPage {
  /** Complete HTML from the site’s own renderer. Marks occurrences with `data-wb-occurrence`, and parts of one with `data-wb-part="<field ID>"`.
   * A mark that isn’t in `occurrences`, or a part whose field isn’t in its area’s `fieldIds`, is removed before drawing and can’t be chosen. */
  html: string;
  occurrences: Occurrence[];
  /** The bytes of its pictures, by what stands for each in the HTML. The frame gets each once, so that drawing a page with hundreds again is quick. A stand-in is made by `Pictures`. */
  pictures?: { [standIn: string]: string };
}
export interface PageLink { path: string; label: string }
/** A key missing from a draft’s `body` is withheld or has no value yet. Don’t render it as empty, and don’t fill it from anywhere else. */
export type PreviewSource = { kind: 'draft'; body: Body } | { kind: 'served'; destinationId: string }
  /** A fixed copy, or the release it was built on. */
  | { kind: 'candidate'; candidateId: string; side: 'before' | 'after' };

export interface PreviewAdapter {
  /** Pages this record can appear on. The first is its own page. Empty when it has none. */
  pages(recordId: string): PageLink[];
  /** Another page of the site that a link on one leads to. Leave it out if only the pages above can be drawn. */
  reach?(path: string): PageLink | undefined;
  /** `still` says whether anyone waits for it. A page that nobody waits for any more needn’t be drawn: that is an error like any other. One with `stuck: true` says that the drawing had to be stopped, which is told at once, because a newer one may take as long. */
  render(request: { recordId: string; path: string; source: PreviewSource; still?(): boolean }): Promise<RenderedPage>;
  /** Pages that actually show this field in the given draft. */
  showing(request: { recordId: string; fieldId: string; body: Body; still?(): boolean }): Promise<PageLink[]>;
}

/** What one destination serves now, read from the destination rather than from the draft. */
export interface Served {
  destination: { id: string; label: string; url: string };
  releaseId: string;
  activatedAt: string;
  /** Whether the served pages were read back and matched the approved copy. */
  check: 'matched' | 'failed' | 'unknown';
  body: Body;
  /** Fields that an owner put away, and that it still serves something in. They aren’t in `body`. */
  away?: string[];
}
export interface PublishedGateway { served(recordId: string): Promise<Served[]> }
