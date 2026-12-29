// Looks after the website while the admin is on. It sends the pictures that the website's code uses. One that runs from its code on this computer also gets every draft as it changes, and who's where. Everything goes from the admin to the website, like the rest of the Bridge.
import type { Content, Person } from 'wiblet'
import { mediaFiles, mediaIn } from 'wiblet/content'
import type { openMedia } from 'wiblet/media'
import { makeCopies } from './media.ts'
import type { Website } from './website.ts'

/** How often the website is asked whether it's still there. It may have been started again, and then it has forgotten everything. */
const LOOK = 3000
/** One that isn't running from its code won't often become one that is, but it may be a new build that needs a picture. */
const LOOK_LESS = 30_000
/** Typing changes a draft faster than a page can be drawn. */
const PAUSE = 60

export function openLocal(website: Website, media: ReturnType<typeof openMedia>, drafts: () => Record<string, Content>, people: () => Person[]) {
  /** When the website started, if it's one that shows the work. */
  let started: number | undefined
  let sent = new Map<string, string>()
  let sentPeople = '[]'
  let stopped = false
  let looking: ReturnType<typeof setTimeout> | undefined
  let waiting: ReturnType<typeof setTimeout> | undefined
  let sending = false
  let more = false
  // A website somewhere else is never running from its code.
  const isHere = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(website.at).hostname)

  async function send(again = false) {
    const now = new Map(Object.entries(drafts()).map(([id, content]) => [id, JSON.stringify(content)]))
    const changed = Object.fromEntries([...new Set([...now.keys(), ...sent.keys()])].filter((id) => now.get(id) !== sent.get(id)).map((id) => [id, now.has(id) ? JSON.parse(now.get(id)!) as Content : null]))
    const here = people()
    const words = JSON.stringify(here)
    if (!Object.keys(changed).length && words === sentPeople && !(again && here.length)) return
    // The website shows a draft's pictures from its own copies.
    for (const id of new Set(mediaIn(Object.values(changed)))) if (media.has(id)) {
      await makeCopies(media, id)
      for (const file of mediaFiles(id)) await website.sendMedia(file, () => media.read(file))
    }
    await website.work({ ...(Object.keys(changed).length && { drafts: changed }), people: here })
    sent = now
    sentPeople = words
  }
  /** One at a time, so the last one to arrive is the newest. */
  async function push(again = false) {
    if (started === undefined || stopped) return
    if (sending) { more = true; return }
    sending = true
    // If it didn't arrive, the next look finds out why and sends it all again.
    await send(again).catch(() => { started = undefined })
    sending = false
    if (more) { more = false; void push() }
  }
  async function look() {
    let wait = LOOK
    try {
      const about = await website.describe()
      const local = isHere ? about.local : undefined
      // The picture itself goes last, so one that broke off halfway is still missing.
      for (const id of about.needs ?? []) if (media.has(id)) {
        await makeCopies(media, id)
        for (const file of mediaFiles(id).reverse()) await website.sendMedia(file, () => media.read(file))
      }
      if (!local) wait = LOOK_LESS
      if (local?.started !== started) { sent = new Map(); sentPeople = '[]' }
      started = local?.started
      await push(true)
    } catch { started = undefined; if (!isHere) wait = LOOK_LESS }
    if (!stopped) looking = setTimeout(look, wait).unref()
  }
  void look()

  return {
    changed() { if (started !== undefined) waiting ??= setTimeout(() => { waiting = undefined; void push() }, PAUSE).unref() },
    stop() { stopped = true; clearTimeout(looking); clearTimeout(waiting) },
  }
}
