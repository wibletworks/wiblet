// Tells every open screen at once when something has been changed, by whoever changed it. The screens then read it as they always do.
// It's a socket, not a stream, so that who is on a page and what they're typing can go over it later.
import type { IncomingMessage, Server } from 'node:http'
import { WebSocketServer } from 'ws'

export function openLive(server: Server, allowed: (request: IncomingMessage) => boolean) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 100_000 })
  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/live' || !allowed(request)) return void socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n')
    sockets.handleUpgrade(request, socket, head, (open) => open.on('error', () => open.terminate()))
  })
  return {
    changed: () => { for (const one of sockets.clients) one.send('{"type":"changed"}') },
    stop: () => { for (const one of sockets.clients) one.terminate() },
  }
}
