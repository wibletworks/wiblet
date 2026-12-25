import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepSidebar, lettersFor, sidebarCollapsed } from '../src/ui/sidebar.ts';

test('each person has the sidebar as they left it, and a browser that keeps nothing has it wide', () => {
  const kept = new Map<string, string>(), store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
  assert.equal(sidebarCollapsed('jo', store), false, 'wide at first');
  keepSidebar('jo', true, store);
  assert.equal(sidebarCollapsed('jo', store), true); assert.equal(sidebarCollapsed('kit', store), false, 'someone else in the same browser');
  keepSidebar('jo', false, store);
  assert.deepEqual([...kept], [], 'and nothing is left of it');
  keepSidebar(undefined, true, store); assert.deepEqual([...kept], []); assert.equal(sidebarCollapsed(undefined, store), false);
  const shut = { getItem: (): never => { throw new Error('No storage'); }, setItem: (): never => { throw new Error('No storage'); }, removeItem: (): never => { throw new Error('No storage'); } };
  assert.equal(sidebarCollapsed('jo', shut), false); keepSidebar('jo', true, shut); keepSidebar('jo', false, shut);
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
