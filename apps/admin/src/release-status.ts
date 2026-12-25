import type { PageLink } from './contracts.ts';
import type { Activation, Candidate, Finding, PageCheck, Together } from './release-contracts.ts';
import type { ReleaseState } from './release-session.ts';
import { changesOf } from './stage-status.ts';

/** An entry in a list: “Artist: Iris Calloway” for one that only others show, in the site’s own words, and otherwise its title. */
export const entryName = (r: { recordTitle: string; kind?: string | undefined }) => r.kind ? `${r.kind}: ${r.recordTitle}` : r.recordTitle;
/** The same with one of its fields. */
export const valueName = (r: { recordTitle: string; kind?: string | undefined }, field: string) => r.kind ? `${entryName(r)}, ${field}` : `${r.recordTitle}: ${field}`;

export interface ReleaseStatus { tone: 'ok' | 'busy' | 'stop'; short: string; detail: string }

const unknown = (what: 'approve' | 'publish') => `Don’t know if it was ${what === 'publish' ? 'published' : 'approved'}`;

/**
 * Sorts what reading the pages back found. `confirmed` needs more than the server’s own `matched`: at least one page was read,
 * every one matched, and every page this copy changes is among them. Otherwise a contradiction would read as success.
 */
export function readBack({ state, pages }: Activation['check'], changed: PageLink[]) {
  const at = (p: PageCheck) => (p.front ?? '') + p.path, paths = (result: PageCheck['result']) => pages.filter(p => p.result === result).map(at);
  const matched = paths('matched'), wrong = paths('different'), silent = paths('unreachable'), late = pages.filter(p => p.result === 'earlier').map(p => ({ path: at(p), release: p.release ?? 'an earlier release' }));
  const missing = [...new Set([...changed.map(p => p.path), ...pages.map(at)])].filter(p => ![...matched, ...wrong, ...silent, ...late.map(l => l.path)].includes(p));
  return { wrong, late, silent, missing, nothing: state === 'matched' && !pages.length && !changed.length, confirmed: state === 'matched' && matched.length > 0 && !wrong.length && !late.length && !silent.length && !missing.length };
}

const WORST: PageCheck['result'][] = ['different', 'earlier', 'unreachable', 'matched'];
/** What the check found at one path. With several addresses, the one that needs looking at. */
export const pageAt = ({ pages }: Activation['check'], path: string): PageCheck | undefined => pages.filter(p => p.path === path).sort((a, b) => WORST.indexOf(a.result) - WORST.indexOf(b.result))[0];
export const pageWords = ({ result, release }: PageCheck) => ({ matched: 'Matches', different: 'Different', unreachable: 'No answer', earlier: `Still ${release ?? 'the earlier one'}` })[result];

/** Three at most, because a new page design changes them all. */
const some = (paths: string[]) => paths.length < 4 ? paths.join(', ').replace(/, ([^,]*)$/, ' and $1') : `${paths.slice(0, 3).join(', ')} and ${paths.length - 3} more`;

/** What is different where the other copy goes. The pages are the same, so this is all that approving both adds. */
export function togetherWords(t: Together, label: (fieldId: string) => string): string {
  const drops = (t.drops ?? []).map(label), again = t.restores;
  return [`There it replaces ${t.base.releaseId}, with ${t.changes ? changesOf(t.changes) : 'no field changes'}${t.design && t.design.before !== t.design.after ? ' and another page design' : ''}.`,
    again && (again.part === 'all' ? `It brings back ${again.releaseId}.` : `It brings back the page design of ${again.releaseId}.`),
    t.removes?.length && `${t.removes.length === 1 ? 'A page goes' : `${t.removes.length} pages go`}: ${some(t.removes.map(r => r.path))}.`,
    drops.length > 0 && `${some(drops)} ${drops.length === 1 ? 'stops' : 'stop'} showing.`, t.note && `“${t.note}”`].filter(Boolean).join(' ');
}

