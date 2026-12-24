import type { DraftGateway, Json, SaveRequest } from '../src/index.ts';

/** One place that uses a picture, and the picture to put there instead. */
export interface Swap { entry: string; field: string; from: string; to: string }
/** `moved`: another picture is there now, or none. `unknown`: it may have been saved. Then `again` settles it, and can’t do it twice. */
export type Swapped = { status: 'saved' | 'moved' | 'changed' | 'denied' } | { status: 'unknown'; again?: SaveRequest };

const plain = (v: unknown): v is { [k: string]: Json } => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Puts one picture in the place of another in one draft, as an ordinary edit by this person. The description written there
 * stays. The framing goes, because it was for the old picture. Everything else in the draft is sent back as it was read.
 */
export async function swap(gateway: DraftGateway, { entry, field, from, to }: Swap, before?: SaveRequest): Promise<Swapped> {
  // Someone who types in another field moves the draft on too, so look again a few times before giving up.
  for (let tries = 0; tries < 3; tries++) {
    let request = tries === 0 ? before : undefined;
    // Being denied a repeat says nothing about the first try.
    const denied = (): Swapped => tries === 0 && before ? { status: 'unknown', again: before } : { status: 'denied' };
    try {
      const read = await gateway.read(entry); // Also before a repeat, because the connection has to know this draft first.
      if (read.status !== 'ok') return denied();
      if (!request) {
        const { draft } = read, value = draft.body[field];
        if (!Object.hasOwn(draft.body, field) || draft.readOnly?.includes(field)) return { status: 'denied' };
        if (!plain(value) || value.asset !== from) return { status: 'moved' };
        request = { draftId: draft.draftId, operationId: crypto.randomUUID(), baseRevision: draft.revision, body: { ...draft.body, [field]: { asset: to, ...(typeof value.alt === 'string' ? { alt: value.alt } : {}) } } };
      }
    } catch { return { status: 'unknown', ...(request ? { again: request } : {}) }; }
    const said = await gateway.save(request).catch(() => null);
    if (!said) return { status: 'unknown', again: request };
    if (said.status === 'saved') return { status: 'saved' };
    if (said.status !== 'stale' && said.status !== 'mismatch') return denied();
  }
  return { status: 'changed' };
}
