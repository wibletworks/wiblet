import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import type { RecordSchema } from '../src/contracts.ts';
import { DraftSession } from '../src/draft-session.ts';
import { PageWriting, longOf, textsOf } from '../src/page-writing.ts';
import type { FromFrame } from '../src/preview-bridge.ts';

const schema: RecordSchema = { label: 'Show', titleField: 'title', fields: [
  { id: 'title', label: 'Title', type: 'text' }, { id: 'sub', label: 'Subtitle', type: 'text' }, { id: 'opens', label: 'Opens', type: 'date' }, { id: 'about', label: 'Description', type: 'long-text' }] };
const listed = [{ id: 'title:a', fieldIds: ['title'] }, { id: 'top:a', fieldIds: ['title', 'sub', 'opens'] }, { id: 'gone:a', fieldIds: ['secret'] }, { id: 'about:a', fieldIds: ['about'] }];
type Write = Extract<FromFrame, { type: 'write' }>;

async function open(more: object = {}) {
  const drafts = new MemoryDrafts({ a: { title: 'Tides', sub: '', opens: '2027-02-05', about: 'Pencil on card.', ...more } });
  const session = new DraftSession({ draftId: 'a', gateway: drafts.as('Jo'), merges: ['about'], schedule: () => () => {} });
  await session.open();
  const sent: any[] = [], begun: any[] = [], left: string[] = [], composed: (string | null)[] = []; let ends = 0, on = true, edits = true;
  const writing = new PageWriting({
    session: { edit: (f, v) => session.edit(f, v), clash: (f, v) => session.clash(f, v), compose: f => { composed.push(f); session.compose(f); }, leave: f => { left.push(f); session.leave(f); } },
    texts: () => on ? textsOf(schema, session.get()) : {}, long: () => longOf(schema), saved: f => String(session.get().saved[f] ?? ''), send: m => sent.push(m), open: () => edits, onBegin: at => begun.push(at), onEnd: () => { ends++; } });
  let n = 0;
  const kit = async (field: string, value: string) => {
    const { revision, body } = drafts.current('a');
    await drafts.as('Kit').save({ draftId: 'a', operationId: `kit-${++n}`, baseRevision: revision, body: { ...body, [field]: value } });
    await session.refresh(); writing.look();
  };
  /** The caret is at the end unless said otherwise. */
  const say = (text: string, m: Partial<Write> = {}, page: typeof listed | undefined = listed) => writing.hear({ session: 's', generation: 4, type: 'write', n: 1, occurrence: 'title:a', part: null, drawn: 'Tides', text, from: text.length, to: text.length, composing: false, ...m }, page);
  return { drafts, session, writing, sent, begun, left, kit, say, ends: () => ends, title: () => session.get().body.title, off: () => { on = false; writing.look(); }, browse: () => { edits = false; }, composed };
}

test('what is typed goes to the field the area leads to, and nowhere else', async () => {
  const { say, writing, session, sent, begun, left, ends, title } = await open();
  say('Tides'); assert.deepEqual(sent, []); assert.deepEqual(begun, [{ fieldIds: ['title'], fieldId: 'title', late: false }]);
  assert.deepEqual(session.get().unsaved, [], 'starting changes nothing');
  say('Tides a'); say('Tides an'); assert.equal(title(), 'Tides an'); assert.deepEqual(session.get().unsaved, ['title']);
  writing.done(1); assert.deepEqual([left, ends(), writing.fieldId], [['title'], 1, null]);
  say('Tides and more'); assert.equal(title(), 'Tides an', 'an ended one isn’t listened to');
  say('Tide', { n: 2, drawn: 'Tides an' }); assert.equal(title(), 'Tide', 'a new one is');
});

test('a part of an area leads to its own field', async () => {
  const { say, session } = await open();
  say('Low water', { occurrence: 'top:a', part: 'sub', drawn: '' });
  assert.equal(session.get().body.sub, 'Low water'); assert.equal(session.get().body.title, 'Tides');
});

