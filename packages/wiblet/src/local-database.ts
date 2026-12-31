// A Postgres database that comes with Wiblet, for a website on your own computer and for the draft website. There's nothing to install. It's PGlite, which is Postgres itself in one process, so only one thing happens in it at a time. A live website needs a real server.
import { createHash } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { connect, createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

/** Postgres looks for this name in the folder that its address gives. */
const SOCKET = '.s.PGSQL.5432'
/** What the folder for it is called. Only one with this name is ever cleared away. */
const PLACE = 'wiblet-db-'

/** Gives its address at once, and only starts when something first uses it, because it takes a few hundred MB. */
export async function startLocalDatabase(folder: string) {
  // Only this computer's user can open what's in here, and a path to a socket has to be short.
  const place = mkdtempSync(join(tmpdir(), PLACE))
  const inside = join(place, 'in')
  let child: ChildProcess | undefined
  let started: Promise<void> | undefined
  let stopped = false
  let up = false
  const start = () => started ??= new Promise<void>((done, failed) => {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    mkdirSync(inside, { recursive: true })
    rmSync(join(inside, SOCKET), { force: true })
    const mine = child = spawn(process.execPath, [import.meta.filename, folder, join(inside, SOCKET)], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { PATH: process.env.PATH } })
    mine.once('message', () => { up = true; done() })
    mine.once('error', failed)
    mine.once('exit', () => { if (child === mine) { child = undefined; started = undefined; up = false } failed(new Error('It stopped')) })
  })
  const open = new Set<Socket>()
  const server = createServer((socket) => {
    open.add(socket)
    socket.on('error', () => undefined)
    socket.on('close', () => open.delete(socket))
    void start().then(() => {
      const other = connect(join(inside, SOCKET))
      other.on('error', () => socket.destroy())
      other.on('close', () => socket.destroy())
      socket.on('close', () => other.destroy())
      socket.pipe(other).pipe(socket)
    }, () => socket.destroy())
  })
  await new Promise<void>((done, failed) => { server.once('error', failed); server.listen(join(place, SOCKET), done) })
  const tidy = () => rmSync(place, { recursive: true, force: true })
  process.once('exit', tidy)
  return {
    url: `postgres://postgres@localhost/postgres?sslmode=disable&host=${encodeURIComponent(place)}`,
    isUp: () => up,
    /** When it's up, if something has asked for it. */
    starting: () => started,
    async stop() {
      if (stopped) return
      stopped = true
      for (const socket of open) socket.destroy()
      await new Promise((done) => server.close(done))
      const last = child
      if (last) { const gone = new Promise((done) => last.once('exit', done)); last.disconnect(); setTimeout(() => last.kill('SIGKILL'), 5000).unref(); await gone }
      process.off('exit', tidy)
      tidy()
    },
  }
}

if (import.meta.main) {
  const [folder, path] = process.argv.slice(2) as [string, string]
  // Two at once would ruin it. Whoever has it answers here, for as long as they're running and no longer.
  const mark = join(tmpdir(), `wiblet-${createHash('sha256').update(realpathSync(folder)).digest('hex').slice(0, 16)}.sock`)
  if (await new Promise<boolean>((done) => { const one = connect(mark, () => { one.destroy(); done(true) }).on('error', () => done(false)) })) { console.error(`Another Wiblet is using the database in ${folder}. Stop that one first.`); process.exit(1) }
  rmSync(mark, { force: true })
  const taken = createServer((one) => one.on('error', () => undefined).end(String(process.pid)))
  await new Promise<void>((done, failed) => { taken.once('error', failed); taken.listen(mark, done) })
  const [{ PGlite }, { PGLiteSocketServer }] = await Promise.all([import('@electric-sql/pglite'), import('@electric-sql/pglite-socket'), new Promise((done) => setTimeout(done, 100))])
  // Another one that started in the same moment may have taken the mark over since.
  if (await new Promise<boolean>((done) => { let said = ''; connect(mark).on('data', (words) => { said += words }).on('error', () => done(false)).on('close', () => done(said === String(process.pid))) }) === false) { console.error(`Another Wiblet started with the database in ${folder} at the same moment. Start this one again.`); process.exit(1) }
  // It sets itself up for something larger. This takes about 200 MB less.
  const database = await PGlite.create(folder, { startParams: [...PGlite.defaultStartParams, '-c', 'shared_buffers=8MB', '-c', 'wal_buffers=1MB'] })
  const server = new PGLiteSocketServer({ db: database, path, maxConnections: 50 })
  await server.start()
  process.send?.('ready')
  // Ctrl+C reaches everything in the terminal. Whoever uses this still has things to put away.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => undefined)
  process.once('disconnect', () => {
    // Whoever started this may have been stopped with no time to tidy up.
    const place = dirname(dirname(path))
    if (basename(place).startsWith(PLACE)) process.once('exit', () => rmSync(place, { recursive: true, force: true }))
    setTimeout(() => process.exit(1), 4000).unref()
    void server.stop().then(() => database.close()).finally(() => process.exit(0))
  })
}
