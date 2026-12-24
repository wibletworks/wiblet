import assert from 'node:assert/strict';
import { test } from 'node:test';
import { schema } from '../example/fixture.ts';
import type { SessionState } from '../src/draft-session.ts';
import { fieldNote, settleNotes } from '../src/field-note.ts';
import { describeDraft, stateWord } from '../src/status.ts';

const body = { title: 'Tides', opens: '2027-02-05', closes: '2027-04-04', artist: 'alex-lee', cover: { asset: 'tide-lines', alt: 'Lines.' }, summary: 'Words.' };
const state = (more: Partial<SessionState> = {}): SessionState => ({
  phase: 'saved', body, saved: body, unsure: {}, revision: 7, unsaved: [], conflicts: {}, issues: {}, changedBy: {}, arrivals: {}, undo: {}, typed: {}, readOnly: [], withdrawn: [], kept: true, lostCopy: false, uncleared: false, ...more,
});
const field = (id: string) => schema.fields.find(f => f.id === id)!;
const note = (id: string, more: Partial<SessionState> = {}, list?: Parameters<typeof fieldNote>[3]) => fieldNote(field(id), state(more), schema, list);

test('nothing is said while someone types and their work is on its way', () => {
  assert.equal(note('title'), null);
  for (const phase of ['waiting', 'saving'] as const) assert.equal(note('title', { phase, unsaved: ['title'] }), null, phase);
  for (const phase of ['waiting', 'saving'] as const) assert.equal(stateWord(state({ phase, unsaved: ['title'] })), 'Saving', phase);
  assert.equal(stateWord(state({ phase: 'waiting', unsaved: ['opens'], typed: { opens: '12 f' } })), 'Not saved', 'half a date isn’t on its way');
});

test('what isn’t known to be saved is never called saved', () => {
  for (const phase of ['unconfirmed', 'rejected', 'conflict', 'held'] as const) assert.equal(stateWord(state({ phase, unsaved: ['title'] })), 'Not saved', phase);
  assert.equal(stateWord(state({ phase: 'read-only', unsaved: ['title'] })), 'Not saved');
  assert.equal(stateWord(state({ phase: 'read-only' })), 'Read only');
  for (const phase of ['loading', 'unavailable', 'missing', 'denied'] as const) assert.equal(stateWord(state({ phase })), '', phase);
});

test('asking again about a save with no answer changes nothing on screen', () => {
  const [once, again] = (['unconfirmed', 'saving'] as const).map(phase => state({ phase, unsaved: ['title'], unsure: { title: 'Tides' } }));
  assert.deepEqual([stateWord(again!), describeDraft(again!), fieldNote(field('title'), again!, schema, undefined)], [stateWord(once!), describeDraft(once!), fieldNote(field('title'), once!, schema, undefined)]);
});

test('what only the server can settle isn’t called something to fix', () => {
  assert.equal(note('title', { phase: 'unconfirmed', unsaved: ['title'], unsure: { title: 'Tides' } })!.waits, true);
  assert.equal(note('artist', {}, { phase: 'failed', choices: [] } as never)!.waits, true);
  for (const more of [{}, { readOnly: ['artist'] }]) assert.equal(note('artist', more, { phase: 'ready', choices: more.readOnly ? [{ value: 'noor-vale', label: 'Noor Vale' }] : [] } as never)!.waits, true, 'nothing to choose from, or locked');
  assert.equal(note('cover', { body: { ...body, cover: { asset: 'tide-lines' } } })!.waits, undefined);
  assert.equal(note('title', { issues: { title: 'Too long.' } })!.waits, undefined);
});

test('a field has one sign, and the worst thing wins', () => {
  const alt = { cover: { asset: 'tide-lines' } };
  assert.deepEqual(note('cover', { body: { ...body, ...alt } })?.tone, 'caution');
  assert.match(note('cover', { body: { ...body, ...alt }, issues: { cover: 'Choose another picture.' } })!.text, /^Not saved\. Choose another picture\.$/);
  const two = note('title', { phase: 'conflict', unsaved: ['title'], conflicts: { title: { mine: 'A', theirs: 'B', by: 'Ana' } } })!;
  assert.deepEqual([two.tone, two.text], ['stop', 'You and Ana both changed this. Choose which one stays.']);
  assert.match(note('title', { phase: 'unconfirmed', unsaved: ['title'], unsure: { title: 'Tides' } })!.text, /hasn’t said whether this reached the draft/);
  assert.equal(note('closes', { body: { ...body, closes: '2027-01-01' } })!.tone, 'caution');
  assert.deepEqual(note('title', { readOnly: ['title'] }), { tone: 'help', text: 'Locked. You can read this but not change it.' });
  assert.equal(note('title', { readOnly: ['title'], unsaved: ['title'] })!.tone, 'stop', 'their words aren’t saved');
  assert.match(note('artist', {}, { phase: 'failed', choices: [] } as never)!.text, /Can’t read what you can choose here/);
});

