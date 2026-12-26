import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { installOff, installedOff } from '../plugin/store.mts'
import { digest, sample } from './calendar.mts'

test('ordinary private store retains exact calendar bytes off and refuses drift', async t => {
  const root = await mkdtemp(join(tmpdir(), 'calendar-package-'))
  t.after(() => rm(root, { recursive: true }))
  const source = join(root, 'source'), store = join(root, 'store')
  await mkdir(store, { mode: 0o700 })
  await cp(join(import.meta.dirname, 'snapshot'), source, { recursive: true })
  await chmod(source, 0o700)
  const pin = await installOff(store, source, digest)
  assert.deepEqual(pin, { id: 'bookings', publisher: 'sample', version: '0.1.0', state: 'off', digest })
  assert.equal(sample().grant.pin, pin.publisher + '/' + pin.id + '@' + pin.version + '#' + pin.digest)
  await chmod(join(source, 'use.md'), 0o600)
  await writeFile(join(source, 'use.md'), 'modified')
  await assert.rejects(installOff(store, source, digest), /changed since review/)
  assert.deepEqual(await installedOff(store), [pin])
})