/** The first pages that have it, and how many more there are. */
export const foundOn = ({ pages, on }: Finding): string => { const first = pages.slice(0, 3).map(p => p.path), rest = on - first.length; return rest > 0 ? `${first.join(', ')} and ${rest} more` : some(first); };
/** What was found on a copy, what stops it first. The server says it in this order too. */
export const byWeight = (all: Finding[]): Finding[] => { const at = (f: Finding) => f.stops ? 0 : ['new', 'there', 'fixed'].indexOf(f.state) + 1; return [...all].sort((a, b) => at(a) - at(b)); };
/** Why a copy is held up. What has a list of its own on the screen is only counted here, so that nobody reads it twice and wonders if it is the same. It is one short sentence for all of that, because a report can come while someone looks, and the room over the cards is only so high. */
function heldUp(c: Candidate, listed: boolean): string {
  const wrong = listed ? (c.findings ?? []).filter(f => f.stops).map(f => f.message) : [], reports = listed ? (c.reports ?? []).filter(r => r.state !== 'passed') : [];
  const its = (message: string) => wrong.includes(message) || reports.some(r => r.message === message), missing = reports.filter(r => r.state === 'missing').length, bad = reports.length - missing;
  const count = (n: number, one: string, many: string) => n ? [`${n} ${n === 1 ? one : many}`] : [], below = [...count(wrong.length, 'thing wrong with its pages', 'things wrong with its pages'), ...count(bad, 'bad report', 'bad reports'), ...count(missing, 'report still to come', 'reports still to come')];
  return [...c.blockers.filter(b => !its(b.message)).map(b => b.message), below.length > 0 && `Listed below: ${new Intl.ListFormat('en-GB').format(below)}.`].filter(Boolean).join(' ');
}

/** Which release each of these still gives. More than two only say that they are earlier ones. */
function held(late: { path: string; release: string }[]): string[] {
  const from = new Set(late.map(l => l.release)), say = (these: typeof late, what: string) => `${some(these.map(l => l.path))} still ${these.length === 1 ? 'gives' : 'give'} ${what}.`;
  return from.size > 2 ? [say(late, 'earlier releases')] : [...from].map(r => say(late.filter(l => l.release === r), r));
}

/** One line on the check. A page that didn’t answer isn’t known to be wrong, and one nobody read isn’t known to be right. */
export function describeCheck(check: Activation['check'], changed: PageLink[]): string {
  if (check.state === 'not-checked') return 'Not yet';
  const { wrong, late, silent, nothing, confirmed } = readBack(check, changed);
  if (nothing) return 'No page to check';
  if (confirmed) return 'Every page matches this copy';
  return wrong.length ? 'Not everything matches' : late.length ? 'Some pages are still from an earlier release' : silent.length ? 'Not every page answered' : check.state === 'matched' ? 'Not every page was checked' : 'The check failed';
}

