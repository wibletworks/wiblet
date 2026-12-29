// The socket to the admin. It brings word of every change the moment it's made, and carries what people type on the pages they share.
import { createDecoder, readVarString, readVarUint, type Decoder } from 'lib0/decoding'
import { createEncoder, toUint8Array, writeVarString, writeVarUint, writeVarUint8Array } from 'lib0/encoding'

/** One shared page, as this screen has it. */
export interface Joined {
  /** The socket is open, so the page can be asked for. */
  opened: () => void
  heard: (kind: number, rest: Decoder) => void
  /** The socket is gone. What's typed meanwhile has to wait. */
  lost: () => void
}

const listeners = new Set<() => void>()
const pages = new Map<string, Joined>()
let socket: WebSocket | undefined
let again: ReturnType<typeof setTimeout> | undefined
let tries = 0

const tell = () => { for (const one of listeners) one() }
const isOpen = () => socket?.readyState === 1

function connect() {
  clearTimeout(again)
  again = undefined
  const mine = socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/live`)
  mine.binaryType = 'arraybuffer'
  let opened = false
  mine.onopen = () => { opened = true; if (tries) tell(); tries = 0; for (const one of pages.values()) one.opened() }
  mine.onmessage = ({ data }) => {
    if (typeof data === 'string') { if (JSON.parse(data).type === 'changed') tell(); return }
    const from = createDecoder(new Uint8Array(data as ArrayBuffer))
    pages.get(readVarString(from))?.heard(readVarUint(from), from)
  }
  // The screens also look for themselves every few seconds, so nothing is missed meanwhile.
  mine.onclose = () => {
    if (socket !== mine) return
    socket = undefined
    if (opened) for (const one of pages.values()) one.lost()
    if (wanted()) again = setTimeout(connect, Math.min(5000, 250 * 2 ** tries++))
  }
}
const wanted = () => listeners.size + pages.size > 0
const need = () => { if (!socket && !again) connect() }
/** Screens come and go together, so this waits to see if another one needs it. */
const done = () => setTimeout(() => { if (wanted()) return; clearTimeout(again); again = undefined; const old = socket; socket = undefined; old?.close() })

/** Runs something each time anything changes, until the function it gives back is called. */
export function whenChanged(run: () => void) {
  listeners.add(run)
  need()
  return () => { listeners.delete(run); done() }
}

/** Shares a page, until the function it gives back is called. */
export function join(page: string, joined: Joined) {
  pages.set(page, joined)
  need()
  if (isOpen()) joined.opened()
  return () => { if (pages.get(page) === joined) pages.delete(page); done() }
}

/** Sends something about a page. Gives false if it can't go now. */
export function say(page: string, kind: number, ...parts: (number | Uint8Array)[]) {
  if (!isOpen()) return false
  const out = createEncoder()
  writeVarString(out, page)
  writeVarUint(out, kind)
  for (const one of parts) if (typeof one === 'number') writeVarUint(out, one); else writeVarUint8Array(out, one)
  socket!.send(toUint8Array(out) as Uint8Array<ArrayBuffer>)
  return true
}
