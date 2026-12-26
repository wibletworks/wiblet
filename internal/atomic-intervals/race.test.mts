import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test, { type TestContext } from 'node:test'
import { fixture, reader, writer, request } from './local.mts'

function start(t: TestContext, folder: string, member: string, ref: string, pause?: string) {
  const child = fork(new URL('./writer.mts', import.meta.url), [], {
    cwd: folder, execArgv: [], stdio: ['ignore', 'pipe', 'inherit', 'ipc'], timeout: 15000,
  })
  const exit = once(child, 'exit')
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await exit
  })
  const lines = createInterface({ input: child.stdout! })[Symbol.asyncIterator]()
  child.send({ member, ref, pause })
  return { exit, kill: () => child.kill('SIGKILL'), async next() {
    const message = await lines.next()
    assert.ok(!message.done, 'writer exited before signalling')
    return JSON.parse(message.value)
  } }
}

for (const duplicate of [false, true]) {
  test(duplicate ? 'same-key writers share one receipt' : 'overlapping writers cannot both win', async t => {
    const f = fixture(t)
    const first = start(t, f.folder, 'm1', 'right', 'before')
    assert.equal(await first.next(), 'before')
    const second = start(t, f.folder, duplicate ? 'm1' : 'm2', duplicate ? 'right' : 'both')
    assert.equal(await second.next(), 'busy')
    writeFileSync(join(f.folder, 'resume'), '')
    const result = await first.next()
    assert.equal(result.replayed, false)
    assert.deepEqual(await second.next(), duplicate
      ? { receipt: result.receipt, replayed: true } : { error: 'full' })
    for (const worker of [first, second]) assert.deepEqual(await worker.exit, [0, null])
    f.reopen()
    assert.deepEqual(f.counts(), [1, 1, 1, 1])
  })
}

for (const phase of ['before', 'after']) {
  test('writer killed ' + phase + ' commit, fresh process retries original key', async t => {
    const f = fixture(t)
    const child = start(t, f.folder, 'm1', 'left', phase)
    assert.equal(await child.next(), phase)
    assert.ok(child.kill())
    assert.deepEqual(await child.exit, [null, 'SIGKILL'])
    f.reopen()
    const expected = phase === 'after' ? 1 : 0
    assert.deepEqual(f.counts(), Array(4).fill(expected))
    const retry = start(t, f.folder, 'm1', 'left')
    const result = await retry.next()
    assert.deepEqual(await retry.exit, [0, null])
    assert.equal(result.replayed, phase === 'after')
    assert.deepEqual(f.bind(writer).claim(request), { receipt: result.receipt, replayed: true })
    assert.deepEqual(f.counts(), [1, 1, 1, 1])
    assert.equal(f.db().prepare('PRAGMA integrity_check').get()!.integrity_check, 'ok')
  })
}

test('waiting writer rechecks grant generation after acquiring the lock', async t => {
  const f = fixture(t)
  f.db().exec('BEGIN IMMEDIATE; UPDATE authority SET generation=4')
  const child = start(t, f.folder, 'm1', 'left')
  assert.equal(await child.next(), 'busy')
  f.db().exec('COMMIT')
  assert.deepEqual(await child.next(), { error: 'denied' })
  assert.deepEqual(await child.exit, [0, null])
  assert.deepEqual(f.bind(reader).read('left'), { error: 'denied' })
  assert.deepEqual(f.counts(), [0, 0, 0, 0])
})