/** Words for a fixed copy. Success is claimed only when the published pages were read back and matched. `listed`: the screen has lists of its own for what is wrong with its pages and for reports. */
export function describeRelease(s: ReleaseState, listed = false): ReleaseStatus {
  const c = s.candidate;
  const lost = s.uncertain && `The reply was lost, so your ${s.uncertain.what === 'publish' ? 'publish' : 'approval'} may or may not have happened.`;
  if (!c) {
    if (lost && (s.phase === 'loading' || s.phase === 'unavailable')) return { tone: 'stop', short: unknown(s.uncertain!.what), detail: s.phase === 'loading' ? `${lost} Opening the copy to find out.` : `${lost} We can’t open the copy to find out. Look again before you do anything else.` };
    const d = {
      loading: { tone: 'busy' as const, short: 'Opening the copy', detail: '' },
      unavailable: { tone: 'stop' as const, short: 'Can’t open this copy', detail: 'The server didn’t answer, so we can’t tell what has happened to it.' },
      missing: { tone: 'stop' as const, short: 'Copy not found', detail: 'Check the address, or go back to the changes.' },
      denied: { tone: 'stop' as const, short: 'No access', detail: 'You can’t see this copy now, or there is none at this address. Ask a site administrator.' },
      ready: { tone: 'busy' as const, short: 'Opening the copy', detail: '' },
    }[s.phase];
    return lost ? { ...d, detail: `${d.detail} ${lost}` } : d;
  }
  const place = c.destination.label, now = c.serving;
  if (s.uncertain) return { tone: 'stop', short: unknown(s.uncertain.what), detail: `${lost} We’ll look it up and won’t send it again.${s.uncertain.what === 'publish' ? ` Until then, treat ${place} as possibly changed.` : ''}` };
  if (s.doing === 'publish') return { tone: 'busy', short: 'Publishing', detail: `${place} changes in one step. Then its pages are read back.` };
  if (s.doing === 'approve') return { tone: 'busy', short: 'Recording the approval', detail: `${place} still serves ${now?.releaseId ?? 'what it did'}.` };
  if (!s.fresh) return { tone: 'stop', short: 'This may be out of date', detail: 'The server didn’t answer the last time we looked. Look again before you decide anything.' };
  if (!now) return { tone: 'stop', short: `Can’t read ${place}`, detail: 'We can’t tell what it serves now, so nothing can be approved or published.' };
  const a = c.activation;
  if (a && now.generation !== a.generation) return { tone: 'busy', short: 'Replaced by a later release', detail: `This was published as ${a.releaseId}. ${place} now serves ${now.releaseId}. Nothing needs doing here.` };
  if (a) {
    if (s.doing === 'check') return { tone: 'busy', short: 'Published, checking the pages', detail: `${place} serves ${a.releaseId}.` };
    const { wrong, late, silent, missing, nothing, confirmed } = readBack(a.check, c.pages);
    if (nothing) return { tone: 'busy', short: 'Published, with no page to check', detail: `${place} serves ${a.releaseId}. This copy changes no page, so nothing was read back.` };
    if (confirmed) return { tone: 'ok', short: 'Published and checked', detail: `${place} serves ${a.releaseId}, and its pages match this copy.` };
    if (a.check.state === 'not-checked') return { tone: 'busy', short: 'Published, not checked yet', detail: `${place} serves ${a.releaseId}. Its pages haven’t been read back.` };
    const found = [wrong.length && `${some(wrong)} ${wrong.length === 1 ? 'isn’t' : 'aren’t'} what was approved.`, ...held(late), silent.length && `${some(silent)} didn’t answer, so we can’t tell what visitors get there.`, a.check.state === 'matched' && missing.length && `${some(missing)} ${missing.length === 1 ? 'wasn’t' : 'weren’t'} confirmed.`].filter(Boolean).join(' ');
    return { tone: 'stop', short: wrong.length ? 'Published, but a page doesn’t match' : late.length ? 'Published, but a page is still the earlier one' : silent.length ? 'Published, but a page didn’t answer' : a.check.state === 'matched' ? 'Published, but not fully checked' : 'Published, but the check failed',
      detail: `${place} serves ${a.releaseId}. ${found || (a.check.pages.length ? 'The check didn’t say which page.' : 'No page was read back.')} The switch did happen. Publishing again won’t help; check again in a moment.` };
  }
  if (now.generation !== c.base.generation) return { tone: 'stop', short: 'Out of date', detail: `${place} has moved from ${c.base.releaseId} to ${now.releaseId} since this copy was made. Publishing it could undo that. Make a new copy and have it approved.` };
  if (c.blockers.length) return { tone: 'stop', short: 'Blocked', detail: heldUp(c, listed) };
  if (!c.approval) return { tone: 'busy', short: 'Waiting for approval', detail: c.approvalEnded ? `${c.approvalEnded} It needs approving again.` : `${place} still serves ${now.releaseId}.` };
  return { tone: 'busy', short: 'Approved, not published', detail: `${place} still serves ${now.releaseId}.` };
}

/** What to say when there is no copy. `quoted`: it is about what they sent, so it goes with the right to see that. */
export interface NotMade { text: string; quoted?: true }
/** `why` is what the request failed with, if anything. `fewer`: whoever asked chose what goes in, so they can choose less. */
export function notMade(why?: unknown, fewer = false): NotMade {
  const { status, name, why: reason } = (why ?? {}) as { status?: unknown; name?: unknown; why?: unknown }, less = 'ick fewer changes, and the rest after that.';
  if (status === 413) {
    const limit = reason === 'over-5mb' ? 'This request is over 5 MB.'
      : reason === 'over-200kb' ? 'This request is over 200 kB.'
      : reason === 'too-many-items' ? 'One list has more than 10,000 items.'
      : reason === 'too-many-values' ? 'This request has more than 200,000 values, including lists and groups.'
      : 'This request is too large.';
    return { text: `The copy wasn’t made. ${limit}${fewer ? ' Tick fewer changes, and the rest after that.' : ''}`, quoted: true };
  }
  // The server ends what takes longer than this screen waits.
  if ((status === 503 && reason === 'slow') || name === 'TimeoutError') return { text: `The copy wasn’t made, because it took too long. Try again.${fewer ? ` If it stays like this: t${less}` : ''}`, quoted: true };
  return { text: 'The copy wasn’t made. You can try again.' };
}
