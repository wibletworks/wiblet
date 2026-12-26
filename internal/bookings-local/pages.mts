import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

export type Projection = { slots: string[], rows: string[] }
type Page = { cursor?: string, limit: number, ref?: string }
type Summary = { ref: string, revision: number, state: 'held' | 'confirmed' | 'cancelled' | 'expired', slot: string }

// Keep record positions private. No cursor table or writes on a read.
export function summaries(db: DatabaseSync, page: Page, context: string, member?: string, visible?: Projection) {
  const key = db.prepare('SELECT secret FROM paging').get()!.secret as Uint8Array
  const aad = Buffer.from(JSON.stringify([context, member, page.ref, page.limit, visible]))
  let after = 0
  let through = Number(db.prepare('SELECT coalesce(max(seq),0) AS n FROM record_order').get()!.n)
  if (page.cursor !== undefined) {
    try {
      const data = Buffer.from(page.cursor, 'base64url')
      if (data.length !== 44 || data.toString('base64url') !== page.cursor) return
      const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0,12))
      cipher.setAAD(aad)
      cipher.setAuthTag(data.subarray(28))
      const payload = Buffer.concat([cipher.update(data.subarray(12,28)), cipher.final()])
      after = Number(payload.readBigUInt64BE(0))
      through = Number(payload.readBigUInt64BE(8))
    } catch { return }
  }
  const matches = db.prepare(`SELECT o.seq,r.ref,r.revision,r.slot,r.state FROM record_order o
    JOIN records r ON r.ref=o.ref JOIN slots s ON s.ref=r.slot
    WHERE o.seq>? AND o.seq<=? AND s.resource='gallery'
    AND (? IS NULL OR r.member=?) AND (? IS NULL OR r.ref=?)
    AND (? IS NULL OR r.ref IN (SELECT value FROM json_each(?)))
    AND (? IS NULL OR r.slot IN (SELECT value FROM json_each(?)))
    ORDER BY o.seq LIMIT ?`).all(after, through, member ?? null, member ?? null, page.ref ?? null, page.ref ?? null,
      visible ? 1 : null, JSON.stringify(visible?.rows ?? []), visible ? 1 : null, JSON.stringify(visible?.slots ?? []),
      page.limit + 1)
  const rows = matches.slice(0, page.limit).map(({ seq, ...row }) => row as Summary)
  if (matches.length <= page.limit) return { rows }
  const payload = Buffer.alloc(16)
  payload.writeBigUInt64BE(BigInt(Number(matches[page.limit - 1].seq)), 0)
  payload.writeBigUInt64BE(BigInt(through), 8)
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(aad)
  const next = Buffer.concat([nonce, cipher.update(payload), cipher.final(), cipher.getAuthTag()]).toString('base64url')
  return { rows, next }
}
