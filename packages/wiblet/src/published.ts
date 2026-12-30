// The file that a website keeps what's published in.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Published } from './render.ts'

/** The version of published.json. */
const FILE_FORMAT = 1
const fileIn = (data: string) => join(data, 'published.json')

export function readPublished(data: string): Published {
  const file = fileIn(data)
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { format: number; published: Published } | Published
    // The first version of this file was only the published pages, with no format.
    if (typeof saved.format !== 'number') return saved as Published
    if (saved.format === FILE_FORMAT) return saved.published as Published
    throw new Error(`It was written by a newer Wiblet (format ${saved.format}).`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw new Error(`The published content in ${file} can’t be read. Nothing in it was changed. ${(error as Error).message}`)
  }
}

/** Swaps the whole file at once, so a crash leaves the old one or the new one and never half of each. */
export function writePublished(data: string, published: Published) {
  const file = fileIn(data)
  mkdirSync(data, { recursive: true })
  writeFileSync(`${file}.next`, JSON.stringify({ format: FILE_FORMAT, published }, null, 2))
  renameSync(`${file}.next`, file)
}

/** What a draft website shows over what's published. It's only a copy of what the admin has, so one that can't be read is left out until it comes again. */
export function readDrafts(data: string): Published { try { return JSON.parse(readFileSync(join(data, 'drafts.json'), 'utf8')) as Published } catch { return {} } }
export function writeDrafts(data: string, drafts: Published) {
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'drafts.json.next'), JSON.stringify(drafts))
  renameSync(join(data, 'drafts.json.next'), join(data, 'drafts.json'))
}

/** Changes whenever the file does. */
export function publishedMark(data: string) { const about = statSync(fileIn(data), { throwIfNoEntry: false }); return about && `${about.ino} ${about.mtimeMs} ${about.size}` }
