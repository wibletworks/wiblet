// A page drawn small, as the website draws it.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { call } from './api.ts'
import { ready } from './Preview.tsx'

const WIDE = 1280
/** A press goes where it says. Nothing shows until the website has drawn it, and nothing if it can't. */
export function Picture({ page, live, stamp, url, to, label, tall = 200, out, at, above }: { page: string; /** What visitors have, and not the draft. */ live?: true; /** It's drawn again when this changes. */ stamp: string; /** The website's address. */ url: string; to: string; label: string; tall?: number; /** It opens in another tab. */ out?: true; /** The id of what to show of it, if it isn't at the top. */ at?: string | undefined; /** Shows with it, and not without it. */ above?: ReactNode }) {
  const [html, setHtml] = useState<string>()
  const box = useRef<HTMLAnchorElement>(null)
  const [scale, setScale] = useState(300 / WIDE)
  useEffect(() => { let here = true; call('preview_page', { page, ...(live && { live }) }).then((answer) => { if (here) setHtml(answer.html) }, () => { if (here) setHtml(undefined) }); return () => { here = false } }, [page, live, stamp])
  useEffect(() => { if (box.current?.clientWidth) setScale(box.current.clientWidth / WIDE) }, [html])
  if (!html) return null
  const show = ({ currentTarget }: { currentTarget: HTMLIFrameElement }) => {
    const page = currentTarget.contentDocument
    const part = at && page?.getElementById(at)
    if (!part) return
    // What's folded shut around it is opened first, or there'd be nothing to see.
    for (let around: Element | null = part; around; around = around.parentElement) if (around.matches('details, dialog')) around.setAttribute('open', '')
    page!.documentElement.scrollTop = part.getBoundingClientRect().top - 60
  }
  return <>{above}<a ref={box} className="picture-of" href={to} aria-label={label} {...(out && { target: '_blank', rel: 'noreferrer' })}><iframe title="" tabIndex={-1} aria-hidden="true" sandbox="allow-same-origin" srcDoc={ready(html, url)} onLoad={show} style={{ width: WIDE, height: tall / scale, transform: `scale(${scale})` }} /></a></>
}
