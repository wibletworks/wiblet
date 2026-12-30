// Starting and stopping Wiblet from a terminal, on your own computer. Nothing here is in a live website.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:net'

const ask = (command: string, ...args: string[]) => { try { return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }) } catch { return '' } }

/** Says what has a port, and how to stop it. */
async function whoHas(name: string, setting: string, port: number) {
  // Both parts of Wiblet turn away someone with no key in words of their own.
  const [path, method] = name === 'Admin' ? ['/mcp', 'POST'] : ['/_wiblet/site', 'GET']
  const answer = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { host: `localhost:${port}` }, signal: AbortSignal.timeout(1500) }).then((response) => (response.status === 401 ? response.text() : ''), () => '')
  const id = ask('lsof', '-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t').split('\n')[0]
  const [state = '', parent = '', ...command] = id ? ask('ps', '-o', 'stat=,ppid=,args=', '-p', id).trim().split(/\s+/) : []
  // One that was paused with Ctrl+Z keeps its port, answers nobody and can't stop by itself.
  const paused = state.startsWith('T')
  const wiblet = /agent key|Agents screen|website’s key/.test(answer) || (name === 'Admin' ? /admin\/src\/main\.[tj]s/ : /dist\/server\.js|src\/host\.ts|wiblet(\/src\/cli\.[tj]s)? dev/).test(command.join(' '))
  // The website and its admin may have been started by one command. Stopping that stops both, and only one of them would leave the other.
  const both = /wiblet(\/src\/cli\.[tj]s)? (dev|start)|\bdev\.ts\b/.test(parent && ask('ps', '-o', 'args=', '-p', parent)) ? parent : ''
  const ids = !both ? id : paused ? [...ask('pgrep', '-P', both).split('\n').filter(Boolean), both].join(' ') : both
  const folder = id && ask('lsof', '-a', '-p', id, '-d', 'cwd', '-Fn').split('\n').find((line) => line.startsWith('n/'))?.slice(1)
  const what = wiblet ? `another Wiblet ${name.toLowerCase()} ${paused ? 'is paused and still has' : 'is already using'} port ${port}${folder ? `, from ${folder}` : ''}.\n  To stop it:  ${id ? `kill ${paused ? '-9 ' : ''}${ids}` : 'press Ctrl+C in the terminal it runs in'}` : `something else is using port ${port}. Close that first.`
  return `The ${name.toLowerCase()} can’t start, because ${what}\n  Or choose another port:  ${setting}=${port + 10}`
}

/** Stops here, and says why, if a port is taken. */
export async function needPort(name: string, setting: string, port: number) {
  const free = await new Promise<boolean>((done) => { const server = createServer().once('error', (error: NodeJS.ErrnoException) => done(error.code !== 'EADDRINUSE')).listen(port, '127.0.0.1', () => server.close(() => done(true))) })
  if (free) return
  console.error(await whoHas(name, setting, port))
  process.exit(1)
}

/** Starts part of Wiblet, and says so plainly when its port is taken. */
export async function startOrExplain(name: string, setting: string, start: () => Promise<{ url: string; unpublished?: string[] }>) {
  stopWithParent()
  try {
    const { url, unpublished } = await start()
    console.log(`${name.padEnd(8)} ${url}`)
    if (unpublished?.length) console.log(`         Not published, so visitors can’t see: ${unpublished.join(', ')}`)
  } catch (error) {
    const { code, port } = error as { code?: string; port?: number }
    if (code !== 'EADDRINUSE') throw error
    console.error(await whoHas(name, setting, port!))
    process.exit(1)
  }
}

/** Stops this when whatever started it is gone, even if that was killed and had no time to say so. Otherwise it would carry on unseen, and keep its port. */
function stopWithParent() {
  if (process.channel) return void process.once('disconnect', () => process.exit())
  // npm doesn't tell what it runs when it's stopped, so this looks for itself.
  if (!process.env.npm_lifecycle_event) return
  const parent = process.ppid
  setInterval(() => { if (process.ppid !== parent) process.kill(process.pid, 'SIGTERM') }, 1000).unref()
}

export interface Part { /** A file for Node to run, and what to tell it. */ args: string[]; cwd?: string; env?: Record<string, string> }
/** Runs some files, each in its own process, until this one is stopped. Either can stop without the other. */
export function runTogether(parts: Part[]): ChildProcess[] {
  const children = parts.map(({ args, cwd = process.cwd(), env }) => spawn(process.execPath, args, { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], cwd, env: { ...process.env, ...env } }))
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      for (const child of children) child.kill(signal === 'SIGHUP' ? 'SIGTERM' : signal)
      // Whatever hasn't stopped by itself by now isn't going to.
      setTimeout(() => { for (const child of children) child.kill('SIGKILL'); process.exit() }, 6000).unref()
    })
  }
  stopWithParent()
  return children
}
