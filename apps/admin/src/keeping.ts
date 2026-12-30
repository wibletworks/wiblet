// What the running admin knows, it has in memory, and everything that changes is written to the database in order. So a change is one step that nothing can come between, however far away the database is.
// That takes being the only one. The connection that writes holds a lock, so another admin waits until this one has gone, and one that lost it can't write any more.
import { randomUUID } from 'node:crypto'
import type { Socket } from 'node:net'
import pg from 'pg'
import { ask, clean, DatabaseOff, plainly } from 'wiblet/postgres'
import { DatabaseProblem, type AdminDatabase } from './database.ts'

const pause = (time: number) => new Promise<void>((done) => { setTimeout(done, time).unref() })
/** How long someone waits to hear that something is saved, before they're told it isn't yet. */
const PATIENCE = 5000
const AGAIN = 1000

export async function openKeeping({ database, lost }: { database: AdminDatabase; /** Another admin has the database now, so what's in memory here is out of date. */ lost: () => void }) {
  const me = randomUUID()
  let stopped = false
  let line: pg.Client | undefined
  let taking: Promise<pg.Client> | undefined

  /** It may not answer any more, so this doesn't wait for a goodbye. */
  function drop(one: pg.Client | undefined) {
    if (line === one) line = undefined
    one?.end().catch(() => undefined)
    ;(one as unknown as { connection: { stream: Socket } } | undefined)?.connection.stream.destroy()
  }
  const isMine = async (one: pg.Client) => (await database.run((mine) => ask<{ says: string }>(mine, "SELECT says FROM kept WHERE name = 'holder'"), one)).rows[0]?.says === me

  async function take(first: boolean) {
    let said = false
    for (;;) {
      let one: pg.Client | undefined
      try {
        one = await database.line()
        // If this computer goes without a word, Postgres notices within half a minute and lets the next one in.
        await ask(one, 'SET tcp_keepalives_idle = 15; SET tcp_keepalives_interval = 5; SET tcp_keepalives_count = 3')
        while (!(await ask<{ mine: boolean }>(one, 'SELECT pg_try_advisory_lock(728196, $1) AS mine', [database.number])).rows[0]!.mine) {
          if (stopped) throw new Error('Stopped')
          // It may be this one's own from before, which Postgres hasn't noticed has gone. Or somebody else's.
          if (!first && !(await isMine(one))) break
          if (first && !said) { said = true; console.log('Another Wiblet admin is using this database. This one starts once that has stopped.') }
          await pause(AGAIN)
        }
        if (first) {
          await database.prepare()
          await database.run((mine) => ask(mine, "INSERT INTO kept VALUES ('holder', $1) ON CONFLICT (name) DO UPDATE SET says = excluded.says", [JSON.stringify(me)]), one)
        } else if (!(await isMine(one))) { stopped = true; lost(); throw new Error('Another Wiblet admin has the database now') }
        if (stopped) throw new Error('Stopped')
        const taken = one
        taken.once('end', () => { if (line === taken) line = undefined; if (!stopped) void hold().catch(() => undefined) })
        return line = taken
      } catch (error) {
        drop(one)
        const mayPass = !(error instanceof DatabaseProblem) && (!first || (error instanceof DatabaseOff && /^(E|57P|53)/.test(error.code ?? '')))
        if (stopped || !mayPass) throw error
        if (first && !said) { said = true; console.log(`${(error as Error).message} Trying again until it does.`) }
        await pause(AGAIN)
      }
    }
  }
  /** The connection that may write. If it was lost, this keeps trying until it's back. */
  const hold = (first = false) => (stopped ? Promise.reject(new Error('Stopped')) : line ? Promise.resolve(line) : taking ??= take(first).finally(() => { taking = undefined }))
  await hold(true)

  interface Write { words: string; values: unknown[] }
  const waiting = new Map<string, Write>()
  let asked = 0
  let kept = 0
  let listening: { upTo: number; done: () => void }[] = []
  let writing = false
  /** Something that Postgres wouldn't have, until someone has been told. */
  let refused: Error | undefined
  const send = async (writes: Write[]) => { const one = await hold(); await database.run(async (mine) => { for (const { words, values } of writes) await ask(mine, words, values) }, one) }
  /** It says something about what was sent, such as that it's too long. Anything else is about the database, and passes. */
  const isRefusal = (error: unknown) => error instanceof pg.DatabaseError && /^2[23]/.test(error.code ?? '')
  async function write() {
    while (waiting.size) {
      let batch = [...waiting]
      const upTo = asked
      waiting.clear()
      try {
        await send(batch.map(([, one]) => one)).catch(async (error) => {
          if (!isRefusal(error)) throw error
          // The others are nobody's fault, so each goes by itself.
          for (const [key, one] of [...batch]) {
            await send([one]).catch((error) => {
              if (!isRefusal(error)) throw error
              refused = plainly(error)
              console.error(`Wiblet couldn’t save something (${key.split(' ')[0]}).`, refused)
            })
            batch = batch.slice(1)
          }
        })
      } catch {
        // It all goes again, before whatever came since. Each says the whole of what it's about, so twice is fine.
        const newer = [...waiting]
        waiting.clear()
        for (const [key, one] of [...batch, ...newer]) { waiting.delete(key); waiting.set(key, one) }
        if (stopped) break
        // It isn't any use any more, whether or not it has noticed.
        drop(line)
        await pause(AGAIN)
        continue
      }
      kept = upTo
      listening = listening.filter((one) => { if (one.upTo <= kept) one.done(); return one.upTo > kept })
    }
    // In the same moment as the last look, so nothing can come in between.
    writing = false
  }

  return {
    ask: database.ask,
    /** Writes this in its turn. The key says what it's about, so a newer one takes the place of one that's still waiting. */
    save(key: string, words: string, values: unknown[]) {
      asked++
      waiting.delete(key)
      waiting.set(key, { words, values: values.map(clean) })
      // A moment later, so that everything one change saves goes in together, or not at all.
      if (!writing) { writing = true; queueMicrotask(() => void write().catch(console.error)) }
    },
    /** Once everything so far is in the database, however long that takes. */
    settled: () => (kept === asked ? Promise.resolve() : new Promise<void>((done) => { listening.push({ upTo: asked, done }) })),
    /** The same, for someone who's waiting to hear. */
    async saved(otherwise = 'The admin can’t reach its database, so that isn’t saved yet. It’s saved as soon as the database is back, unless Wiblet stops before then.') {
      let late: ReturnType<typeof setTimeout> | undefined
      const tooLong = new Promise<never>((_, failed) => { late = setTimeout(() => failed(new DatabaseOff(otherwise)), PATIENCE) })
      try { await Promise.race([this.settled(), tooLong]) } finally { clearTimeout(late) }
      if (refused) { const error = refused; refused = undefined; throw error }
    },
    /** That this is still the one with the database, before doing something elsewhere that it has to remember. */
    sure() { this.save('sure', 'SELECT 1', []); return this.saved('The admin can’t reach its database, so nothing was done. Try again once it’s back.') },
    async stop() {
      if (!stopped) await this.saved().catch((error: Error) => console.error(error.message))
      stopped = true
      await taking?.catch(() => undefined)
      drop(line)
      await database.stop()
    },
  }
}
export type Keeping = Awaited<ReturnType<typeof openKeeping>>
