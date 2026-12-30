// The socket between the server and every open screen. It carries what people type, where they are, and word that something changed.
import type { IncomingMessage, Server } from 'node:http'
import { WebSocketServer } from 'ws'
import type { Me } from './people.ts'
import type { Together } from './together.ts'

const CHANGED = '{"type":"changed"}'
/** Someone typing changes a draft many times a second, and nobody needs to look again that often. */
const PAUSE = 300
/** How often each screen is asked whether it's still there. A browser answers by itself, even for a tab that nobody has looked at for hours. */
const BEAT = 15_000

export function openLive(server: Server, allowed: (request: IncomingMessage) => Promise<Me | undefined>, together: () => Together, openPage: (page: string) => Promise<unknown>) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 5_000_000 })
  const asked = new WeakSet<object>()
  const whose = new WeakMap<object, string>()
  let stopped = false
  const beat = setInterval(() => { for (const one of sockets.clients) if (asked.has(one)) one.terminate(); else { asked.add(one); one.ping() } }, BEAT)
  beat.unref()
  server.on('upgrade', async (request, socket, head) => {
    socket.on('error', () => socket.destroy())
    const me = request.url === '/live' ? await allowed(request).catch(() => undefined) : undefined
    if (socket.destroyed) return
    // One that was still coming in when everyone else's was closed would keep the admin from stopping.
    if (stopped) return void socket.destroy()
    if (!me) return void socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n')
    sockets.handleUpgrade(request, socket, head, (open) => {
      open.binaryType = 'nodebuffer'
      whose.set(open, me.id)
      const screen = together().join((message) => open.send(message), openPage, me)
      // One at a time and in order, because opening a page has to wait for the website.
      // They may have been removed while they were coming in, and then nobody closed this one.
      let isIn = false
      let last: Promise<unknown> = allowed(request).catch(() => undefined).then((still) => { isIn = still?.id === me.id; if (!isIn) open.terminate() })
      open.on('message', (given: Buffer, binary) => { if (binary) last = last.then(() => (isIn ? screen.hear(new Uint8Array(given)) : undefined)).catch(() => undefined) })
      open.on('close', () => { void last.then(() => screen.leave()) })
      open.on('pong', () => { asked.delete(open) })
      open.on('error', () => open.terminate())
    })
  })
  let waiting: ReturnType<typeof setTimeout> | undefined
  let more = false
  const tell = () => { for (const one of sockets.clients) one.send(CHANGED) }
  return {
    changed: () => {
      if (waiting) { more = true; return }
      tell()
      waiting = setTimeout(() => { waiting = undefined; if (more) tell(); more = false }, PAUSE)
    },
    /** Closes every screen of someone who's been removed or has a new password. */
    left: (id: string) => { for (const one of sockets.clients) if (whose.get(one) === id) one.terminate() },
    stop: () => { stopped = true; clearInterval(beat); clearTimeout(waiting); for (const one of sockets.clients) one.terminate() },
  }
}
