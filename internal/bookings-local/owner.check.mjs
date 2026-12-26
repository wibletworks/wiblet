// Disposable SDK owner-route exercise, run via guard.py only.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { generate, planProject, checkRegistration } from '@wiblet/plugin-kit'
import { captureStoredPackage, installOff, installedOff } from './internal/plugin/store.mts'
import { inspectProjectPlugins, readProjectPluginLock } from './internal/plugin/project-lock.mts'
import { pluginPreview } from './apps/server/src/mcp/plugin-catalogue.ts'
import { managementCheck } from './kit/tools/plugin-sdk/management.check.mjs'

const digest = '25829147ca074e39cbeb48828d17ba8752df9aa1137b23bec8f0ebd8578b97e6'
const [prior] = await installedOff('store')
assert.equal(prior.version, '0.1.0')
const old = await captureStoredPackage('store', prior.digest)
const read = dir => new Map(readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(item => item.isFile()).map(item => {
    const path = join(item.parentPath, item.name)
    return [path.slice(dir.length + 1), readFileSync(path)]
  }))
const next = read('schedule')
const { report, valid } = generate(next, [old.pin])
assert.equal(report.pin.digest, digest)
assert.deepEqual(report.mcp.tools, [])
assert.deepEqual(report.mcp.excluded, [{ id: 'bookings.calendar', reason: 'unsupported' }])
assert.deepEqual(report.mcp.candidates.map(c => [c.name, c.registered, c.agents]), [['bookings.schedule', false, false]])
const list = columns => valid('bookings.schedule', JSON.stringify({ columns, offset: 0, limit: 10 }))
assert.equal(list(['state']), true)
for (const field of ['memo', 'window', 'slot', 'member', 'units', 'capacity']) assert.equal(list([field]), false)
assert.equal(valid('bookings.calendar', JSON.stringify({ columns: ['state'], offset: 0, limit: 10 })), false)

const host = { inspectProjectPlugins, readProjectPluginLock, planProject, isAddress: () => false }
const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args])
const load = path => import(pathToFileURL(join(process.cwd(), path)).href)
const check = await managementCheck(process.cwd(), git, load, host)
function input(packages, inventory) {
  const { lock } = planProject(packages)
  return { manifest: JSON.stringify(lock), configuredGit: [], inventory,
    scope: { site: 'example', stage: 'test', generation: 1 + inventory.length, epoch: 1,
      database: '11111111-1111-1111-1111-111111111111' },
    captures: lock.plugins.map(({ id, source }, i) =>
      ({ id, source, origin: 'source', sourcePin: 'd'.repeat(64), files: packages[i] })) }
}
const first = input([old.files], [])
const previous = JSON.parse(first.manifest).plugins.map(({ required, ...p }) =>
  ({ ...p, sourcePin: 'd'.repeat(64), state: 'off' }))
// The SDK owner regression deliberately removes a second required capture.
// The standard template is a sibling in this test lock, never a dependency.
const alternate = input([next, read('kit/tools/plugin-sdk/template')], previous)
await check(first, new Map(), alternate)
assert.deepEqual(await installedOff('store'), [prior])

// Independently check the updated bytes in the OFF store. Owner intent above
// is neither an approval nor an instruction to install or activate anything.
const installed = await installOff('store', 'schedule', digest)
assert.equal(installed.state, 'off')
const { pin, files } = await captureStoredPackage('store', digest)
const scope = { site: 'example', stage: 'test', agent: 'reader' }
const grant = { pin, operations: ['bookings.schedule'], services: false }
const preview = pluginPreview(scope, { withPlugins: async use => use({ ...scope, authenticated: true,
  current: true, generation: 2, expires: 10, packages: [{ pin, state: 'off', files }], grants: [grant] }, 1) })
const find = async () => (await preview.call('core_plugin_operations_find_v1', {})).structuredContent
assert.deepEqual((await find()).operations.map(op => op.operation), ['bookings.schedule'])
grant.operations = ['bookings.schedule', 'bookings.calendar']
const plan = planProject([files], [old.pin])
assert.deepEqual(checkRegistration([files], [old.pin], plan.lock, await find()),
  { format: 1, compatible: true, registered: false })
console.log('Schedule state only, calendar excluded, exact 0.2.0 upgrade retained OFF', digest)
