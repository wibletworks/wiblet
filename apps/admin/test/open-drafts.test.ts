import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Connection } from '../connected/connection.ts';
import { OpenDrafts } from '../connected/open-drafts.ts';
import type { Body, Field, SaveRequest } from '../src/index.ts';

const FIELDS: Field[] = [{ id: 'title', label: 'Title', type: 'text' }];
function server() {
  const stored: { [id: string]: { revision: number; body: Body } } = { tides: { revision: 1, body: { title: 'Tides' } }, banks: { revision: 4, body: { title: 'Banks' } } }, opened: string[] = [], held: (() => void)[] = [], asked: string[] = [];
  const link = { open: (entry: string) => { opened.push(entry); return {
    gateway: { read: async () => ({ status: 'ok', draft: { draftId: entry, ...structuredClone(stored[entry]!), readOnly: [] } }), save: async (r: SaveRequest) => { await new Promise<void>(ok => held.push(ok)); stored[entry] = { revision: r.baseRevision + 1, body: r.body }; return { status: 'saved', revision: r.baseRevision + 1 }; } },
    recovery: undefined, choices: { read: async (id: string) => { asked.push(id); return { status: 'denied' }; } } }; } } as unknown as Connection;
  return { link, stored, opened, held, asked };
}
const settled = () => new Promise(ok => setTimeout(ok, 5));

test('each entry is opened once, and stays open and goes on saving when someone goes on to the next', async () => {
  const { link, stored, opened, held, asked } = server(), drafts = new OpenDrafts(link, 'u-ada'); let heard = 0; drafts.subscribe(() => heard++);
  drafts.open('tides', 'show', FIELDS); drafts.open('tides', 'show', FIELDS); await settled();
  const tides = drafts.get('tides')!; assert.equal(tides.session.get().phase, 'saved'); assert.deepEqual(opened, ['tides']); assert.ok(heard > 1);
  const at = drafts.count(); tides.session.edit('title', 'High tides'); assert.ok(drafts.count() > at); assert.equal(drafts.unsaved(), true);
  drafts.open('banks', 'show', FIELDS); await new Promise(ok => setTimeout(ok, 600)); held.forEach(go => go()); await settled();
  assert.equal(stored.tides!.body.title, 'High tides'); assert.equal(drafts.unsaved(), false); assert.deepEqual(drafts.all().map(d => d.entry), ['tides', 'banks']);
  // A list that a field got since is asked for too, in the drafts of that collection only.
  drafts.know('other', [...FIELDS, { id: 'room', label: 'Room', type: 'reference', options: [] } as unknown as Field]); assert.equal(asked.length, 0); drafts.know('show', [...FIELDS, { id: 'room', label: 'Room', type: 'reference', options: [] } as unknown as Field]); await settled(); assert.ok(asked.length >= 2);
  drafts.close(); assert.deepEqual(drafts.all(), []); drafts.open('tides', 'show', FIELDS); assert.equal(opened.length, 2, 'nothing opens once the page is left');
});
