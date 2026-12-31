// The media library from a terminal. Pictures go in Wiblet, and the website's code uses them by name from src/media.ts, which this writes.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, extname, join, relative } from 'node:path'
import { bringPicture, openConnection, operate, type Where } from './connect.ts'
import { ConnectProblem } from './given.ts'
import { isMediaId, slugFrom, type MediaChoice } from './content.ts'

export interface LibraryPicture { id: string; name: string; width: number; height: number; usedOn: { title: string }[] }

const START = `// The pictures from Wiblet's media library that the code uses. npx wiblet media adds them, and you can change a name or what a picture shows.
import { defineMedia } from 'wiblet'

export const media = defineMedia({
})
`
const fileIn = (root: string) => join(root, 'src/media.ts')
const read = (root: string) => (existsSync(fileIn(root)) ? readFileSync(fileIn(root), 'utf8') : undefined)
const text = (words: string) => `'${JSON.stringify(words).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`

/** The ids of the pictures that src/media.ts has, without running it. */
export const mediaInCode = (root: string) => [...new Set([...(read(root) ?? '').matchAll(/['"]([a-z0-9-]+\.[a-z]+)['"]/g)].map(([, id]) => id!).filter(isMediaId))]

const nameFrom = (given: string) => {
  const name = slugFrom(given).replaceAll(/-(.)/g, (_, letter: string) => letter.toUpperCase()) || 'picture'
  return /^\d/.test(name) ? `picture${name}` : name
}

/** Writes a picture into src/media.ts, and gives the name it goes by there. */
export function nameInCode(root: string, wanted: string, { id, alt }: MediaChoice) {
  const code = read(root) ?? START
  const names = new Map([...code.matchAll(/^\s*(\w+): *\{[^\n]*?\bid: *['"]([^'"]+)['"]/gm)].map(([, name, id]) => [name!, id!]))
  const already = [...names].find(([, one]) => one === id)?.[0]
  if (already) return already
  const first = nameFrom(wanted)
  let name = first
  for (let count = 2; names.has(name); count++) name = `${first}${count}`
  const line = `  ${name}: { id: ${text(id)}, alt: ${text(alt)} },\n`
  const end = code.search(/\}\)\s*$/)
  if (end < 0) throw new ConnectProblem(`The end of src/media.ts isn’t how Wiblet left it, so it wasn’t changed. Put this in it yourself:\n\n${line}`)
  const before = code.slice(0, end)
  writeFileSync(fileIn(root), before.replace(/([^\s,{(])\s*$/, '$1,\n') + line + code.slice(end))
  return name
}

export async function listMedia(where: Where) {
  return (await operate<{ media: LibraryPicture[] }>(await openConnection(where, 'read'), where.address, 'list_media')).media
}

/** Puts files in the library, brings them here as Wiblet made them, and names them in the code. */
export async function addMedia(where: Where, files: string[], alt = '') {
  for (const file of files) if (!existsSync(file)) throw new ConnectProblem(`There’s no file at ${relative(process.cwd(), file) || file}.`)
  const ask = await openConnection(where, 'edit')
  const added = []
  for (const file of files) {
    const { id, name } = await operate<LibraryPicture>(ask, where.address, 'add_media', { name: basename(file), data: readFileSync(file).toString('base64') })
    await bringPicture(ask, where.data, id)
    added.push({ id, file: basename(file), name: nameInCode(where.root, name || basename(file, extname(file)), { id, alt }) })
  }
  return added
}

/** Names one that's in the library already. */
export async function useMedia(where: Where, id: string, alt = '') {
  const ask = await openConnection(where, 'read')
  const found = (await operate<{ media: LibraryPicture[] }>(ask, where.address, 'list_media')).media.find((one) => one.id === id)
  if (!found) throw new ConnectProblem(`There’s no picture with the id “${id}” in the library. npx wiblet media lists them.`)
  await bringPicture(ask, where.data, id)
  return nameInCode(where.root, found.name, { id, alt })
}
