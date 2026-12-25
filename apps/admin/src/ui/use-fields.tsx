import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { Field, RecordSchema } from '../contracts.ts';
import { namedBy, withChoices, type ChoiceLists, type ChoiceState } from '../choice-lists.ts';
import { accessOf, type DraftSession, type SessionState } from '../draft-session.ts';
import { fieldNote, settleNotes, type FieldNotes } from '../field-note.ts';
import type { DecisionsProps } from './Decisions.tsx';
import type { FieldSheetProps } from './FieldSheet.tsx';
import { FieldToolsContext, type FieldTools } from './field-tools.ts';
import { Notice } from './parts.tsx';

const noLists: ChoiceState = {};
const none = { subscribe: () => () => {}, get: () => noLists };

export interface EditedFields {
  /** With what the server says each field may point at. */
  schema: RecordSchema; state: SessionState; lists: ChoiceState;
  /** Names fields for a person. */
  label(ids: string[]): string;
  /** Takes the keyboard to a field on screen. `wrong` goes to the part of it that needs correcting. */
  go(id: string, wrong?: boolean): void;
  /** The field someone is in, and saying so. */
  inside: string | null; visit(id: string | null): void;
  notes: FieldNotes;
  /** An undo in this field was refused, because the text may hold someone else’s words. */
  refuse(id: string): void;
  /** What `FieldSheet` and `Decisions` need of all this. */
  sheet: Pick<FieldSheetProps, 'schema' | 'session' | 'state' | 'lists' | 'onReadList' | 'notes' | 'dropped' | 'leftPictures' | 'onInside' | 'onWrong' | 'onReturn' | 'onChoose' | 'onRefuse'>;
  asks: Pick<DecisionsProps, 'schema' | 'session' | 'state' | 'lists' | 'onReadList' | 'chosen' | 'onDrop'>;
  /** What has to be said about undoing, and about fields that the site no longer has. Null when there is nothing. */
  said: React.ReactNode;
}

/**
 * Everything about changing the fields of one draft that isn’t about where they are on screen: what they may hold, the sign beside each,
 * who is in which, and what has to be decided. `root` holds them all. With another session it begins anew.
 */
