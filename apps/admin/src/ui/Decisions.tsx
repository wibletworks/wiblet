import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Field, Json, RecordSchema } from '../contracts.ts';
import type { ChoiceList, ChoiceState } from '../choice-lists.ts';
import { accessOf, unsureOf, type DraftSession, type SessionState } from '../draft-session.ts';
import { same } from '../json.ts';
import { describeDraft } from '../status.ts';
import { comparisonNote, showValue } from '../values.ts';
import { Notice, Notices } from './parts.tsx';

export interface DecisionsProps {
  schema: RecordSchema; session: DraftSession; state: SessionState; lists: ChoiceState;
  onReadList(fieldId: string): Promise<void>;
  /** Put the keyboard back in a field, once what was asked about it is settled. The ID is empty when it was about no field. */
  onReturn(fieldId: string): void;
  /** What the screen around it asks or says. It comes first. */
  first?: React.ReactNode;
  /** That is about leaving, which already says what isn’t saved. */
  leaving: boolean;
  /** The field whose two values someone asked to choose between. `n` goes up each time. Otherwise the one being asked about stays, and then the next in order. */
  chosen: { id: string; n: number } | null;
  /** Unsent work in this field was dropped. */
  onDrop(fieldId: string): void;
}

/** Everything that waits for a person, over the foot of the sheet. Two values are asked about one field at a time. */
export function Decisions({ schema, session, state, lists, onReadList, onReturn, onDrop, chosen, first: outer, leaving }: DecisionsProps) {
  const label = (ids: string[]) => ids.map(id => schema.fields.find(f => f.id === id)?.label ?? id).join(', ');
  const status = describeDraft(state), fields = schema.fields, waiting = fields.filter(f => state.conflicts[f.id] && accessOf(state, f.id) === 'edit');
  // Another field’s question never takes the place of the one someone is reading.
  const [at, setAt] = useState<{ id: string | undefined; n: number }>({ id: undefined, n: 0 }), n = chosen?.n ?? 0;
  const first = (n !== at.n && waiting.find(f => f.id === chosen!.id)) || waiting.find(f => f.id === at.id) || waiting[0];
  if (n !== at.n || first?.id !== at.id) setAt({ id: first?.id, n });
  // Someone who may only read has a word for that beside the title, and a sign on each field. It is asked about here only if something is lost or unknown.
  const reads = state.phase === 'read-only' && !state.unsaved.length && !!state.readOnly && Object.keys(state.saved).length > 0;
  const kept = fields.filter(f => accessOf(state, f.id) === 'read' && state.unsaved.includes(f.id));
  // What had the keyboard can go by itself, when a colleague or the server settles it. Then the field it was about gets it.
  const held = useRef<string | null>(null);
  useLayoutEffect(() => { if (held.current !== null && document.activeElement === document.body) { const id = held.current; held.current = null; onReturn(id); } });
  const about = (id: string) => ({ style: { display: 'contents' }, onFocus: () => { held.current = id; }, onBlur: (e: React.FocusEvent<HTMLElement>) => { if (e.target.isConnected && document.activeElement !== e.target) held.current = null; } });
  const button = (words: string, act: () => void) => <button type="button" className="wb-button" onClick={act}>{words}</button>;
  return <Notices>
    {outer && <div {...about('')}>{outer}</div>}
    {status.tone === 'stop' && state.phase !== 'conflict' && !reads && !leaving && <div {...about(state.unsaved[0] ?? '')}><Notice actions={status.retry && button(status.retry, () => session.retry())}><strong>{status.short}.</strong> {status.detail}</Notice></div>}
    {state.uncleared && state.phase !== 'denied' && <Notice><strong>Part of this draft may still be in this browser.</strong> You can no longer see all of it, but the browser didn’t let us remove its copy. Close this tab and clear its site data.</Notice>}
    {state.withdrawn.length > 0 && <div {...about('')}><Notice actions={button('OK', () => session.dismissWithdrawn())}><strong>You can no longer see {label(state.withdrawn)}.</strong> Your unsaved change to {label(state.withdrawn)} was removed from this screen.</Notice></div>}
    {state.lostCopy && <div {...about('')}><Notice actions={button('OK', () => session.dismissLostCopy())}><strong>Some earlier work couldn’t be restored.</strong> This browser kept unsaved changes from your last visit, but the copy is damaged. Check the fields you were working on.</Notice></div>}
    {kept.map(f => { const unsure = unsureOf(state, f.id), newer = unsure === 'newer'; return <div key={f.id} role="group" aria-label={`Your change to ${f.label}`} {...about(f.id)}>
      <Notice actions={button('Discard my change', () => { session.discard(f.id); onDrop(f.id); onReturn(f.id); })}><strong>{f.label}.</strong> You can’t change this now{unsure && !newer ? '. Yours may or may not be saved' : ', so your value isn’t saved'}: {f.type === 'menu' ? showValue(f, state.body[f.id]) : state.typed[f.id] ?? showValue(f, state.body[f.id])}. {unsure ? 'The last value confirmed in the draft is' : 'The draft has'} {showValue(f, state.saved[f.id])}.</Notice></div>; })}
    {first && <div key={`two ${first.id}`} {...about(first.id)}><Choice field={first} mine={state.conflicts[first.id]!.mine} theirs={state.conflicts[first.id]!.theirs} by={state.conflicts[first.id]!.by} undo={!!state.conflicts[first.id]!.undo}
      phase={lists[first.id]?.phase} kept={state.kept} more={waiting.length - 1} onRead={() => onReadList(first.id)} onKeep={k => { held.current = null; if (k === 'theirs' && first.type !== 'date') session.hold(first.id, null); session.resolve(first.id, k); onReturn(first.id); }} /></div>}
  </Notices>;
}

