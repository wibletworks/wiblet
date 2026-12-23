import type { ReleaseState } from './release-session.ts';

export interface ReleaseStatus { tone: 'ok' | 'busy' | 'stop'; short: string; detail: string }

/** Words for a fixed copy. Success is claimed only when the published pages were read back and matched. */
export function describeRelease(s: ReleaseState): ReleaseStatus {
  const c = s.candidate;
  if (!c) return {
    loading: { tone: 'busy' as const, short: 'Opening the copy', detail: '' },
    unavailable: { tone: 'stop' as const, short: 'Can’t open this copy', detail: 'The server didn’t answer. Nothing has changed.' },
    missing: { tone: 'stop' as const, short: 'Copy not found', detail: 'Check the address, or go back to the changes.' },
    denied: { tone: 'stop' as const, short: 'No access', detail: 'You can’t see this copy now. Ask a site administrator.' },
    ready: { tone: 'busy' as const, short: 'Opening the copy', detail: '' },
  }[s.phase];
  const place = c.destination.label, now = c.serving;
  if (s.uncertain) return { tone: 'stop', short: s.uncertain.what === 'publish' ? 'Don’t know if it was published' : 'Don’t know if it was approved', detail: `The reply was lost, so it may or may not have happened. We’ll look it up and won’t send it again.${s.uncertain.what === 'publish' ? ` Until then, treat ${place} as possibly changed.` : ''}` };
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
    const wrong = a.check.pages.filter(p => p.result !== 'matched').map(p => p.path);
    return { tone: 'stop', short: 'Published, but a page doesn’t match', detail: `${place} serves ${a.releaseId}, but ${wrong.join(' and ')} ${wrong.length === 1 ? 'isn’t' : 'aren’t'} what was approved. The switch did happen. Publishing again won’t help; check again once the page has had time to update.` };
  }
  if (now.generation !== c.base.generation) return { tone: 'stop', short: 'Out of date', detail: `${place} has moved from ${c.base.releaseId} to ${now.releaseId} since this copy was made. Publishing it could undo that. Make a new copy and have it approved.` };
  if (c.blockers.length) return { tone: 'stop', short: 'Blocked', detail: c.blockers.map(b => b.message).join(' ') };
  if (!c.approval) return { tone: 'busy', short: 'Waiting for approval', detail: c.approvalEnded ? `${c.approvalEnded} It needs approving again.` : `${place} still serves ${now.releaseId}.` };
  return { tone: 'busy', short: 'Approved, not published', detail: `${place} still serves ${now.releaseId}.` };
}
