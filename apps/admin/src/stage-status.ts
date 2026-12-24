import type { Activation, Between } from './release-contracts.ts';

export const changesOf = (n: number) => n === 1 ? '1 change' : `${n} changes`;

/** How one stage stands to the next, from what the server compared. */
export function standing({ from, to, goes, kept, choose, design }: Between): string {
  const n = goes.length + choose.length + Number(!!design && design.verdict !== 'kept'), open = choose.length + Number(design?.verdict === 'choose');
  if (!n && !kept.length && !design) return `The same as ${to.label}.`;
  return [n ? `${from.label} has ${changesOf(n)} that ${to.label} doesn’t.` : `${from.label} has nothing new for ${to.label}.`,
    open > 0 && (open === n ? `${n === 1 ? 'It needs' : 'All of them need'} a choice.` : `${open} of them ${open === 1 ? 'needs' : 'need'} a choice.`),
    kept.length ? `${to.label} has corrections of its own.` : design?.verdict === 'kept' && `${to.label} has a page design of its own.`].filter(Boolean).join(' ');
}

/** What the last check of a release found, or nothing if the server didn’t say. */
export const checkedWords = (check: Activation['check']['state'] | undefined): string => check ? { matched: 'Its pages were checked.', failed: 'Its last check found something.', 'not-checked': 'Its pages haven’t been checked.' }[check] : '';