function Choice({ field, mine, theirs, by, undo, phase, kept, more, onRead, onKeep }: { field: Field; mine: Json | undefined; theirs: Json | undefined; by: string | undefined; undo: boolean; phase: ChoiceList['phase'] | undefined; kept: boolean; /** How many other fields have two values too. */ more: number; onRead(): Promise<void>; onKeep(k: 'mine' | 'theirs'): void }) {
  const name = by ?? 'Someone else', aboutId = useId();
  const why = comparisonNote(field, { mine, theirs, by, phase, kept }), unnamed = !!why?.unnamed, retry = !!why?.retry;
  // The draft can move on while someone compares. Say so, or they could replace a value they never heard.
  const seen = useRef(theirs), [news, setNews] = useState<'moved' | 'asking' | 'unanswered' | 'named' | null>(null);
  useEffect(() => { if (!same(seen.current ?? null, theirs ?? null)) { seen.current = theirs; setNews('moved'); } }, [theirs]);
  // Names can arrive by themselves too. Only words about what is here now are ever said.
  const was = useRef(unnamed);
  useEffect(() => { if (was.current && !unnamed) setNews('named'); was.current = unnamed; }, [unnamed]);
  const again = async () => { if (news === 'asking') return; setNews('asking'); await onRead(); setNews(n => n === 'asking' ? 'unanswered' : n); };
  const said = news === 'moved' ? `${name} changed this again. The draft now has ${showValue(field, theirs)}.`
    : news === 'asking' ? 'Asking again…' : news === 'unanswered' && retry ? `Still no answer.${kept ? ' Your change is safe.' : ''}`
      : news === 'named' && !unnamed ? `These can be shown now. Yours is ${showValue(field, mine)}. The draft has ${showValue(field, theirs)}.` : '';
  useEffect(() => { if (!retry) setNews(n => n === 'unanswered' ? null : n); }, [retry, news]); // It has answered, to this question or a later one.
  const group = useRef<HTMLDivElement>(null), onRetry = useRef(false);
  useLayoutEffect(() => { if (!retry && onRetry.current && document.activeElement === document.body) group.current?.focus(); if (!retry) onRetry.current = false; }, [retry]);
  // The group can take the keyboard, not a button: a key meant for the field must not choose.
  return <Notice box={{ ref: group, role: 'group', tabIndex: -1, 'data-choice': field.id, 'aria-label': `Two values for ${field.label}`, 'aria-describedby': aboutId }} news={said} actions={retry && <button type="button" className="wb-button" aria-disabled={news === 'asking'} onFocus={() => { onRetry.current = true; }} onBlur={e => { if (e.target.isConnected) onRetry.current = false; }} onClick={() => void again()}>Try again</button>}
      choice={{ label: `Values for ${field.label}`, of: [
        { value: showValue(field, mine), does: undo ? 'Put back what was there before your change' : 'Use yours', onSelect: () => onKeep('mine') },
        { value: showValue(field, theirs), does: `Keep ${by ? `${name}’s` : 'theirs'}, already in the draft`, onSelect: () => onKeep('theirs') }] }}>
      <span id={aboutId}><strong>{field.label} has two values.</strong> {undo ? `${name} changed this after you, so nothing was undone.` : `You and ${by ?? 'someone else'} both changed this.`} The draft has {by ? `${by}’s` : 'their'} value until you choose.{more > 0 && ` ${more === 1 ? '1 more field asks' : `${more} more fields ask`} after this.`}{why ? ` ${why.text}` : !kept && ' Yours is only on this screen, so stay here until you choose.'}</span></Notice>;
}
