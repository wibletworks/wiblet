import { createRoot } from 'react-dom/client'
import { Calendar } from './Calendar.tsx'
import type { screen } from './calendar.mts'

// The browser receives only the projected screen, never the authority or private rows.
const root = createRoot(document.getElementById('root')!)
Object.assign(window, { showCalendar(view: ReturnType<typeof screen>) {
  if (view) view.props.retry = () => {}
  root.render(<Calendar view={view} />)
} })
