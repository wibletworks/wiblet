import { PluginScreen } from '../../apps/admin/src/ui/PluginPage.tsx'
import type { screen } from './calendar.mts'

export function Calendar({ view }: { view: ReturnType<typeof screen> }) {
  if (!view) return <p role="status">Calendar unavailable</p>
  return <>
    <p>Stage {view.result.stage} · As of {view.result.asOf}</p>
    <ul aria-label="Schedule">{view.result.slots.map(slot =>
      <li key={slot.ref}>{slot.ref} · {slot.start} – {slot.end} · {slot.zone}
        {slot.capacity !== undefined && <> · Capacity {slot.capacity}</>}</li>)}</ul>
    <PluginScreen {...view.props} />
  </>
}