test('it can’t begin on an older page, in an area that isn’t listed, or in a field that isn’t a text this person may change', async () => {
  const { say, sent, session, drafts, writing } = await open();
  writing.hear({ session: 's', generation: 3, type: 'write', n: 1, occurrence: 'title:a', part: null, drawn: 'Tides', text: 'Mine', from: 4, to: 4, composing: false }, undefined);
  assert.deepEqual(sent, [{ type: 'stop', n: 1, drop: true }]);
  for (const [n, wrong] of ([{ occurrence: 'title:b' }, { occurrence: 'top:a' }, { occurrence: 'top:a', part: 'opens' }, { part: 'sub' }, { occurrence: 'gone:a' }, { part: '__proto__' }] as Partial<Write>[]).entries()) {
    sent.length = 0; say('Mine', { n: n + 2, ...wrong });
    assert.deepEqual(sent, [{ type: 'stop', n: n + 2, drop: true }], JSON.stringify(wrong));
    say('Mine', { n: n + 2 }); assert.equal(sent.length, 1, 'and that one stays refused');
  }
  drafts.limits.set('Jo', { locked: ['title'] }); await session.refresh();
  sent.length = 0; say('Mine', { n: 20 }); assert.deepEqual(sent, [{ type: 'stop', n: 20, drop: true }]);
  assert.deepEqual(session.get().unsaved, []); assert.equal(writing.fieldId, null);
});

test('once begun, a newer page doesn’t interrupt it, and it can’t move to another area', async () => {
  const { say, title, session } = await open();
  say('Tides'); say('Tides 2', { generation: 2 }); assert.equal(title(), 'Tides 2');
  say('Other', { occurrence: 'top:a', part: 'sub' }); say('Other', { occurrence: 'top:a' }); say('Other', { part: 'title' });
  assert.deepEqual([title(), session.get().body.sub], ['Tides 2', '']);
});

test('someone else’s words arrive with the caret beside the same words, and a letter typed at that moment asks', async () => {
  const { say, kit, sent, title, session, drafts, writing } = await open();
  say('Tides', { from: 2, to: 2 }); sent.length = 0;
  await kit('title', 'New Tides'); assert.deepEqual(sent, [{ type: 'text', n: 1, was: 'Tides', text: 'New Tides', from: 6, to: 6 }]);
  // A letter was already on its way when they arrived. It was typed over the older text, so neither replaces the other.
  sent.length = 0; say('Tides!'); assert.deepEqual([title(), sent.length], ['Tides!', 0]);
  assert.deepEqual(session.get().conflicts.title, { mine: 'Tides!', theirs: 'New Tides', by: 'Kit' }); assert.equal(session.get().phase, 'conflict');
  say('Tides!!'); assert.equal(session.get().conflicts.title?.mine, 'Tides!!'); session.retry(); await new Promise(r => setTimeout(r));
  assert.equal(drafts.current('a').body.title, 'New Tides', 'and nothing is sent until someone chooses');
  session.resolve('title', 'theirs'); writing.look(); assert.deepEqual(sent, [{ type: 'text', n: 1, was: 'Tides!!', text: 'New Tides', from: 9, to: 9 }]);
});

test('when both changed a title, what was typed stays on the page and the draft keeps theirs until someone chooses', async () => {
  const { say, kit, sent, title, session, drafts } = await open();
  say('Tides'); say('High tides'); sent.length = 0;
  await kit('title', 'Low tides'); assert.equal(title(), 'High tides'); assert.deepEqual(sent, []);
  assert.equal(session.get().conflicts.title?.theirs, 'Low tides');
  say('High tides now'); assert.equal(session.get().conflicts.title?.mine, 'High tides now'); assert.equal(drafts.current('a').body.title, 'Low tides');
});

test('nothing changes a text while a character is being composed in it', async () => {
  const { say, kit, sent, title, composed, session, writing } = await open();
  say('Tides', { composing: true }); assert.deepEqual(composed, ['title']); sent.length = 0;
  await kit('title', 'Low tides'); assert.equal(title(), 'Tides', 'the session waits too');
  session.edit('title', 'From elsewhere'); writing.look(); assert.deepEqual(sent, [], 'and whatever comes, nothing is put into it');
  session.edit('title', 'Tides'); say('Tidesに', { composing: true }); say('Tides日'); assert.deepEqual(composed, ['title', null]); assert.equal(title(), 'Tides日');
  say('Tides日本', { composing: true }); writing.done(1); assert.deepEqual(composed, ['title', null, 'title', null], 'ending ends that as well');
});