export function useFields({ session, choices, schema: given, all, tools, root }: { session: DraftSession; choices: ChoiceLists | undefined; schema: RecordSchema; /** All of the entry’s fields, where `schema` has only some. */ all?: Field[] | undefined; /** What the host knows of the rest of the site, for a screen that gives it to what it draws and so isn’t inside it. */ tools?: FieldTools | undefined; root: RefObject<HTMLElement | null> }): EditedFields {
  const around = useContext(FieldToolsContext), { warn } = tools ?? around;
  const lists = useSyncExternalStore((choices ?? none).subscribe, (choices ?? none).get, (choices ?? none).get);
  const schema = useMemo(() => withChoices(given, lists), [given, lists]);
  const state = useSyncExternalStore(session.subscribe, session.get, session.get);
  // The draft can name something newer than the list, and a refused choice means the list is out of date.
  useEffect(() => {
    for (const f of given.fields) for (const from of [state.body, state.saved, { [f.id]: state.conflicts[f.id]?.theirs ?? null }]) choices?.see(f.id, namedBy(f, from[f.id]));
  }, [choices, lists, given, state.body, state.saved, state.conflicts]);
  const refused = state.phase === 'held' || state.phase === 'rejected';
  useEffect(() => { if (refused) void choices?.read(); }, [choices, refused]);
  const label = (ids: string[]) => ids.map(id => schema.fields.find(f => f.id === id)?.label ?? id).join(', ');

  const [focus, setFocus] = useState<{ id: string; n: number; wrong: boolean } | null>(null);
  const go = useCallback((id: string, wrong = false) => setFocus(f => ({ id, n: (f?.n ?? 0) + 1, wrong })), []);
  useEffect(() => {
    if (!focus) return;
    const at = `[data-field="${CSS.escape(focus.id)}"]`, find = (what: string) => root.current!.querySelector<HTMLElement>(`${at} ${what}`);
    ((focus.wrong && find('[data-wrong]')) || find('[data-focus]:not(:disabled)') || find('[data-lock]'))?.focus();
  }, [focus]);

  // A newer version of the site can drop a field while someone is asked about it. Then nothing on screen could settle it.
  const names = useRef<{ [fieldId: string]: string }>({}), [gone, setGone] = useState<{ [label: string]: boolean }>({});
  useEffect(() => {
    for (const f of given.fields) names.current[f.id] = f.label;
    const settled = Object.entries(session.retire([...new Set([...state.unsaved, ...Object.keys(state.conflicts), ...Object.keys(state.typed)])].filter(id => !(all ?? given.fields).some(f => f.id === id))));
    if (settled.length) setGone(was => ({ ...was, ...Object.fromEntries(settled.map(([id, kept]) => [names.current[id] ?? 'one of its fields', kept])) }));
  }, [given, all, session, state]);
  const readList = async (id: string) => { await choices?.read(id); };
  // The signs beside the fields. One that comes while someone is in that field waits until they leave it.
  const [inside, setInside] = useState<string | null>(null), [mistyped, setMistyped] = useState<{ [fieldId: string]: string | null }>({}), [dropped, setDropped] = useState<{ [fieldId: string]: number }>({});
  // How much of what others put into each text was there when this person last came to it, and when something of theirs was last put together with it.
  const joined = useRef<{ [fieldId: string]: number }>({});
  const [read, setRead] = useState<{ [fieldId: string]: number }>({}), [refusedUndo, setRefusedUndo] = useState<string | null>(null);
  const leftPictures = useRef<FieldSheetProps['leftPictures']>({});
  // Someone who asks to choose is taken there, once it is on screen.
  const [asked, setAsked] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => { if (asked) root.current!.querySelector<HTMLElement>(`[data-choice="${CSS.escape(asked.id)}"]`)?.focus(); }, [asked]);
  const shownNotes = useRef<FieldNotes>({});

  const [of, setOf] = useState(session);
  if (of !== session) { // Another draft. Nothing that was said of the last one is true of it.
    setOf(session); setFocus(null); setGone({}); setInside(null); setMistyped({}); setDropped({}); setRead({}); setRefusedUndo(null); setAsked(null);
    joined.current = {}; leftPictures.current = {}; shownNotes.current = {}; names.current = {};
  }
  for (const [id, a] of Object.entries(state.arrivals)) if (a.how === 'joined') joined.current[id] = a.count;
  const visit = (id: string | null) => {
    if (id === inside) return;
    setInside(id);
    if (id !== null) { setRefusedUndo(was => was === id ? was : null); setRead(was => ({ ...was, [id]: state.arrivals[id]?.count ?? 0 })); }
  };
  const notes = useMemo(() => settleNotes(shownNotes.current, Object.fromEntries(schema.fields.flatMap((f): [string, FieldNotes[string]][] => {
    const why = accessOf(state, f.id) === 'edit' && mistyped[f.id], note = why ? { tone: 'stop' as const, text: `Not saved. ${why}` } : fieldNote(f, state, schema, lists[f.id], { inside: inside === f.id, unread: inside !== f.id && (joined.current[f.id] ?? 0) > (read[f.id] ?? 0), warn: warn(f.id, state.body) });
    return note ? [[f.id, note]] : [];
  })), inside), [schema, state, lists, mistyped, inside, read, warn]);
  useEffect(() => { shownNotes.current = notes; }, [notes]);

  return {
    schema, state, lists, label, go, inside, visit, notes, refuse: setRefusedUndo,
    sheet: {
      schema, session, state, lists, onReadList: readList, notes, dropped, leftPictures: leftPictures.current, onInside: visit, onReturn: go, onRefuse: setRefusedUndo,
      onWrong: (id, why) => setMistyped(was => (was[id] ?? null) === why ? was : { ...was, [id]: why }),
      onChoose: id => setAsked(was => ({ id, n: (was?.n ?? 0) + 1 })),
    },
    asks: { schema, session, state, lists, onReadList: readList, chosen: asked, onDrop: id => setDropped(was => ({ ...was, [id]: (was[id] ?? 0) + 1 })) },
    said: refusedUndo !== null || Object.keys(gone).length > 0 ? <>
      {refusedUndo !== null && <Notice actions={<button type="button" className="wb-button" onClick={() => setRefusedUndo(null)}>OK</button>}><strong>Nothing was undone.</strong> {label([refusedUndo])} may include someone else’s words. Change it by hand instead.</Notice>}
      {Object.entries(gone).map(([name, kept]) => <Notice key={name} actions={<button type="button" className="wb-button" onClick={() => setGone(({ [name]: _, ...rest }) => rest)}>OK</button>}><strong>This site no longer has {name}.</strong> {kept ? 'What you wrote there goes to the draft, and the other value is in its history.' : 'What wasn’t saved there has been dropped.'}</Notice>)}</> : null,
  };
}

/** Tells which field someone comes to in a sheet beside the page, so that the page can follow. It waits for a press to finish, so that a click lands where it was aimed. `onDown` goes on what holds the sheet. */
export function useComing(enter: (id: string) => void): { onDown(): void; onCurrent(id: string): void } {
  const press = useRef<{ down: boolean; next: string | null }>({ down: false, next: null });
  useEffect(() => {
    const up = () => setTimeout(() => { const { next } = press.current; press.current = { down: false, next: null }; if (next) enter(next); });
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    return () => { removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  }, [enter]);
  return { onDown: () => { press.current = { down: true, next: null }; }, onCurrent: id => { if (press.current.down) press.current.next = id; else enter(id); } };
}
