// Hears from the admin the moment something changes, whether an agent, another tab or someone else did it.
const listeners = new Set<() => void>()
let socket: WebSocket | undefined
let again: ReturnType<typeof setTimeout> | undefined
let tries = 0
let lost = false

const tell = () => { for (const one of listeners) one() }

function connect() {
  clearTimeout(again)
  again = undefined
  const mine = socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/live`)
  mine.onopen = () => { tries = 0; if (lost) tell(); lost = false }
  mine.onmessage = (event) => { if (JSON.parse(String(event.data)).type === 'changed') tell() }
  // The screens also look for themselves every few seconds, so nothing is missed meanwhile.
  mine.onclose = () => {
    if (socket !== mine) return
    socket = undefined
    lost = true
    if (listeners.size) again = setTimeout(connect, Math.min(10_000, 500 * 2 ** tries++))
  }
}

/** Runs something each time anything changes, until the function it gives back is called. */
export function whenChanged(run: () => void) {
  listeners.add(run)
  if (!socket && !again) connect()
  return () => {
    listeners.delete(run)
    // Screens come and go together, so this waits to see if another one is listening.
    setTimeout(() => { if (listeners.size) return; clearTimeout(again); again = undefined; const old = socket; socket = undefined; old?.close() })
  }
}
