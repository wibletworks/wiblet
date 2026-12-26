// Isolated host for the read-only calendar candidate. Never loaded by the app.
import { registerPages, resolvePage, type Access } from '../../apps/admin/src/plugin-pages.ts'
import { inventory, validInput, type Proposal } from '../../docs/plugins/bookings/contract.mts'

type Calendar = Proposal['bookings.calendar']
export const operation = 'bookings.calendar'
const descriptor = inventory[operation]
const name = 'bookings_calendar_v' + descriptor.major
export const digest = '44681e88c44558d017312927409b9608b3068d88f19f03d33a8f545a8930f3ea'
const scope = { site: 'demo', stage: 'test', plugin: 'bookings', pin: 'sample/bookings@0.1.0#' + digest }
const catalogue = registerPages({ ...scope, table: 'reservations', states: ['held', 'confirmed', 'cancelled', 'expired'],
  list: ['slot', 'window'], publicOperations: ['calendar'],
  operations: { calendar: { do: 'list', by: 'read', of: 'reservations' } },
}, [{ version: 1, id: operation, title: 'Bookings', right: 'read', read: 'calendar',
  blocks: [{ kind: 'table', size: 10, columns: [{ field: 'slot', label: 'Slot' }, { field: 'window', label: 'Time' }] }] }])

// Trusted synthetic decisions passed by the test host, never adapter inputs.
export type Decision = Omit<Access, 'grant'> & {
  grant?: Access['grant'] | null
  realm: 'staff' | 'member'; generation: number; expires: number; approved: boolean
  slots: string[]; rows: string[]; capacity: boolean; delegated: boolean
}
export function sample(): Decision & Access {
  return { site: scope.site, stage: scope.stage, person: 'staff1', enabled: true, allowed: ['calendar'],
    grant: { ...scope, person: 'staff1', rights: ['read'] }, realm: 'staff', generation: 3,
    expires: 101, approved: true, slots: ['s1', 's3'], rows: ['r1'], capacity: false, delegated: true }
}

const at = '2030-01-01T00:00:00.000Z'
const until = '2030-01-02T00:00:00.000Z'
export const query = { entry: 'gallery', from: at, until, limit: 10 }
// Synthetic plugin-owned data, separate from equipment allocations and Forms.
const slots = [1, 2, 3].map(i => ({ ref: 's' + i, entry: 'gallery', revision: 1, capacity: 4,
  start: '2030-01-01T1' + i + ':00:00.000Z', end: '2030-01-01T1' + (i + 1) + ':00:00.000Z', zone: 'UTC' }))
const rows = [
  { ref: 'r1', revision: 2, slot: 's1', state: 'confirmed' as const, member: 'private1' },
  { ref: 'r2', revision: 1, slot: 's2', state: 'held' as const, member: 'private2' },
  { ref: 'r3', revision: 1, slot: 's1', state: 'held' as const, member: 'private3' },
]
function permitted(a: Decision, delegated: boolean) {
  return !!a.grant && a.realm === descriptor.realm && a.approved === true && a.generation === 3 &&
    Number.isSafeInteger(a.expires) && a.expires > 100 && (!delegated || a.delegated === true) &&
    !!resolvePage(catalogue, { ...a, grant: a.grant }, operation)
}
const tool = { name, description: 'Read the approved synthetic gallery calendar',
  inputSchema: { type: 'object', additionalProperties: false, required: ['entry', 'from', 'until', 'limit'],
    properties: { entry: { const: 'gallery' }, from: { const: at }, until: { const: until },
      limit: { type: 'integer', minimum: 10, maximum: 50 } } } }
type Surface = typeof descriptor.surfaces[number]
export function dispatch(a: Decision, surface: Surface, id: string, major: number, input: unknown): Calendar['result'] {
  if (!descriptor.surfaces.some(s => s === surface) || id !== operation || major !== descriptor.major ||
      !permitted(a, surface === 'MCP' || surface === 'CLI')) return { error: 'denied' }
  if (!validInput(id, input)) return { error: 'invalid' }
  const q = input as Calendar['input']
  if (q.entry !== 'gallery' || q.from !== at || q.until !== until || q.limit < 10 || q.cursor !== undefined)
    return { error: 'invalid' }
  const visible = slots.filter(s => a.slots.includes(s.ref)).map(({ capacity, ...slot }) =>
    a.capacity === true ? { ...slot, capacity } : slot)
  return { stage: scope.stage, asOf: at, slots: visible,
    rows: rows.filter(r => a.rows.includes(r.ref) && visible.some(s => s.ref === r.slot))
      .map(({ ref, revision, slot, state }) => ({ ref, revision, slot, state })) }
}
export function tools(a: Decision) { return permitted(a, true) ? [structuredClone(tool)] : [] }
export function callTool(a: Decision, request: { name: string; arguments: unknown }) {
  const result = dispatch(a, 'MCP', request.name === name ? operation : '', descriptor.major, request.arguments)
  return { isError: 'error' in result, content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }
}
export function screen(a: Decision) {
  return stageScreen(a, dispatch(a, 'UI', operation, descriptor.major, query))
}
// Only trusted stage output enters this projection. Intersect with the current
// page scope again and rebuild every field before it reaches the browser.
export function stageScreen(a: Decision, data: Calendar['result']) {
  if (!a.grant || !permitted(a, false) || 'error' in data || data.stage !== a.stage) return undefined
  const slots = data.slots.filter(s => a.slots.includes(s.ref)).map(s => ({
    ref: s.ref, revision: s.revision, entry: s.entry, start: s.start, end: s.end, zone: s.zone,
    ...(a.capacity === true && s.capacity !== undefined ? { capacity: s.capacity } : {}),
  }))
  const result = { stage: data.stage, asOf: data.asOf, slots, ...(data.next ? { next: data.next } : {}),
    rows: data.rows.filter(r => a.rows.includes(r.ref) && slots.some(s => s.ref === r.slot))
      .map(r => ({ ref: r.ref, revision: r.revision, slot: r.slot, state: r.state })) }
  const lines = result.rows.map(r => {
    const slot = result.slots.find(s => s.ref === r.slot)!
    return { id: r.ref, state: r.state, values: { slot: slot.ref, window: slot.start + ' – ' + slot.end } }
  })
  const access: Access = { site: a.site, stage: a.stage, person: a.person, enabled: a.enabled,
    grant: { ...a.grant, rights: ['read'] }, allowed: ['calendar'] }
  return { result, props: { catalogue: structuredClone(catalogue), access,
    pageId: operation, lines, filter: '', retry() {} } }
}
