// The pictures in the website's code. They come from its git repository on a server, and from its folder on someone's own computer. Wiblet shows them and never changes them, because they're the code's.
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { extname, join, posix, sep } from 'node:path'
import type { Context } from './operations.ts'

export const CODE_FILES = '/in-code/'
const TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' }
const LARGEST = 20_000_000
const MOST = 500
export interface CodePicture { /** Where it is in the website's code. */ file: string; bytes: number; /** Where the admin shows it. */ address: string }
type Found = Omit<CodePicture, 'address'>

/** Where a website keeps what its pages show. A picture anywhere else is for whoever works on the code. */
export const isPicture = (path: string) => /^(src|public)\//.test(path) && Object.hasOwn(TYPES, extname(path).toLowerCase())

/** From the folder of a website on the same computer. Links aren't followed, because they may lead out of it. */
function inFolder(folder: string): Found[] {
  return ['src', 'public'].flatMap((part) => {
    try {
      return readdirSync(join(folder, part), { recursive: true, withFileTypes: true }).flatMap((one) => {
        const whole = join(one.parentPath, one.name)
        const file = whole.slice(folder.length + 1).split(sep).join(posix.sep)
        return one.isFile() && isPicture(file) && !file.split('/').some((name) => name.startsWith('.')) ? [{ file, bytes: statSync(whole).size }] : []
      })
    } catch { return [] }
  })
}

type Where = Pick<Context, 'deploys' | 'website' | 'onServer'>
const folderOf = async ({ website, onServer }: Where) => (onServer ? undefined : (await website.describe().catch(() => undefined))?.local?.folder)

/** Nothing if the code can't be read now. The rest of the library doesn't wait for it. */
export async function codePictures(context: Where, folder?: string): Promise<{ inCode: CodePicture[]; /** There are more than these. */ moreInCode?: number }> {
  const all = context.deploys ? await context.deploys.pictures().catch(() => []) : folder ? inFolder(folder) : []
  const found = all.sort((a, b) => a.file.localeCompare(b.file))
  return { inCode: found.slice(0, MOST).map((one) => ({ ...one, address: CODE_FILES + one.file.split('/').map(encodeURIComponent).join('/') })), ...(found.length > MOST && { moreInCode: found.length - MOST }) }
}
export async function codePicture(context: Where, file: string): Promise<{ type: string; body: Buffer } | undefined> {
  if (!isPicture(file)) return
  const type = TYPES[extname(file).toLowerCase()]!
  if (context.deploys) { const body = await context.deploys.picture(file).catch(() => undefined); return body && { type, body } }
  const folder = await folderOf(context)
  const one = folder ? inFolder(folder).find((each) => each.file === file) : undefined
  if (!one || one.bytes > LARGEST) return
  const whole = realpathSync(join(folder!, file))
  return whole.startsWith(realpathSync(folder!) + sep) ? { type, body: readFileSync(whole) } : undefined
}
