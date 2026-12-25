import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lettersFor, remembers } from '../src/ui/sidebar.ts';

test('each person has the sidebar as they left it', () => {
  const kept = new Map<string, string>(), store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
  const page = remembers(store); assert.equal(page.collapsed('jo'), false, 'wide at first');
  page.keep('jo', true); assert.equal(page.collapsed('jo'), true); assert.equal(page.collapsed('kit'), false, 'someone else in the same browser');
  const next = remembers(store); assert.equal(next.collapsed('jo'), true, 'in the next page too'); assert.equal(next.collapsed('kit'), false);
  next.keep('jo', false); assert.deepEqual([...kept], [], 'and nothing is left of it');
  assert.equal(page.collapsed('jo'), true, 'what another tab does waits until this one is loaded again');
});

test('without a name to remember it for, or a browser that keeps it, it still lasts as long as the page', () => {
  const no = (): never => { throw new Error('No storage'); };
  for (const [person, store] of [['jo', { getItem: no, setItem: no, removeItem: no }], [undefined, { getItem: () => 'icons', setItem: no, removeItem: no }]] as const) {
    const page = remembers(store); assert.equal(page.collapsed(person), false); page.keep(person, true); assert.equal(page.collapsed(person), true); page.keep(person, false); assert.equal(page.collapsed(person), false);
  }
});

test('names that begin alike get a second letter that tells them apart', () => {
  for (const [names, marks] of [
    [['Exhibitions', 'Venues'], ['E', 'V']],
    [['Exhibitions', 'Events', 'Venues'], ['Ex', 'Ev', 'V']],
    [['Events', 'Evenings', 'Even more'], ['Ev', 'Ee', 'EM']],
    [['Artists', 'Artist talks'], ['Ar', 'AT']],
    [['émile', 'Zürich', '2027 plans', '“Quoted”'], ['É', 'Z', '2', 'Q']],
    [['展覧会', '展示'], ['展覧', '展示']],
    [['E', 'Events'], ['E', 'Ev']],
    [['Notes', 'Notes'], ['No', 'Nt']],
    [['…', ''], ['·', '·']],
    [[], []],
  ] as const) assert.deepEqual(lettersFor([...names]), marks, names.join(', '));
});
