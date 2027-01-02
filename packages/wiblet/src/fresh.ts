// An open page of the draft website shows what changes there, without anyone loading it again. The host adds this to each page, so the website's own code knows nothing of it.
import { createHash } from 'node:crypto'
import type { ServerResponse } from 'node:http'

/** Where pages hear that something has changed. */
export const FRESH = '/_wiblet/fresh'
/** Proxies hang up on a connection that says nothing for a minute. */
const BEAT = 25_000

/** What's on a page, in a few letters. Long numbers are the time that it was drawn, so they say nothing about it. */
const sum = (html: string) => createHash('sha256').update(html.replace(/\d{10,}/g, '')).digest('base64url').slice(0, 16)

/** Runs in the browser, so it can only use what it's given. */
function keepFresh(address: string, page: string, at: string) {
  let typed = false
  let looking = false
  let source: EventSource | undefined
  let latest = at
  // Loading the page again would lose it.
  document.addEventListener('input', () => { typed = true }, true)
  const offer = () => {
    if (document.querySelector('wiblet-fresh')) return
    const bar = document.createElement('wiblet-fresh')
    bar.setAttribute('role', 'status')
    bar.style.cssText = 'all:initial;position:fixed;z-index:2147483647;left:16px;bottom:56px'
    const button = document.createElement('button')
    button.textContent = 'This page has changed. Load it again'
    button.style.cssText = 'all:initial;cursor:pointer;padding:8px 14px;border-radius:20px;background:#fff;color:#1c1c1f;box-shadow:0 0 0 1px #0003,0 4px 14px #0005;font:600 13px/1.4 system-ui,sans-serif'
    button.onclick = () => location.reload()
    bar.append(button)
    document.body.append(bar)
  }
  const look = async () => {
    if (looking) return
    looking = true
    try {
      // While new code takes over there may be no page for a moment.
      for (let tries = 0; tries < 10; tries++) {
        const [, now, then] = / data-wiblet-fresh="([^ "]+) ([^"]+)"/.exec(await (await fetch(location.href, { headers: { accept: 'text/html' } })).text()) ?? []
        if (now && now !== page) return typed ? offer() : location.reload()
        // More may have changed while it looked.
        if (then && (at = then) === latest) return
        await new Promise((done) => setTimeout(done, 1000))
      }
    } catch { /* It's away, or wants to know who this is. The next change looks again. */ } finally { looking = false }
  }
  // A browser only keeps a few connections open, so a page that nobody sees has none. It looks once it's seen again.
  const listen = () => {
    source?.close()
    source = undefined
    if (document.hidden) return
    source = new EventSource(address)
    source.onmessage = ({ data }) => { latest = data; if (latest !== at) void look() }
  }
  document.addEventListener('visibilitychange', listen)
  listen()
}

export function openFresh() {
  const open = new Set<ServerResponse>()
  const started = Date.now().toString(36)
  let count = 0
  /** Another one each time that something changes. */
  const now = () => `${started}-${count}`
  const say = (words: string) => { for (const one of open) one.write(words) }
  const beat = setInterval(() => say(':\n\n'), BEAT).unref()
  return {
    now,
    /** Adds what keeps it fresh to a page. at is from before it was drawn. */
    page: (html: string, at: string) => `${html}<script data-wiblet-fresh="${sum(html)} ${at}">(${keepFresh})(${JSON.stringify(FRESH)}, ...document.currentScript.dataset.wibletFresh.split(' '))</script>`,
    /** A page that's open in a browser. It hears at once where things are, because they may have changed since it was drawn. */
    hear(response: ServerResponse) {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }).write(`retry: 2000\ndata: ${now()}\n\n`)
      open.add(response)
      response.on('close', () => open.delete(response))
    },
    /** Something may be different now. Each page finds out whether it is. */
    changed: () => { count++; say(`data: ${now()}\n\n`) },
    stop: () => { clearInterval(beat); for (const one of open) one.end() },
  }
}
