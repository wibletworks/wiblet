import assert from 'node:assert/strict'
import test from 'node:test'
import { actor, fixture, grant, reader, request, writer } from '../../../internal/atomic-intervals/local.mts'

test('exact owner approval and current member rights on every call including retry', t => {
  const f = fixture(t)
  assert.ok('receipt' in f.bind(writer).claim(request))
  const denied = { error: 'denied' }
  for (const changes of [{ ownerApproved: false }, { revoked: true }, { expires: 100 },
    { site: 'other' }, { stage: 'dev' }, { publisher: '*' }, { plugin: 'other' }, { generation: 2 },
    { version: 'latest' }, { digest: 'b'.repeat(64) }, { major: 2 }, { capability: '*' },
    { resource: '*' }, { action: 'read' }, { operation: 'equipment.times' }]) {
    assert.deepEqual(f.bind({ ...writer, grant: { ...grant, ...changes } }).claim(request), denied)
  }
  for (const changes of [{ active: false }, { realm: 'admin' }, { site: 'other' }, { stage: 'dev' }]) {
    assert.deepEqual(f.bind({ ...writer, actor: { ...actor, ...changes } }).claim(request), denied)
  }
  assert.deepEqual(f.bind({ ...writer, right: 'equipment.times' }).claim(request), denied)
  assert.deepEqual(f.bind(reader).claim(request), denied)
  assert.deepEqual(f.bind(writer).read('left'), denied)
  assert.deepEqual(f.counts(), [1, 1, 1, 1])
})

test('approved slot reads disclose no occupancy, owner or receipt', t => {
  const { bind } = fixture(t)
  const before = bind(reader).read('left')
  assert.deepEqual(before, { ref: 'left', revision: 1, start: 0, end: 5 })
  assert.ok('receipt' in bind(writer).claim(request))
  assert.deepEqual(bind(reader).read('left'), before)
  assert.deepEqual(bind(reader).read('missing'), { error: 'denied' })
})

test('adjacent claims share capacity and a spanning claim checks peak usage', t => {
  const { bind, counts } = fixture(t, 2)
  const { claim } = bind(writer)
  assert.ok('receipt' in claim(request))
  assert.ok('receipt' in claim({ ...request, ref: 'right', key: 'second' }))
  assert.ok('receipt' in claim({ ...request, ref: 'both', key: 'third' }))
  assert.deepEqual(claim({ ...request, ref: 'both', key: 'fourth' }), { error: 'full' })
  assert.deepEqual(counts(), [3, 3, 3, 3])
})

test('different members using the same key contend independently in either serial order', t => {
  for (const ids of [['m1', 'm2'], ['m2', 'm1']]) {
    const { bind } = fixture(t)
    const [first, second] = ids.map(id => bind({ ...writer, actor: { ...actor, id } }))
    assert.ok('receipt' in first!.claim({ ...request, ref: 'right' }))
    assert.deepEqual(second!.claim({ ...request, ref: 'both' }), { error: 'full' })
  }
})

test('rollback before commit and same-key recovery after lost acknowledgement survive reopen', t => {
  const f = fixture(t)
  assert.throws(() => f.bind(writer, 'before').claim(request), /injected interruption/)
  f.reopen()
  assert.deepEqual(f.counts(), [0, 0, 0, 0])
  assert.deepEqual(f.bind(writer, 'after').claim(request), { error: 'outcome-unknown' })
  f.reopen()
  const recovered = f.bind(writer).claim(request)
  assert.ok('receipt' in recovered && recovered.replayed)
  assert.deepEqual(f.bind(writer).claim(request), recovered)
  assert.deepEqual(f.bind(writer).claim({ ...request, units: 2 }), { error: 'key-conflict' })
  assert.deepEqual(f.counts(), [1, 1, 1, 1])
})

test('invalid and stale claims leave no mutation', t => {
  const { bind, counts } = fixture(t)
  const { claim } = bind(writer)
  for (const changes of [{ actor }, { stage: 'dev' }, { key: '' }, { units: 0 }, { units: 0.5 },
    { revision: -1 }, { units: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.deepEqual(claim({ ...request, ...changes }), { error: 'invalid' })
  }
  assert.deepEqual(claim({ ...request, revision: 2 }), { error: 'stale' })
  assert.deepEqual(counts(), [0, 0, 0, 0])
})
