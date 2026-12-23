import type { Activation } from './release-contracts.ts';
import type { ReleaseState } from './release-session.ts';

export interface ReleaseStatus { tone: 'ok' | 'busy' | 'stop'; short: string; detail: string }

const unknown = (what: 'approve' | 'publish') => `Don’t know if it was ${what === 'publish' ? 'published' : 'approved'}`;

/** What reading the pages back found. A page that didn’t answer isn’t known to be wrong. */
export function describeCheck({ state, pages }: Activation['check']): string {
  if (state === 'not-checked') return 'Not yet';
  if (state === 'matched') return 'Every page matches this copy';
  return pages.some(p => p.result === 'different') ? 'Not everything matches' : pages.some(p => p.result === 'unreachable') ? 'Not every page answered' : 'The check failed';
}

/** Words for a fixed copy. Success is claimed only when the published pages were read back and matched. */
export function describeRelease(s: ReleaseState): ReleaseStatus {
  const c = s.candidate;
  const lost = s.uncertain && `The reply was lost, so your ${s.uncertain.what === 'publish' ? 'publish' : 'approval'} may or may not have happened.`;
  if (!c) {
    if (lost && (s.phase === 'loading' || s.phase === 'unavailable')) return { tone: 'stop', short: unknown(s.uncertain!.what), detail: s.phase === 'loading' ? `${lost} Opening the copy to find out.` : `${lost} We can’t open the copy to find out. Look again before you do anything else.` };
    const d = {
      loading: { tone: 'busy' as const, short: 'Opening the copy', detail: '' },
      unavailable: { tone: 'stop' as const, short: 'Can’t open this copy', detail: 'The server didn’t answer, so we can’t tell what has happened to it.' },
      missing: { tone: 'stop' as const, short: 'Copy not found', detail: 'Check the address, or go back to the changes.' },
      denied: { tone: 'stop' as const, short: 'No access', detail: 'You can’t see this copy now. Ask a site administrator.' },
      ready: { tone: 'busy' as const, short: 'Opening the copy', detail: '' },
    }[s.phase];
    return lost ? { ...d, detail: `${d.detail} ${lost}` } : d;
  }
  const place = c.destination.label, now = c.serving;
  if (s.uncertain) return { tone: 'stop', short: unknown(s.uncertain.what), detail: `${lost} We’ll look it up and won’t send it again.${s.uncertain.what === 'publish' ? ` Until then, treat ${place} as possibly changed.` : ''}` };
  if (s.doing === 'publish') return { tone: 'busy', short: `Publishing to ${place}`, detail: '' };
  if (s.doing === 'approve') return { tone: 'busy', short: 'Recording the approval', detail: '' };
  if (!s.fresh) return { tone: 'stop', short: 'This may be out of date', detail: 'The server didn’t answer the last time we looked. Look again before you decide anything.' };
  if (!now) return { tone: 'stop', short: `Can’t read ${place}`, detail: 'We can’t tell what it serves now, so nothing can be approved or published.' };
  const a = c.activation;
  if (a && now.generation !== a.generation) return { tone: 'busy', short: 'Replaced by a later release', detail: `This was published as ${a.releaseId}. ${place} now serves ${now.releaseId}. Nothing needs doing here.` };
  if (a) {
    if (s.doing === 'check') return { tone: 'busy', short: 'Published, checking the pages', detail: `${place} serves ${a.releaseId}.` };
    if (a.check.state === 'matched') return { tone: 'ok', short: 'Published and checked', detail: `${place} serves ${a.releaseId}, and its pages match this copy.` };
    if (a.check.state === 'not-checked') return { tone: 'busy', short: 'Published, not checked yet', detail: `${place} serves ${a.releaseId}. Its pages haven’t been read back.` };
    const paths = (result: 'different' | 'unreachable') => a.check.pages.filter(p => p.result === result).map(p => p.path);
    const wrong = paths('different'), silent = paths('unreachable');
    const found = [wrong.length && `${wrong.join(' and ')} ${wrong.length === 1 ? 'isn’t' : 'aren’t'} what was approved.`, silent.length && `${silent.join(' and ')} didn’t answer, so we can’t tell what visitors get there.`].filter(Boolean).join(' ');
    return { tone: 'stop', short: wrong.length ? 'Published, but a page doesn’t match' : silent.length ? 'Published, but a page didn’t answer' : 'Published, but the check failed',
      detail: `${place} serves ${a.releaseId}. ${found || 'The check didn’t say which page.'} The switch did happen. Publishing again won’t help; check again in a moment.` };
  }
  if (now.generation !== c.base.generation) return { tone: 'stop', short: 'Out of date', detail: `${place} has moved from ${c.base.releaseId} to ${now.releaseId} since this copy was made. Publishing it could undo that. Make a new copy and have it approved.` };
  if (c.blockers.length) return { tone: 'stop', short: 'Blocked', detail: c.blockers.map(b => b.message).join(' ') };
  if (!c.approval) return { tone: 'busy', short: 'Waiting for approval', detail: c.approvalEnded ? `${c.approvalEnded} It needs approving again.` : `${place} still serves ${now.releaseId}.` };
  return { tone: 'busy', short: 'Approved, not published', detail: `${place} still serves ${now.releaseId}.` };
}
