// Changes a page that's open to a newer drawing of it, without loading it again. It keeps the scroll, the cursor and whatever else hasn't changed.

/** Makes one part of the page the same as a newer one, and leaves alone whatever already is. The element with the cursor in it is always kept, and so is whatever keep says yes to. */
export function patch(old: Element, next: Element, active?: Element, twin?: Element, keep?: (old: Element, next: Element) => boolean) {
  if (keep?.(old, next)) return
  // Something a person has opened stays open.
  for (const { name } of [...old.attributes]) if (name !== 'open' && !next.hasAttribute(name)) old.removeAttribute(name)
  for (const { name, value } of [...next.attributes]) if (old.getAttribute(name) !== value) old.setAttribute(name, value)
  if (old === active) return
  const olds = [...old.childNodes]
  const nexts = [...next.childNodes]
  const line = (from: ChildNode[], to: ChildNode[], end: ChildNode | null) => {
    to.forEach((two, index) => {
      const one = from[index]
      if (!one) old.insertBefore(old.ownerDocument.importNode(two, true), end)
      else if (one.nodeName !== two.nodeName) one.replaceWith(old.ownerDocument.importNode(two, true))
      else if (one.nodeType === 1) patch(one as Element, two as Element, active, twin, keep)
      else if (one.nodeValue !== two.nodeValue) one.nodeValue = two.nodeValue
    })
    from.slice(to.length).forEach((one) => one.remove())
  }
  const place = active ? olds.findIndex((one) => one.contains(active)) : -1
  const same = place < 0 ? -1 : nexts.findIndex((one) => one.contains(twin!))
  if (same < 0) return line(olds, nexts, null)
  line(olds.slice(0, place), nexts.slice(0, same), olds[place]!)
  patch(olds[place] as Element, nexts[same] as Element, active, twin, keep)
  line(olds.slice(place + 1), nexts.slice(same + 1), null)
}
