// Gets a picture ready for a website: the right way up, no bigger than a page needs, and without where it was taken.
import { readFileSync, statSync } from 'node:fs'
import { basename, extname, isAbsolute } from 'node:path'
import sharp from 'sharp'
import { mediaFiles, slugFrom } from 'wiblet/content'
import { mediaCheck, type openMedia } from 'wiblet/media'
import { Problem } from './problem.ts'
import { cleanSvg, isSvg } from './svg.ts'
import type { Website } from './website.ts'

const LARGEST = 20_000_000
const WIDEST = 2400
const ENDINGS: Record<string, string> = { jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', avif: 'avif' }
const TAKES = 'Use a JPEG, PNG, WebP, GIF, AVIF or SVG picture.'

export function readPicture(path: string) {
  if (!isAbsolute(path)) throw new Problem('invalid', 'Give the whole path of the file, starting with /.')
  let size: number
  try {
    const found = statSync(path)
    if (!found.isFile()) throw new Error()
    size = found.size
  } catch {
    throw new Problem('not_found', `There is no file at ${path} on the computer that runs the admin.`)
  }
  tooBig(size)
  return readFileSync(path)
}
function tooBig(size: number) {
  if (size > LARGEST) throw new Problem('invalid', `That file is ${Math.ceil(size / 1_000_000)} MB. The most is ${LARGEST / 1_000_000} MB.`)
}

export async function preparePicture(given: string, file: Buffer) {
  tooBig(file.length)
  const name = basename(given.replaceAll('\\', '/'), extname(given)).trim() || 'Picture'
  const called = (data: Buffer, width: number, height: number, ending: string) => ({ id: `${slugFrom(name).slice(0, 60).replace(/-+$/, '') || 'picture'}-${mediaCheck(data)}-${width}x${height}.${ending}`, name, file: data })
  try {
    if (isSvg(file)) {
      const { file: data, width, height } = cleanSvg(file)
      // It has to read as a drawing still.
      await sharp(data).metadata()
      return called(data, width, height, 'svg')
    }
    const { format, compression, pages = 1 } = await sharp(file).metadata()
    const kind = format === 'heif' && compression === 'av1' ? 'avif' : format
    const ending = ENDINGS[kind ?? '']
    if (!ending) throw new Problem('invalid', `Wiblet can’t use that kind of file. ${TAKES}`)
    // sharp leaves out everything but the picture unless it's asked, and that includes the place a photo was taken.
    const { data, info } = await sharp(file, { animated: pages > 1 }).autoOrient().resize({ width: WIDEST, height: WIDEST, fit: 'inside', withoutEnlargement: true }).toFormat(kind as 'jpeg').toBuffer({ resolveWithObject: true })
    return called(data, info.width, info.pageHeight ?? info.height, ending)
  } catch (error) {
    if (error instanceof Problem) throw error
    throw new Problem('invalid', `Wiblet can’t read that picture. ${TAKES}`)
  }
}

/** Has a website keep a picture and its copies. The picture itself goes last, so one that broke off halfway is still missing. */
export async function sendMedia(website: Website, media: ReturnType<typeof openMedia>, id: string) {
  if (!media.has(id)) return
  await makeCopies(media, id)
  for (const file of mediaFiles(id).reverse()) await website.sendMedia(file, () => media.read(file))
}
/** Sends the pictures that a website's code uses, and that it says it doesn't have. */
export async function sendNeeded(website: Website, media: ReturnType<typeof openMedia>, needs: string[] = []) { for (const id of needs) await sendMedia(website, media, id) }

/** Makes the narrower copies of a picture that aren't there yet. */
export async function makeCopies(media: ReturnType<typeof openMedia>, id: string) {
  for (const name of mediaFiles(id).slice(1)) {
    if (media.has(name)) continue
    const [, width, ending] = name.split('.')
    media.write(name, await sharp(media.read(id)).resize({ width: Number(width) }).toFormat((ending === 'jpg' ? 'jpeg' : ending) as 'jpeg').toBuffer())
  }
}
