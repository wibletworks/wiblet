// A page drawn small, as the website draws it.
import { useEffect, useRef, useState } from 'react'
import { call } from './api.ts'
import { ready } from './Preview.tsx'

const WIDE = 1280
/** A press goes where it says. Nothing shows until the website has drawn it, and nothing if it can't. */
export function Picture({ page, live, stamp, url, to, label, tall = 200, out }: { page: string; /** What visitors have, and not the draft. */ live?: true; /** It's drawn again when this changes. */ stamp: string; /** The website's address. */ url: string; to: string; label: string; tall?: number; /** It opens in another tab. */ out?: true }) {
  const [html, setHtml] = useState<string>()
  const box = useRef<HTMLAnchorElement>(null)
  const [scale, setScale] = useState(300 / WIDE)
  useEffect(() => { let here = true; call('preview_page', { page, ...(live && { live }) }).then((answer) => { if (here) setHtml(answer.html) }, () => { if (here) setHtml(undefined) }); return () => { here = false } }, [page, live, stamp])
  useEffect(() => { if (box.current?.clientWidth) setScale(box.current.clientWidth / WIDE) }, [html])
  if (!html) return null
  return <a ref={box} className="picture-of" href={to} aria-label={label} {...(out && { target: '_blank', rel: 'noreferrer' })}><iframe title="" tabIndex={-1} aria-hidden="true" sandbox="allow-same-origin" srcDoc={ready(html, url)} style={{ width: WIDE, height: tall / scale, transform: `scale(${scale})` }} /></a>
}
