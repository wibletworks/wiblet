// Picture files, as the admin and the website both keep them: a folder of files named by id.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { isDrawing, mediaOf } from './content.ts'

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml' }
/** An SVG is a document too, if someone opens its own address. There it can't run anything or load anything. */
const DRAWING = { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox" }
/** The part of a picture's id that has to match what's in its file. */
export const mediaCheck = (file: Buffer) => createHash('sha256').update(file).digest('hex').slice(0, 12)

export function openMedia(folder: string) {
  // Every name is checked before it's used.
  const place = (id: string) => { if (!mediaOf(id)) throw new Error(`"${id}" isn't a picture's file`); return join(folder, id) }
  return {
    has: (id: string) => !!mediaOf(id) && existsSync(place(id)),
    read: (id: string) => readFileSync(place(id)),
    write: (id: string, file: Buffer) => {
      mkdirSync(folder, { recursive: true })
      writeFileSync(`${place(id)}.next`, file)
      renameSync(`${place(id)}.next`, place(id))
    },
    send: (request: IncomingMessage, response: ServerResponse, id: string, whole = existsSync(place(id))) => {
      // A picture from before Wiblet made narrower copies still works, at its full size.
      const file = readFileSync(place(whole ? id : mediaOf(id)!))
      // Its name changes if its content does, so a browser can keep it for good.
      response.writeHead(200, { 'content-type': TYPES[id.split('.').at(-1)!]!, 'content-length': file.length, 'cache-control': whole ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff', ...(isDrawing(id) && DRAWING) })
      response.end(request.method === 'HEAD' ? undefined : file)
    },
  }
}
