import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeCopy, planReplay, type Copy } from '../src/replay-plan.ts';

const id = (n: number) => '11111111-1111-4111-8111-111111111111'.replaceAll('1', String(n));
const source = 'a'.repeat(64), scope = { name: id(1), stage: 'test' as const, epoch: 1 };
const policy = '{"single":true,"number":9007199254740993,"fresh":10,"wall":1,"up":1,"boot":"例","open":{}}';
const change = (line: number, writer: number) => [String(line), String(writer), JSON.stringify({
  op: 'INSERT', table: 'attempts', before: null, after: {
    form: 'test', key: String(line).padStart(16, '0'), receipt: id(line), rush: false,
    at: '2026-12-25T12:00:00+00:00', seal: '\\x' + 'ab'.repeat(32), sealed_by: 'fixture', act: 'test',
  },
})];

function copy(n: number, before: Copy | null, records: string[][]): Copy {
  const bytes = records.reduce((size, row) => size + Buffer.byteLength(row.join('')), 0);
  return describeCopy(source, { mark: { ...scope, id: id(n) }, previous: before?.manifest.mark ?? null, records, bytes },
    before?.manifest.digest ?? null);
}
const anchor = (end: Copy) => ({ ...scope, source, base: id(2), head: end.manifest.mark, digest: end.manifest.digest });
const base = copy(2, null, [['policy', policy]]);
const first = copy(3, base, [change(3, 10), change(4, 11), change(6, 10)]);
const late = copy(4, first, [change(1, 9), change(2, 9)]);
const end = copy(5, late, []);
const chain = [base, first, late, end];

test('the empty full copy matches an independently calculated UTF-8 SHA-256 vector', () => {
  const empty = copy(2, null, []);
  assert.equal(empty.manifest.digest, '92243b938609b61b9aef786e4802994ff49c0b678753676ab4a7b0b41def97b7');
  assert.equal(planReplay(anchor(empty), [empty]).rows, 0);
});

test('preserve interleaving, late lower lines and an empty final snapshot', () => {
  const result = planReplay(anchor(end), chain);
  assert.equal(result.dispatch, false);
  assert.equal(result.rows, 6);
  assert.deepEqual(result.intervals.map(i => i.transactions), [[],
    [{ writer: '10', indexes: [0, 2] }, { writer: '11', indexes: [1] }], [{ writer: '9', indexes: [0, 1] }], []]);
  assert.deepEqual(planReplay(anchor(end), structuredClone(chain)), result);
});

test('reject missing, stale, repeated or mixed intervals and changed expected identity', () => {
  for (const broken of [[], [first, late, end], [base, late, end], [base, first, late],
    [base, first, first, late, end], [base, late, first, end], [base, copy(3, base, []), late, end]]) {
    assert.throws(() => planReplay(anchor(end), broken));
  }
  for (const mismatch of [{ name: id(8) }, { stage: 'production' as const }, { source: 'b'.repeat(64) },
    { epoch: 2 }, { base: id(7) }, { head: id(3) }, { digest: 'f'.repeat(64) }]) {
    assert.throws(() => planReplay({ ...anchor(end), ...mismatch }, chain));
  }
  const mixed = structuredClone(chain);
  mixed[1]!.manifest = { ...mixed[1]!.manifest, epoch: 2 };
  assert.throws(() => planReplay(anchor(end), mixed));
});

test('hash exact row strings and reject truncation even when field lengths or parsed numbers match', () => {
  const altered = structuredClone(chain);
  altered[0]!.records[0]![1] = policy.replace('0993', '0992');
  assert.throws(() => planReplay(anchor(end), altered));
  const short = structuredClone(chain);
  short[1]!.records.pop();
  assert.throws(() => planReplay(anchor(end), short));
  const other = copy(2, null, [['policy', policy.replace('0993', '0992')]]);
  assert.notEqual(other.manifest.digest, base.manifest.digest);
  assert.throws(() => planReplay(anchor(base), [other]));
});

test('even internally consistent hashes cannot admit a split writer, reused line, wrong order or held job', () => {
  for (const rows of [[change(7, 10)], [change(6, 12)], [change(8, 12), change(7, 12)],
    [['7', '12', '{}']], [['7', '12', '{"op":"INSERT","table":"jobs","before":null,"after":{"state":"sending"}}']]]) {
    const broken = copy(4, first, rows);
    assert.throws(() => planReplay(anchor(broken), [base, first, broken]));
  }
  const repeated = copy(2, first, []);
  assert.throws(() => planReplay(anchor(repeated), [base, first, repeated]));
  for (const table of ['jobs', 'intents', 'bridge', 'journal', 'other.policy']) {
    const broken = copy(2, null, [[table, policy]]);
    assert.throws(() => planReplay(anchor(broken), [broken]));
  }
});

test('bound the chain, row count, field bytes and total interval bytes', () => {
  assert.throws(() => planReplay(anchor(base), Array(129).fill(base)));
  assert.throws(() => copy(2, null, Array(10_001).fill(['policy', policy])));
  assert.throws(() => copy(2, null, [['policy', '例'.repeat(100_000)]]));
  assert.throws(() => copy(2, null, Array(65).fill(['policy', 'x'.repeat(262144)])));
});
