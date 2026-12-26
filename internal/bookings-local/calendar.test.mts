import assert from 'node:assert/strict'
import test from 'node:test'
import { callTool, dispatch, operation, query, sample, screen, tools } from './calendar.mts'

const request = { name: 'bookings_calendar_v1', arguments: query }
test('one scoped read and identical authorised output across local surfaces', () => {
  const a = sample()
  const ui = screen(a)!
  assert.deepEqual(tools(a).map(t => t.name), [request.name])
  assert.deepEqual(ui.props.lines.map(r => r.id), ['r1'])
  assert.deepEqual(ui.result.slots.map(s => s.ref), ['s1', 's3'])
  assert.doesNotMatch(JSON.stringify(ui.result), /private|capacity|r2|r3|s2|total|remaining/)
  for (const surface of ['API', 'CLI'] as const) assert.deepEqual(dispatch(a, surface, operation, 1, query), ui.result)
  const mcp = callTool(a, request)
  assert.equal(mcp.isError, false)
  assert.deepEqual(mcp.structuredContent, ui.result)
  assert.deepEqual(JSON.parse(mcp.content[0]!.text), ui.result)
  assert.equal(screen({ ...a, capacity: true })!.result.slots[0]!.capacity, 4)
  assert.deepEqual(screen({ ...a, slots: ['s3'] })!.result.rows, [])
})
test('fresh grant and staff checks precede discovery and every read', () => {
  const a = sample()
  for (const patch of [{ realm: 'member' as const }, { site: 'other' }, { stage: 'dev' }, { expires: 100 },
    { approved: false }, { generation: 2 }, { enabled: false }, { person: 'staff2' }, { allowed: [] },
    { grant: { ...a.grant, pin: 'latest' } }, { grant: { ...a.grant, rights: [] } }]) {
    const denied = { ...a, ...patch }
    assert.deepEqual(tools(denied), [])
    assert.equal(screen(denied), undefined)
    assert.deepEqual(callTool(denied, request).structuredContent, { error: 'denied' })
    for (const surface of ['API', 'CLI'] as const)
      assert.deepEqual(dispatch(denied, surface, operation, 1, query), { error: 'denied' })
  }
  assert.deepEqual(tools({ ...a, delegated: false }), [])
  assert.equal(callTool({ ...a, delegated: false }, request).isError, true)
})
test('no fallback for unsupported versions, extra input or unimplemented actions', () => {
  assert.equal(callTool(sample(), { ...request, name: 'bookings_calendar_v2' }).isError, true)
  assert.equal(callTool(sample(), { ...request, arguments: { ...query, actor: 'staff1' } }).isError, true)
  assert.deepEqual(dispatch(sample(), 'API', operation, 2, query), { error: 'denied' })
  assert.deepEqual(dispatch(sample(), 'CLI', 'bookings.cancel', 1, query), { error: 'denied' })
})

test('otherwise valid staff with absent grant sees no page, discovery or records', () => {
  const { grant, ...missing } = sample()
  for (const decision of [missing, { ...missing, grant: null }]) {
    assert.equal(screen(decision), undefined)
    assert.deepEqual(tools(decision), [])
    for (const surface of ['UI', 'API', 'CLI', 'MCP'] as const)
      assert.deepEqual(dispatch(decision, surface, operation, 1, query), { error: 'denied' })
    assert.deepEqual(callTool(decision, request), {
      isError: true, content: [{ type: 'text', text: '{"error":"denied"}' }], structuredContent: { error: 'denied' },
    })
  }
})