test('half a date says so, except to someone who is still typing it', () => {
  const half = state({ phase: 'waiting', unsaved: ['opens'], typed: { opens: '31 feb' } });
  assert.deepEqual(fieldNote(field('opens'), half, schema, undefined), { tone: 'stop', text: 'Not saved. This was never finished: “31 feb”.' }, 'also when it came back from an earlier visit');
  assert.equal(fieldNote(field('opens'), half, schema, undefined, { inside: true }), null);
  assert.equal(note('opens', { unsaved: ['opens'], typed: { opens: '' } })!.text, 'Not saved. This was never finished.');
});

test('words of someone else’s are marked until the person has been back to them', () => {
  const both = state({ arrivals: { summary: { count: 1, how: 'joined', by: 'Kit' } } }), say = (visit: object) => fieldNote(field('summary'), both, schema, undefined, visit)!;
  assert.deepEqual(say({ unread: true }), { tone: 'caution', waits: true, text: 'Kit also changed this. Both edits were put together here. Read it through.' });
  const since = state({ arrivals: { summary: { count: 2, how: 'alone', by: 'Kit' } } }); assert.equal(fieldNote(field('summary'), since, schema, undefined, { unread: true })!.tone, 'caution', 'also after a later change that needed no putting together');
  assert.equal(say({}).tone, 'help'); assert.match(say({}).text, /^Kit also changed this\. .*Undo is off here/);
  assert.match(note('summary', { arrivals: { summary: { count: 1, how: 'alone', by: 'Kit' } } })!.text, /^Kit changed this while you had it open\. Undo is off here/);
});

test('a field that waits for a choice isn’t saved, whatever else is on its way', () => {
  for (const phase of ['waiting', 'saving'] as const) assert.equal(stateWord(state({ phase, unsaved: ['title', 'opens'], conflicts: { opens: { mine: 'A', theirs: 'B' } } })), 'Not saved', phase);
});

test('a hidden field gets no more than that it is hidden', () => {
  const { summary: _, ...saved } = body;
  assert.deepEqual(note('summary', { saved, body: saved, issues: { summary: 'Something about it.' } }), { tone: 'help', text: 'You can’t see this field, or it has no value yet.' });
});

test('a caution waits until the person has left the field, and goes at once', () => {
  const caution = { tone: 'caution' as const, text: 'Describe it.' }, stop = { tone: 'stop' as const, text: 'Not saved.' };
  assert.deepEqual(settleNotes({}, { cover: caution }, 'cover'), {}, 'they are still choosing');
  assert.deepEqual(settleNotes({}, { cover: caution }, 'title'), { cover: caution });
  assert.deepEqual(settleNotes({}, { cover: caution }, null), { cover: caution });
  assert.deepEqual(settleNotes({ cover: caution }, { cover: caution }, 'cover'), { cover: caution }, 'coming back to it doesn’t hide it');
  assert.deepEqual(settleNotes({ cover: caution }, {}, 'cover'), {});
  const help = { tone: 'help' as const, text: 'About it.' }; assert.deepEqual(settleNotes({ cover: help }, { cover: caution }, 'cover'), {}, 'what was there may be wrong now');
  const waits = { ...caution, waits: true as const }; assert.deepEqual(settleNotes({ cover: help }, { cover: waits }, 'cover'), { cover: waits }, 'the server’s part isn’t about what they are doing');
  assert.deepEqual(settleNotes({}, { opens: stop }, 'opens'), { opens: stop }, 'what wasn’t accepted can’t wait');
});

test('a menu that isn’t finished says so without what it is kept as, and the host can say what it knows of a value', () => {
  const menu = { id: 'menu_items', label: 'Items', type: 'menu' } as const, kept = state({ phase: 'waiting', unsaved: ['menu_items'], body: { ...body, menu_items: [] }, saved: { ...body, menu_items: [] }, typed: { menu_items: '[{"label":"","entry":""}]' } });
  assert.deepEqual(fieldNote(menu, kept, schema, undefined), { tone: 'stop', text: 'Not saved. One of its items isn’t finished, so the draft keeps the last menu that was right.' });
  assert.equal(fieldNote(menu, kept, schema, undefined, { inside: true }), null);
  const said = { tone: 'caution', text: 'Text on it is hard to read.' };
  assert.deepEqual(fieldNote(field('title'), state(), schema, undefined, { warn: said.text }), said);
  assert.notDeepEqual(fieldNote(field('title'), state({ readOnly: ['title'] }), schema, undefined, { warn: said.text }), said, 'not to someone who can’t put it right');
});
