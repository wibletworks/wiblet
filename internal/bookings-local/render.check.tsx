import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { Calendar } from './Calendar.tsx'
import { sample, screen, type Decision } from './calendar.mts'

const render = (access: Decision) =>
  renderToStaticMarkup(<Calendar view={screen(access)} />)
const a = sample()
const html = render(a)
for (const label of ['Bookings', 'Stage test', 'As of', 'Confirmed', 's1', 's3']) assert.ok(html.includes(label), label)
assert.match(html, /record\/r1/)
assert.doesNotMatch(html.slice(html.indexOf('<tbody')), /Held/)
assert.doesNotMatch(html, /private|Capacity|>s2 |record\/r[23]|Remaining/)
assert.match(render({ ...a, capacity: true }), /Capacity 4/)
assert.equal(render({ ...a, enabled: false }), '<p role="status">Calendar unavailable</p>')
console.log('Standard PluginScreen rendered with scoped schedule and denied fallback')

const { grant, ...missing } = a
assert.equal(render(missing), '<p role="status">Calendar unavailable</p>')
