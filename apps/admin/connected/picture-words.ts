import type { Words } from './picture-connection.ts';

export type Part = keyof Words;
export const PARTS: Part[] = ['label', 'credit', 'alt'];
export const wordsOf = ({ label, credit, alt }: Words): Words => ({ label, credit, alt });
export const trimmed = ({ label, credit, alt }: Words): Words => ({ label: label.trim(), credit: credit.trim(), alt: alt.trim() });
export const sameWords = (a: Words, b: Words) => PARTS.every(p => a[p] === b[p]);
/**
 * What to send once someone else has corrected the same picture: their words where this person changed nothing, and this
 * person’s own where the other didn’t. A part that both changed is in `clash`, for this person to decide.
 */
export function settleWords(base: Words, typed: Words, theirs: Words): { words: Words; clash: Part[] } {
  const words = wordsOf(typed), clash: Part[] = [];
  for (const p of PARTS) {
    if (typed[p] === base[p]) words[p] = theirs[p];
    else if (theirs[p] !== base[p] && theirs[p] !== typed[p]) clash.push(p);
  }
  return { words, clash };
}
