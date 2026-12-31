// What the docs do beyond being read: copy code, change the look, mark where someone is on the page, and / for search. Without this, everything can still be read.
for (const button of document.querySelectorAll('[data-copy]')) {
  button.hidden = false
  button.onclick = async () => {
    try { await navigator.clipboard.writeText(button.closest('.code').querySelector('code').textContent.replace(/\n$/, '')); button.textContent = 'Copied' } catch { button.textContent = 'Select it, and copy it by hand' }
    setTimeout(() => { button.textContent = 'Copy' }, 2000)
  }
}

const looks = document.querySelector('[data-look-buttons]')
if (looks) {
  const root = document.documentElement
  const show = () => { for (const one of looks.children) one.setAttribute('aria-pressed', String(one.value === (root.dataset.look ?? ''))) }
  looks.hidden = false
  looks.onclick = ({ target }) => {
    if (target.value === undefined) return
    if (target.value) root.dataset.look = target.value; else delete root.dataset.look
    try { localStorage.setItem('look', target.value) } catch { /* It isn't kept. */ }
    show()
  }
  show()
}

addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.('input, textarea, select, [contenteditable]')) return
  const box = document.querySelector('.search input')
  if (box) { event.preventDefault(); box.focus() }
})

const links = new Map([...document.querySelectorAll('.contents a')].map((one) => [one, document.getElementById(decodeURIComponent(one.hash.slice(1)))]))
if (links.size) {
  let waiting = false
  const mark = () => {
    waiting = false
    const passed = [...links].filter(([, part]) => part && part.getBoundingClientRect().top < 140).at(-1)?.[1]
    for (const [link, part] of links) if (part === passed) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current')
  }
  addEventListener('scroll', () => { if (!waiting) { waiting = true; requestAnimationFrame(mark) } }, { passive: true })
  mark()
}

document.querySelector('.guides [aria-current=page]')?.scrollIntoView?.({ block: 'nearest' })
