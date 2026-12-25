import type { DrawnCollection, Json } from './contracts.ts';
import { AGAIN } from './in-turn.ts';
import { same } from './json.ts';
import { movesAway } from './moves.ts';
import type { Between, BringChoice, BringLine, Take } from './release-contracts.ts';
import { PAGE } from './site.ts';
import { changesOf } from './stage-status.ts';

/** What someone chose for one line or for the page design, with what they saw then. */
interface Picked { take: Take; saw: Json }
export interface Choosing { lines: { [key: string]: Picked & Omit<BringChoice, 'take'> }; design: Picked | null }
export const NOTHING: Choosing = { lines: {}, design: null };

export const lineKey = (l: Pick<BringLine, 'recordId' | 'fieldId'>) => `${l.recordId}.${l.fieldId ?? ''}`;
export const linesOf = (b: Between): BringLine[] => [...b.choose, ...b.goes, ...b.kept];
/** Both values of a line. Those of a whole entry aren’t given, so for one it is the two releases, and which side has it. */
const seen = (b: Between, l: BringLine): Json => l.fieldId === null ? [l.has ?? '', b.from.releaseId, b.to.releaseId] : [l.source, l.target];
const drawn = ({ design }: Between): Json => design ? [design.source, design.target] : null;

/** What the copy gets when nobody chooses. Null when someone has to. */
const usual = (b: Between, l: BringLine): Take | null => b.goes.includes(l) ? 'source' : b.kept.includes(l) ? 'target' : null;
export const takeOf = (b: Between, c: Choosing, l: BringLine): Take | null => c.lines[lineKey(l)]?.take ?? usual(b, l);
export const designOf = ({ design }: Between, c: Choosing): Take | null => !design ? null : c.design?.take ?? (design.verdict === 'goes' ? 'source' : design.verdict === 'kept' ? 'target' : null);

export function choose(b: Between, c: Choosing, l: BringLine, take: Take): Choosing {
  const { [lineKey(l)]: _, ...rest } = c.lines;
  // Turned back to what it would be anyway, it is no choice any more.
  return { ...c, lines: take === usual(b, l) ? rest : { ...rest, [lineKey(l)]: { recordId: l.recordId, fieldId: l.fieldId, take, saw: seen(b, l) } } };
}
export const chooseDesign = (b: Between, c: Choosing, take: Take): Choosing => ({ ...c, design: take === designOf(b, NOTHING) ? null : { take, saw: drawn(b) } });

/** Neither stage serves anything else than it did. */
const stayed = (was: Between, now: Between) => was.from.generation === now.from.generation && was.to.generation === now.to.generation;
/**
 * The choices that are still about what the person saw, and how many aren’t. While both stages serve what they did, only another
 * choice of theirs can take a line away, as when a whole entry goes. Its choice goes with it, and that is no news to anyone.
 */
export function stillStands(b: Between, c: Choosing, was?: Between | null): { choosing: Choosing; lost: number } {
  const now = new Map(linesOf(b).map(l => [lineKey(l), l])), all = Object.entries(c.lines);
  const kept = all.filter(([key, picked]) => { const l = now.get(key); return l && same(seen(b, l), picked.saw); }), design = c.design && b.design && same(drawn(b), c.design.saw) ? c.design : null;
  const less = all.length - kept.length + Number(!!c.design && !design), own = was && stayed(was, b) ? all.filter(([key]) => !now.has(key)).length + Number(!!c.design && !b.design) : 0;
  return { choosing: less ? { lines: Object.fromEntries(kept), design } : c, lost: less - own };
}
/** As the server takes it. */
export const asAsked = ({ lines, design }: Choosing): { choices: BringChoice[]; design?: Take } => ({ choices: Object.values(lines).map(({ recordId, fieldId, take }) => ({ recordId, fieldId, take })), ...(design ? { design: design.take } : {}) });

