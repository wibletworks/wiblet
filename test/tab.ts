// Another tab with a page open: the real socket and server, with the part of the screens that holds a shared draft.
import type { TestContext } from 'node:test'
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding'
import { createEncoder, toUint8Array, writeVarString, writeVarUint, writeVarUint8Array } from 'lib0/encoding'
import { WebSocket } from 'ws'
import type { Me } from '../apps/admin/src/people.ts'
import type { Joined } from '../apps/admin/ui/live.ts'
import { SharedDraft } from '../apps/admin/ui/shared-draft.ts'
import type { install } from './install.ts'

export type Install = Awaited<ReturnType<typeof install>>
export const until = async (what: string, look: () => unknown) => {
  for (let tries = 0; tries < 300; tries++) { if (await look()) return; await new Promise((done) => setTimeout(done, 10)) }
  throw new Error(`Never saw: ${what}`)
}

/** A tab with a page open. Its connection can be cut and put back. */
export async function openTab(t: TestContext, it: Pick<Install, 'admin' | 'call'>, page = 'home', { me, cookie = '' }: { me?: Me; cookie?: string } = {}) {
  let socket: WebSocket | undefined
  let joined: Joined | undefined
  const connect = async () => {
    const mine = socket = new WebSocket(`${it.admin.url.replace('http', 'ws')}/live`, { headers: { cookie } })
    mine.binaryType = 'nodebuffer'
    mine.on('message', (data: Buffer, binary) => { if (binary) { const from = createDecoder(new Uint8Array(data)); if (readVarString(from) === page) joined!.heard(readVarUint(from), from) } })
    mine.on('close', () => joined!.lost())
    mine.on('error', () => {})
    await new Promise((done) => mine.once('open', done))
    joined!.opened()
  }
  const say = (id: string, kind: number, ...parts: (number | Uint8Array)[]) => {
    if (socket?.readyState !== 1) return false
    const out = createEncoder()
    writeVarString(out, id)
    writeVarUint(out, kind)
    for (const one of parts) if (typeof one === 'number') writeVarUint(out, one); else writeVarUint8Array(out, one)
    socket.send(toUint8Array(out))
    return true
  }
  const call = async (name: string, input: unknown) => {
    const { status, body } = await it.call(name, input)
    if (status !== 200) throw Object.assign(new Error(body.message), body)
    return body
  }
  const draft = new SharedDraft(page, { call: call as never, say }, () => {}, me)
  const stop = draft.start((_, one) => { joined = one; return () => {} })
  await connect()
  await draft.refresh()
  await until('the draft', () => draft.ready)
  const cut = async () => { const old = socket!; const gone = new Promise((done) => old.once('close', done)); old.terminate(); await gone }
  t.after(async () => { stop(); draft.end(); socket?.terminate() })
  return {
    draft, cut, connect,
    says: () => draft.view.content as Record<string, any>,
    text: (path: string) => draft.view.texts.get(path)!,
    /** Types at a place in a field, such as after some words. */
    type: (path: string, words: string, after = '') => { const text = draft.view.texts.get(path)!; const at = after ? text.toString().indexOf(after) + after.length : 0; draft.replace(text, at, at, words) },
  }
}
