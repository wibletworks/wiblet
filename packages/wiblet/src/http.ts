// Small pieces of web server that the admin and the website both need.
import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

const digest = (text: string) => createHash('sha256').update(text).digest()
/** Compares two keys without giving away, by how long it takes, how much of one was right. */
export const sameKey = (given: string | undefined, key: string) => timingSafeEqual(digest(given ?? ''), digest(`Bearer ${key}`))

export class TooLarge extends Error { constructor() { super('That is too much to send at once.') } }
export async function readBody(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new TooLarge()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
export const readJson = async (request: IncomingMessage, limit = 1_000_000): Promise<unknown> => JSON.parse((await readBody(request, limit)).toString('utf8'))

export const send = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
}

export async function listen(server: Server, port: number, host = '127.0.0.1') {
  await new Promise<void>((done, failed) => server.once('error', failed).listen(port, host, done))
  return `http://localhost:${(server.address() as { port: number }).port}`
}

/** The name of a file that shows search engines who may tell them about this website. The admin and the website each work it out from the key they share. */
export const searchKey = (key: string) => createHash('sha256').update(`indexnow ${key}`).digest('hex').slice(0, 32)