/** How many still need a choice. */
export const unchosen = (b: Between, c: Choosing): number => b.choose.filter(l => !takeOf(b, c, l)).length + Number(!!b.design && !designOf(b, c));
/** Each field that would stop showing, once. */
export const dropped = (b: Between): string[] => [...new Set(b.drops.map(d => d.fieldId))];
/** Where a page goes that answers at this address now, if the copy only moves it. `draws` is what the site’s code draws, because the address of such an entry is made from what is in it. */
export function movesTo(b: Between, c: Choosing, path: string, draws?: DrawnCollection[]): string | null {
  const l = linesOf(b).find(l => l.fieldId === PAGE.path && l.target === path && takeOf(b, c, l) === 'source');
  return l && typeof l.source === 'string' && l.source || movesAway(draws, path, linesOf(b).flatMap(l => l.fieldId === null ? [] : [{ recordId: l.recordId, drawn: l.drawn, fieldId: l.fieldId, was: l.target, next: takeOf(b, c, l) === 'source' ? l.source : l.target }]));
}
/** What a person agrees to lose. If any of it changes, that is another question. Empty for nothing. */
export const loses = (b: Between, c: Choosing, draws?: DrawnCollection[]): string => b.drops.length || b.removes.length ? JSON.stringify([dropped(b).sort(), b.removes.map(r => `${r.path} ${movesTo(b, c, r.path, draws) ?? ''}`).sort()]) : '';
/** The words beside the tick for it. */
export function agreement(b: Between, c: Choosing, label: (fieldId: string) => string, draws?: DrawnCollection[]): string {
  const fields = dropped(b).map(label), pages = b.removes.length, moved = b.removes.filter(r => movesTo(b, c, r.path, draws)).length, few = fields.length > 3 ? `${fields.slice(0, 2).join(', ')} and ${fields.length - 2} more` : new Intl.ListFormat('en-GB').format(fields);
  const show = fields.length > 0 && `let ${few} stop showing`, go = pages > 0 && (moved ? `let ${pages > 1 ? `${pages} ${moved === pages ? 'old ' : ''}addresses` : 'the old address'} stop working on ${b.to.label}` : `take ${pages === 1 ? 'this page' : `these ${pages} pages`} off ${b.to.label}`);
  const words = show && go ? `${show}, and ${go}` : show ? `${show} on ${b.to.label}` : go || '';
  return words && words[0]!.toUpperCase() + words.slice(1);
}

/** The releases both sides come from, in a sentence. One on a stage this person may not see is only left out. */
export function common({ base }: Between): string {
  const known = base.filter(r => r !== null);
  return !base.length ? 'They have nothing in common yet.' : !known.length ? '' : `Both come from ${new Intl.ListFormat('en-GB').format(known)}.`;
}
/** Said once when a stage serves something else than when this was last compared. */
export function movedOn(was: Between, now: Between, lost: number): string {
  const moves = ([[was.from, now.from], [was.to, now.to]] as const).filter(([a, b]) => a.generation !== b.generation).map(([a, b]) => `${b.label} went from ${a.releaseId} to ${b.releaseId}`);
  return !moves.length && !lost ? '' : [moves.length ? `${moves.join(', and ')} while you were looking, so they were compared again.` : 'Something changed while you were looking.',
    lost ? `${lost === 1 ? 'One choice was' : `${lost} choices were`} about something else than what is there now. Choose again.` : 'What you chose still stands.'].join(' ');
}

/** Whether to compare again by itself. `waited` is how long ago that last ended, in milliseconds, and `serves` what each stage serves now, or null for not known. Comparing takes a moment, so without an answer, or for someone who can’t see all of both, it isn’t repeated every time. */
export const compareAgain = (was: Between | null | undefined, failed: boolean, waited: number, serves: [number, number] | null): boolean =>
  !was || failed ? waited >= AGAIN : !!serves && (serves[0] !== was.from.generation || serves[1] !== was.to.generation);

/** Why no copy can be made yet, or what pressing the button does. */
export function reasonOf(b: Between, c: Choosing, agreed: boolean): { able: boolean; words: string } {
  const left = unchosen(b, c), no = (words: string) => ({ able: false, words });
  if (b.nothing && !left) return no(`Nothing would change on ${b.to.label}.`);
  if (left) return no(`Choose ${left === 1 ? 'one more' : `${left} more`} first.`);
  if (b.wrong.length) return no('No copy can be made of this as it stands. Why is written at the foot.');
  if (!agreed) return no('Agree to what is lost first. It is at the end.');
  return { able: true, words: b.exact ? `This makes a fixed copy of exactly what ${b.from.label} serves. Nothing is published.` : `This makes a fixed copy built on ${b.to.releaseId}, with ${changesOf(linesOf(b).filter(l => takeOf(b, c, l) === 'source').length + Number(designOf(b, c) === 'source'))}. Nothing is published.` };
}
