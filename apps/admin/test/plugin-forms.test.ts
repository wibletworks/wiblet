import { test } from 'node:test';
import assert from 'node:assert/strict';
import { examples, project, reader } from '../browser/plugin-forms.ts';

test('only permitted references count, including zero for a published form', () => {
  const limited = { ...reader, rows: new Set(['one']) };
  assert.deepEqual(project(limited, 'forms.overview', examples)?.directory?.map(f => [f.id, f.count]),
    [['enquiry', 1], ['question', 0]]);
  assert.deepEqual(project(limited, 'forms.enquiries', examples, 'question')?.lines, []);
  assert.deepEqual(project(limited, 'forms.enquiries', examples)?.lines?.map(r => r.id), ['one']);
  assert.equal(project(reader, 'forms.enquiries', examples, 'unknown'), undefined);
});

test('each native detail uses its own list projection and the project gets no personal fields', () => {
  const rows = examples.map(r => ({ ...r, from: 'never', more: 'never', note: 'never' }));
  const lines = project(reader, 'forms.enquiries', rows)!.lines!;
  assert.deepEqual(lines[0]!.details?.map(d => d.label), ['Form', 'Your name', 'Message']);
  assert.deepEqual(lines[2]!.details?.map(d => d.label), ['Form', 'What would you like to know?']);
  assert.doesNotMatch(JSON.stringify(lines), /never/);
  const shared = project(reader, 'site.forms.questions', rows)!.lines!;
  assert.deepEqual(shared.map(r => r.id), ['one', 'two', 'five']);
  for (const row of shared) {
    assert.deepEqual(Object.keys(row.values), ['form']);
    assert.equal(row.details, undefined);
  }
});

test('even counts disappear on stale authority or project revision', () => {
  for (const change of [{ stage: 'other' }, { site: 'other' }, { approvedRevision: 'other' }, { enabled: false },
    { grant: { ...reader.grant, pin: 'other' } }, { grant: { ...reader.grant, rights: ['handle'] } }, { allowed: [] }])
    for (const id of ['forms.overview', 'forms.enquiries', 'site.forms.questions'])
      assert.equal(project({ ...reader, ...change }, id, examples), undefined);
});
