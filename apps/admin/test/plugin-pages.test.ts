import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extendPages, registerPages, resolvePage, mayReadRecords, type Access, type Registration } from '../src/plugin-pages.ts';

const reg: Registration = {
  site: 'shop', stage: 'test', publicOperations: ['show'], plugin: 'stock', table: 'items', pin: 'one', list: ['name'], states: ['ready', 'held'],
  operations: { show: { do: 'list', by: 'read', of: 'items' }, hold: { do: 'move', by: 'handle', in: 'items', to: ['held'] } }
};
const list = { kind: 'list', size: 5, columns: [{ field: 'name', label: 'Name' }] };
const page = {
  version: 1, id: 'stock.items', title: 'Stock', right: 'read', read: 'show',
  move: { operation: 'hold', right: 'handle' }, custom: { element: 'map', tokens: 1 },
  blocks: [{ kind: 'heading', words: 'Items' }, { kind: 'text', words: 'On hand' }, list]
};
const grant = { site: 'shop', person: 'one', stage: 'test', plugin: 'stock', pin: 'one', rights: ['read', 'handle'] };
const access: Access = { site: 'shop', person: 'one', stage: 'test', enabled: true, allowed: ['show', 'hold'], grant };
const catalogue = registerPages(reg, [page]);
const open = (change: Partial<Access>) => resolvePage(catalogue, { ...access, ...change }, page.id);

test('reject the whole set on a collision, unknown presentation or undeclared binding', () => {
  assert.throws(() => registerPages(reg, [page, page]));
  for (const bad of [
    { version: 2 }, { id: 'other.items' }, { title: '  ' }, { style: {} }, { href: '/' }, { html: '' },
    { read: 'hold' }, { read: 'constructor' }, { right: 'handle' }, { move: { operation: 'hold', right: 'read' } },
    { custom: { ...page.custom, src: '/' } }, { custom: { element: 'map', tokens: 2 } },
    { blocks: [] }, { blocks: [{ kind: 'text', words: 'No fallback' }] },
    ...[{ size: 31 }, { kind: 'script' }, { columns: [{ field: 'note', label: 'Note' }] },
      { columns: [...list.columns, ...list.columns] }].map(change => ({ blocks: [{ ...list, ...change }] }))
  ]) assert.throws(() => registerPages(reg, [{ ...page, ...bad }]), /Invalid plugin page/);
  assert.throws(() => registerPages({ ...reg, table: 'other' }, [page]));
});

test('require the selected stage, person, registration and intersected rights', () => {
  assert.deepEqual(open({})?.targets, ['held']);
  assert.equal(open({})?.nav.href, '#/plugins/stock.items');
  assert.equal(resolvePage(catalogue, access, 'stock.missing'), undefined);
  for (const change of [{ person: null }, { person: 'two' }, { stage: 'live' }, { allowed: ['hold'] },
    { grant: { ...grant, pin: 'old' } }, { grant: { ...grant, plugin: 'other' } }, { grant: { ...grant, rights: ['handle'] } }])
    assert.equal(open(change), undefined);
  assert.deepEqual(open({ allowed: ['show'] })?.targets, []);
  assert.deepEqual(open({ grant: { ...grant, rights: ['read'] } })?.targets, []);
});

test('switching off removes the page but preserves separately authorised host reads', () => {
  const off = { ...access, enabled: false, allowed: [] };
  assert.equal(open(off), undefined);
  assert.equal(mayReadRecords(reg, off), true);
  assert.equal(mayReadRecords(reg, { ...off, stage: 'live' }), false);
});

test('project additions need approved source, public operations and the same viewer grant', () => {
  const source = { site: 'shop', stage: 'test', pin: 'one', revision: 'reviewed' };
  const { move, ...view } = page;
  const id = 'site.stock.dashboard';
  const file = { version: 1, plugin: 'stock', pages: [{ ...view, id }] };
  const both = extendPages(catalogue, source, file);
  const approved = { ...access, approvedRevision: source.revision };
  assert.ok(resolvePage(both, approved, id));
  assert.ok(resolvePage(both, access, page.id));
  for (const change of [{ site: 'other' }, { stage: 'live' }, { approvedRevision: 'old' }, { person: null }, { allowed: [] }])
    assert.equal(resolvePage(both, { ...approved, ...change }, id), undefined);
  assert.throws(() => extendPages(both, source, file));
  assert.throws(() => extendPages(catalogue, { ...source, site: 'other' }, file));
  assert.throws(() => extendPages(catalogue, source, { ...file, pages: [view] }));
  assert.throws(() => extendPages(catalogue, source, { ...file, pages: [{ ...view, id, move }] }));
});
