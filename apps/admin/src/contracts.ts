/** Boundaries the host supplies. Components never talk to a server, storage or clock directly. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
/** Field values keyed by stable field ID, never by label. */
export type Body = { [fieldId: string]: Json };

export interface Draft {
  draftId: string;
  revision: number;
  body: Body;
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
