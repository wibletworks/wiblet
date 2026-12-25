import { isFilm } from '../../../internal/publishing/players.ts';
import type { Body, Field, RecordSchema } from './contracts.ts';
import { choiceNote, namedBy, type ChoiceList } from './choice-lists.ts';
import { formatDate, isDate } from './dates.ts';
import { accessOf, unsureOf, type SessionState } from './draft-session.ts';
import { asking } from './status.ts';

/** What the sign beside a field says. `stop` wasn’t accepted or needs a choice, `caution` is saved but needs a look, and `help` needs nothing. */
export interface FieldNote { tone: 'stop' | 'caution' | 'help'; text: string; /** It is about a picture’s description, not about which picture. */ alt?: true; /** It is up to the server, so there is nothing here for the person to put right. */ waits?: true }

/** Things worth saying before anyone sends this for review. They don’t stop a draft being saved. */
export function draftWarning(field: Field, body: Body, schema: RecordSchema): string | null {
  if (field.type === 'image') {
    const v = body[field.id] as { asset?: string; alt?: string } | null | undefined;
    return !v?.alt && field.options.some(o => o.value === v?.asset) ? 'Describe this image for people who can’t see it. It can’t be published without that.' : null;
  }
  if (field.type === 'video') return isFilm(body[field.id]) && !(body[field.id] as { title: string }).title.trim() ? 'Give this film a title, for people who can’t see it. It can’t be published without that.' : null;
  if (field.type !== 'date' || !field.notBefore) return null;
  const [a, b] = [body[field.notBefore], body[field.id]];
  return isDate(a) && isDate(b) && b < a ? `This is before ${schema.fields.find(f => f.id === field.notBefore)?.label ?? 'the start'}, ${formatDate(a)}.` : null;
}

/** What the person has done with a field: they are in it now, or haven’t been back since someone else’s words were put into their text. `warn` is what the host knows of its value from the rest of the site. */
export interface Visit { inside?: boolean; unread?: boolean; warn?: string | null }

/** One sign a field, the worst first. Null when there is nothing to say. */
export function fieldNote(field: Field, state: SessionState, schema: RecordSchema, list: ChoiceList | undefined, { inside, unread, warn }: Visit = {}): FieldNote | null {
  const id = field.id, access = accessOf(state, id), locked = access === 'read', issue = state.issues[id], conflict = state.conflicts[id];
  if (access === 'none') return { tone: 'help', text: 'You can’t see this field, or it has no value yet.' };
  if (issue) return { tone: 'stop', text: `Not saved. ${issue}` };
  if (locked && state.unsaved.includes(id)) return { tone: 'stop', text: 'You can’t change this now, so what you wrote here isn’t saved.' };
  if (conflict) return { tone: 'stop', text: `${conflict.undo ? `${conflict.by ?? 'Someone else'} changed this after you.` : `You and ${conflict.by ?? 'someone else'} both changed this.`} Choose which one stays.` };
  // Half a date is the person’s own to finish, so it says nothing while they are at it. It can also have come back from an earlier visit.
  if (state.typed[id] !== undefined && !inside && field.type === 'menu') return { tone: 'stop', text: 'Not saved. One of its items isn’t finished, so the draft keeps the last menu that was right.' };
  if (state.typed[id] !== undefined && !inside) return { tone: 'stop', text: `Not saved. This was never finished${state.typed[id]!.trim() && `: “${state.typed[id]}”`}.` };
  // A save is out most of the time while someone types. That isn’t news until its answer fails to come.
  const unsure = state.phase === 'saving' && !asking(state) ? null : unsureOf(state, id);
  if (unsure) return { tone: 'caution', waits: true, text: unsure === 'newer' ? 'The server hasn’t said whether your last save reached the draft. What is here now isn’t sent yet.' : 'The server hasn’t said whether this reached the draft.' };
  if (state.unsaved.includes(id) && (state.phase === 'held' || state.phase === 'rejected')) return { tone: 'caution', waits: true, text: 'Not saved yet.' };
  const about = list && choiceNote(list, namedBy(field, state.body[id]), locked);
  if (about) return { tone: list.phase === 'reading' || list.phase === 'unlisted' ? 'help' : 'caution', text: about.text, ...(list.phase === 'ready' && list.choices.length && !locked ? {} : { waits: true as const }) };
  const warning = locked ? null : draftWarning(field, state.body, schema) ?? warn; // Only whoever can change it can put it right.
  if (warning) return { tone: 'caution', text: warning, ...(field.type === 'image' ? { alt: true as const } : {}) };
  const arrival = locked ? undefined : state.arrivals[id];
  const who = arrival?.by ?? 'Someone else', joined = `${who} also changed this. Both edits were put together here.`;
  if (arrival && unread) return { tone: 'caution', waits: true, text: `${joined} Read it through.` };
  const text = [arrival?.how === 'joined' ? joined : arrival?.how === 'alone' && `${who} changed this while you had it open.`,
    arrival && 'Undo is off here, because this text may include someone else’s words. Change it by hand instead.', locked && 'Locked. You can read this but not change it.', field.help].filter(Boolean).join(' ');
  return text ? { tone: 'help', text } : null;
}

export type FieldNotes = { [fieldId: string]: FieldNote };
/**
 * What to show beside each field now. Nothing new to put right appears beside the field someone is in, because they are in the middle of it.
 * What only the server can settle does. What is already there goes as soon as it is right.
 */
export function settleNotes(was: FieldNotes, now: FieldNotes, inside: string | null): FieldNotes {
  const note = inside === null ? undefined : now[inside];
  if (note?.tone !== 'caution' || note.waits || (was[inside!]?.tone ?? 'help') !== 'help') return now;
  const { [inside!]: _, ...rest } = now;
  return rest;
}
