import { accessOf, type SessionState } from './draft-session.ts';

export interface DraftStatus {
  tone: 'ok' | 'busy' | 'stop';
  short: string;
  detail: string;
  /** Label for the action that calls `session.retry()`, where asking again can help. */
  retry?: string;
}

/** A save with no answer is being asked about again. That happens by itself every few seconds, so it isn’t news, and nothing on screen changes for it. */
export const asking = (s: SessionState) => s.phase === 'saving' && Object.keys(s.unsure).length > 0;

/** The one word beside a draft’s title: Saving, Saved or Not saved. Empty before there is a draft to speak of. */
export function stateWord(s: SessionState): string {
  const asks = Object.keys(s.conflicts).length > 0; // One field waits for a choice, whatever is on its way in another.
  switch (s.phase) {
    case 'loading': case 'unavailable': case 'missing': case 'denied': return '';
    case 'saved': return 'Saved';
    case 'read-only': return s.unsaved.length ? 'Not saved' : 'Read only';
    // Half a date isn’t sent until it is finished. Anything else is on its way, so nobody has to watch it.
    case 'waiting': return asks || Object.keys(s.typed).length ? 'Not saved' : 'Saving';
    case 'saving': return asks || asking(s) ? 'Not saved' : 'Saving';
    default: return 'Not saved';
  }
}

/** One place decides how draft state is worded, so every surface tells the same truth. */
export function describeDraft(s: SessionState): DraftStatus {
  const copy = s.kept ? 'Your edit is kept in this tab.' : 'Your edit is only on this screen. Copy it before you leave.';
  switch (asking(s) ? 'unconfirmed' : s.phase) {
    case 'loading': return { tone: 'busy', short: 'Opening the draft', detail: '' };
    case 'unavailable': return { tone: 'stop', short: 'Can’t open the draft', detail: 'The server didn’t answer. Any unsent work kept in this tab will come back once it does.', retry: 'Try again' };
    case 'missing': return { tone: 'stop', short: 'Draft not found', detail: 'It may have been removed. Copy anything you still need from this screen.' };
    case 'denied': return { tone: 'stop', short: 'No access', detail: `You can’t open this draft now. Ask a site administrator.${s.uncleared ? ' A copy may still be in this browser. Close this tab and clear its site data.' : ''}` };
    case 'read-only': return s.unsaved.length
      ? { tone: 'stop', short: 'Not saved, read only', detail: `You can no longer change this draft. ${copy}`, retry: 'Check again' }
      : { tone: 'stop', short: 'Read only', detail: !s.readOnly ? 'The server didn’t say what you may change, so nothing can be changed here.' : Object.keys(s.saved).length ? 'You can read this draft but not change it.' : 'There is nothing in this draft you can see or change.', retry: 'Check again' };
    case 'held': return s.unsaved.some(f => accessOf(s, f) === 'edit')
      ? { tone: 'stop', short: 'Not saved', detail: `Your access changed, so nothing is sent until you choose. Check your changes first. ${copy}`, retry: 'Save again' }
      : { tone: 'stop', short: 'Not all saved', detail: `You can no longer change something you edited, so that edit can’t be saved. ${copy}`, retry: 'Check again' };
    case 'saved': return { tone: 'ok', short: 'Saved to draft', detail: '' };
    case 'waiting': return { tone: 'busy', short: 'Not saved yet', detail: s.kept ? '' : copy };
    case 'saving': return { tone: 'busy', short: 'Saving to draft', detail: s.kept ? '' : copy };
    case 'unconfirmed': return { tone: 'stop', short: 'No answer from the server', detail: `The last save may or may not have arrived. We’ll ask again, and it won’t be applied twice. ${copy}`, retry: 'Try now' };
    case 'rejected': return { tone: 'stop', short: 'Not saved', detail: `The server refused this value. ${Object.values(s.issues).join(' ')} ${copy}`.replace(/ +/g, ' '), retry: 'Try again' };
    case 'conflict': return { tone: 'stop', short: 'Two values, choose one', detail: `You and someone else changed the same field. ${s.kept ? 'Both values are kept until you choose.' : 'Yours is only on this screen, so stay here until you choose.'}` };
  }
}
