// Picture files, as the admin and the website both keep them: a folder of files named by id.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { isMediaId } from './content.ts'

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' }
/** The part of a picture's id that has to match what's in its file. */
export const mediaCheck = (file: Buffer) => createHash('sha256').update(file).digest('hex').slice(0, 12)

export function openMedia(folder: string) {
  // Every id is checked before it's used as a file name.
  const place = (id: string) => { if (!isMediaId(id)) throw new Error(`"${id}" isn't a picture's id`); return join(folder, id) }
  return {
    has: (id: string) => isMediaId(id) && existsSync(place(id)),
    read: (id: string) => readFileSync(place(id)),
    write: (id: string, file: Buffer) => {
      mkdirSync(folder, { recursive: true })
      writeFileSync(`${place(id)}.next`, file)
      renameSync(`${place(id)}.next`, place(id))
    },
    send: (request: IncomingMessage, response: ServerResponse, id: string) => {
      const file = readFileSync(place(id))
      // Its name changes if its content does, so a browser can keep it for good.
      response.writeHead(200, { 'content-type': TYPES[id.split('.')[1]!]!, 'content-length': file.length, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' })
      response.end(request.method === 'HEAD' ? undefined : file)
    },
  }
}
