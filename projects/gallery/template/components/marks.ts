import type { Body, Occurrence, Request } from '../contract.ts';

export const text = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** Marks the parts an editor can choose. Visitors get none of it. */
export function marks({ purpose }: Request) {
  const occurrences: Occurrence[] = [], preview = purpose === 'preview';
  return {
    occurrences,
    /** Goes inside a tag. Named after its slot and record, never its position. */
    at(slot: string, id: string, ...fieldIds: string[]): string {
      occurrences.push({ id: `${slot}:${id}`, fieldIds });
      return preview ? ` data-wb-occurrence="${text(`${slot}:${id}`)}"` : '';
    },
    /** One field’s words within a part that shows several. */
    part: (fieldId: string, words: string) => preview ? `<span data-wb-part="${text(fieldId)}">${words}</span>` : `<span>${words}</span>`,
    /** An editor is told what is missing. Visitors aren’t. */
    value(body: Body, fieldId: string, empty: string, draw: (value: unknown) => string = text): string {
      if (!Object.hasOwn(body, fieldId)) return preview ? 'Not shown to you' : '';
      const value = body[fieldId];
      return value === null || value === '' ? (preview ? empty : '') : draw(value);
    },
  };
}
export type Marks = ReturnType<typeof marks>;
