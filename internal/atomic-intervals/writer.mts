// Test subprocess only. Parent supplies a private temporary working directory.
import { existsSync, writeSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { bindLocal, writer, request } from './local.mts'

function signal(value: unknown) {
  writeSync(1, JSON.stringify(value) + '\n')
}
if (!process.send) throw new Error('Requires the test parent')
process.once('message', ({ pause, member, ref }) => {
  const db = new DatabaseSync('test.sqlite')
  try {
    db.exec('PRAGMA busy_timeout=0; PRAGMA synchronous=FULL')
    const api = bindLocal(db, 1, point => {
      if (pause !== point) return
      signal(point)
      const deadline = Date.now() + 10000
      const wait = new Int32Array(new SharedArrayBuffer(4))
      while (!existsSync('resume')) {
        if (Date.now() > deadline) throw new Error('Parent failed to resume')
        Atomics.wait(wait, 0, 0, 10)
      }
    }, { ...writer, actor: { ...writer.actor, id: member } })
    const claim = () => api.claim({ ...request, ref })
    try {
      signal(claim())
    } catch (error) {
      if (!(error instanceof Error && 'errcode' in error && error.errcode === 5)) throw error
      signal('busy')
      db.exec('PRAGMA busy_timeout=10000')
      signal(claim())
    }
  } finally {
    db.close()
    process.disconnect()
  }
})
