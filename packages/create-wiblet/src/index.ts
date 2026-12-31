#!/usr/bin/env node
// npm create wiblet: asks what it needs, then makes the same website as `wiblet init`, with Wiblet from npm.
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { addressFrom } from '../../wiblet/src/given.ts'
import { makeWebsite } from '../../wiblet/src/new.ts'

const HELP = `Usage: npm create wiblet [folder] -- [--name "My website"] [--admin https://admin.example.com]

  folder   Where to put the website. It has to be new, or empty
  --name   What the website is called
  --admin  Where you open its admin, if it’s on a server already

It asks for what you leave out.`

const stop = (message: string): never => { console.error(message); process.exit(1) }
/** Something to try again when a person gave it, and to stop at when a script did. */
class Wrong extends Error {}
const check = <Kind>(what: () => Kind): Kind => { try { return what() } catch (error) { throw new Wrong((error as Error).message) } }

const here = join(import.meta.dirname, '..')
/** In Wiblet's own repository, the files are where they're written. */
const beside = existsSync(join(here, 'template'))
const [template, guides] = beside ? [join(here, 'template'), join(here, 'docs')] : [join(here, '../wiblet/template'), join(here, '../../docs')]

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 24) stop(`Wiblet needs Node 24 or newer. This is ${process.version}.`)
  const { values, positionals } = check(() => parseArgs({ allowPositionals: true, options: { name: { type: 'string' }, admin: { type: 'string' }, help: { type: 'boolean', short: 'h' } } }))
  if (values.help) return console.log(HELP)
  if (positionals.length > 1) throw new Wrong(`Give one folder. With a space in its name, put it in quotes, such as "${positionals.join(' ')}".`)

  const asks = process.stdin.isTTY && process.stdout.isTTY ? createInterface({ input: process.stdin, output: process.stdout }) : undefined
  asks?.on('close', () => { if (!done) { console.log(); process.exit(1) } })
  let done = false
  /** What was given with the command, or what someone answers, or what it is when nobody says. */
  async function ask<Kind>(given: string | undefined, question: string, otherwise: string, read: (answer: string) => Kind): Promise<Kind> {
    if (given !== undefined || !asks) return check(() => read((given ?? otherwise).trim()))
    for (;;) {
      const answer = (await asks.question(`${question}${otherwise ? ` (${otherwise})` : ''} `)).trim() || otherwise
      try { return check(() => read(answer)) } catch (error) { console.log(`${(error as Error).message}\n`) }
    }
  }
  const folder = await ask(positionals[0], 'Which folder should the website go in?', 'my-website', (answer) => resolve(answer))
  const name = await ask(values.name, 'What’s the website called?', 'My website', (answer) => answer || 'My website')
  const address = await ask(values.admin, 'Where do you open its admin, if it’s on a server already? Press Enter if it isn’t.', '', (answer) => (answer ? addressFrom(answer) : ''))
  done = true
  asks?.close()

  const { version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')) as { version: string }
  check(() => makeWebsite({ folder, template, guides, name, address, version }))
  const to = relative(process.cwd(), folder) || '.'
  console.log(`\nYour website is in ${folder}\n\nTo run it:\n\n  cd ${/\s/.test(to) ? JSON.stringify(to) : to}\n  npm install\n  npm run dev\n${address ? `\nThe first time, your browser asks you to let this computer in at ${new URL(address).host}, and what’s live there comes with it.\n` : ''}`)
}

await main().catch((error: Error) => stop(error instanceof Wrong ? error.message : String(error.stack)))