test('letters still on their way when the person goes elsewhere are heard, until the frame says it is done', async () => {
  const { say, writing, sent, title, ends, browse } = await open();
  say('Tides ou'); sent.length = 0; writing.leave(); assert.deepEqual([sent, ends()], [[{ type: 'stop', n: 1, drop: false }], 0]);
  browse(); say('Tides out'); assert.equal(title(), 'Tides out'); writing.done(1); assert.equal(ends(), 1);
  say('Tides out!'); assert.equal(title(), 'Tides out');
  sent.length = 0; say('Tides out', { n: 2, drawn: 'Tides out' }); say('Tides out again', { n: 2, drawn: 'Tides out' });
  assert.deepEqual([writing.fieldId, title(), sent], [null, 'Tides out', [{ type: 'stop', n: 2, drop: true }]], 'nothing begins while browsing');
});

test('what the person has typed at the side since is theirs too, so a late letter from the page asks nothing', async () => {
  const { say, writing, session, title } = await open();
  say('Tides o'); writing.leave(); session.edit('title', 'High Tides o'); say('Tides ou'); assert.deepEqual([title(), session.get().conflicts], ['High Tides ou', {}]);
  const two = await open(); two.say('Tides o'); two.writing.leave(); two.session.edit('title', 'Banks'); two.say('Tides ou'); assert.deepEqual([two.title(), two.session.get().conflicts], ['Banks', {}]);
});

test('someone else’s text is sent once, and its arrival on the page is no edit', async () => {
  const { say, kit, writing, sent, session } = await open();
  say('Tides'); sent.length = 0; await kit('title', 'Low tides'); writing.look(); writing.look(); assert.equal(sent.length, 1);
  say('Low tides'); assert.deepEqual([sent.length, session.get().unsaved, session.get().conflicts], [1, [], {}]);
});

test('two people’s words in a long text are put together, also when they cross on the way', async () => {
  const { say, kit, sent, session, writing } = await open(), at = { occurrence: 'about:a', drawn: 'Pencil on card.' }, about = () => session.get().body.about;
  say('Pencil on card.', at); say('Pencil on card.\n\nForty', at); sent.length = 0;
  await kit('about', 'New work. Pencil on card.'); assert.equal(about(), 'New work. Pencil on card.\n\nForty');
  assert.deepEqual(sent, [{ type: 'text', n: 1, was: 'Pencil on card.\n\nForty', text: 'New work. Pencil on card.\n\nForty', from: 32, to: 32 }]);
  say('Pencil on card.\n\nForty sheets', at); assert.equal(about(), 'New work. Pencil on card.\n\nForty sheets', 'typed over the older one, and put together');
  writing.share('title'); assert.equal(sent.at(-1).type, 'text'); writing.share('about'); assert.deepEqual(sent.at(-1), { type: 'shared', n: 1 });
  const two = await open(); two.say('Pencil on card.', at); await two.kit('about', 'Charcoal on card.'); two.say('Ink on card.', at);
  assert.deepEqual([two.session.get().body.about, two.session.get().conflicts.about?.theirs], ['Ink on card.', 'Charcoal on card.'], 'the same words ask');
});

test('a title that comes with lines in it, or whose draft is gone, ends typing without a question', async () => {
  const one = await open(); one.say('Tides'); one.sent.length = 0; await one.kit('title', 'Low\ntides');
  assert.deepEqual([one.sent, one.session.get().conflicts], [[{ type: 'stop', n: 1, drop: true }], {}]);
  const two = await open(); two.say('Tides'); two.sent.length = 0; two.drafts.edits.delete('a'); await two.session.refresh(); assert.equal(two.session.get().phase, 'missing');
  two.writing.look(); assert.deepEqual(two.sent, [{ type: 'stop', n: 1, drop: true }]);
});

test('it ends when the right to change the field goes, or the draft is no longer what is shown', async () => {
  const one = await open(); one.say('Tides'); one.say('Tides mine'); one.sent.length = 0;
  one.drafts.limits.set('Jo', { locked: ['title'] }); await one.session.refresh(); one.writing.look();
  assert.deepEqual(one.sent, [{ type: 'stop', n: 1, drop: true }]); one.say('Tides mine and more');
  assert.equal(one.title(), 'Tides mine', 'kept to copy'); assert.equal(one.drafts.current('a').body.title, 'Tides');
  const two = await open(); two.say('Tides'); two.sent.length = 0; two.off(); assert.deepEqual(two.sent, [{ type: 'stop', n: 1, drop: true }]);
});
