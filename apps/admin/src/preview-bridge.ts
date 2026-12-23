/** Messages between the admin and the page it previews. The frame reports what was chosen; it never authorises a write. */
export type ToFrame =
  | { type: 'render'; generation: number; /** Same page: keep the scroll position. */ page: string; html: string; /** The fields each occurrence may lead to, by field ID, with their labels. */ names: { [occurrence: string]: { [fieldId: string]: string } } }
  | { type: 'mode'; mode: 'edit' | 'browse' }
  | { type: 'select'; occurrences: string[]; part: string | null; label: string; reveal: boolean; focus: boolean };
export type FromFrame = { session: string; generation: number } & (
  | { type: 'ready' }
  /** The listed occurrences this page really marks, which are the only ones that can be chosen. */
  | { type: 'drawn'; occurrences: string[] }
  | { type: 'select'; occurrence: string; part: string | null }
  | { type: 'navigate'; href: string }
  | { type: 'key'; key: 'Escape' | 'p' }
);

/** Checks the shape only. The caller also checks the sending window, session and render generation. */
export function readFrameMessage(data: unknown, session: string): FromFrame | null {
  if (typeof data !== 'object' || data === null) return null;
  const m = data as { [k: string]: unknown };
  if (m.session !== session || typeof m.generation !== 'number') return null;
  switch (m.type) {
    case 'ready': return m as FromFrame;
    case 'drawn': return Array.isArray(m.occurrences) && m.occurrences.every(o => typeof o === 'string') ? m as FromFrame : null;
    case 'select': return typeof m.occurrence === 'string' && (m.part === null || typeof m.part === 'string') ? m as FromFrame : null;
    case 'navigate': return typeof m.href === 'string' ? m as FromFrame : null;
    case 'key': return m.key === 'Escape' || m.key === 'p' ? m as FromFrame : null;
    default: return null;
  }
}

/** Runs inside the sandboxed frame, which has an opaque origin and no access to the admin. */
function bridge(session: string) {
  let generation = 0, mode = 'edit', page = '', names: Extract<ToFrame, { type: 'render' }>['names'] = {};
  // Content only ever comes over this channel. If the frame is taken elsewhere, the channel dies with this document.
  const { port1: port, port2: theirs } = new MessageChannel();
  let selection: { occurrences: string[]; part: string | null; label: string } = { occurrences: [], part: null, label: '' };
  const send = (m: object) => parent.postMessage({ session, generation, ...m }, '*');
  const all = () => [...document.querySelectorAll<HTMLElement>('[data-wb-occurrence]')];
  const tag = document.createElement('div');
  tag.id = 'wb-tag'; tag.setAttribute('aria-hidden', 'true');

  const area = (e: Element) => names[(e as HTMLElement).dataset.wbOccurrence ?? ''] ?? {};
  /** The parts that lead to a field of their own. With two or more, each is a keyboard stop in place of the whole area. */
  const ends = (e: HTMLElement) => {
    const parts = [...e.querySelectorAll<HTMLElement>('[data-wb-part]')].filter(p => p.closest('[data-wb-occurrence]') === e);
    return parts.length > 1 ? parts : [];
  };
  const place = (e: HTMLElement | undefined, part: string | null | undefined) => e && (ends(e).find(p => p.dataset.wbPart === part) ?? e);
  const offer = (e: HTMLElement, label: string, stop: number) => {
    if (mode === 'edit') { e.tabIndex = stop; e.setAttribute('aria-description', `Press Enter to edit ${label}`); }
    else { e.removeAttribute('tabindex'); e.removeAttribute('aria-description'); }
  };
  const chosen = () => all().filter(e => selection.occurrences.includes(e.dataset.wbOccurrence!));
  function paint() {
    document.documentElement.dataset.wbMode = mode;
    for (const e of all()) {
      e.toggleAttribute('data-wb-on', selection.occurrences.includes(e.dataset.wbOccurrence!));
      const parts = ends(e);
      offer(e, Object.values(area(e)).join(', '), parts.length ? -1 : 0);
      for (const p of parts) offer(p, area(e)[p.dataset.wbPart!]!, 0);
      for (const p of e.querySelectorAll<HTMLElement>('[data-wb-part]')) {
        p.toggleAttribute('data-wb-on', e.hasAttribute('data-wb-on') && p.dataset.wbPart === selection.part);
      }
    }
    const first = chosen()[0];
    if (!first || !selection.label || mode !== 'edit') return tag.remove();
    document.body.append(tag);
    tag.textContent = selection.label;
    const r = first.getBoundingClientRect();
    const beside = r.right + 6 + tag.offsetWidth <= innerWidth;
    tag.style.left = `${scrollX + (beside ? r.right + 6 : Math.max(0, r.left))}px`;
    tag.style.top = `${scrollY + (beside ? r.top : Math.max(0, r.top - tag.offsetHeight - 4))}px`;
  }

  port.onmessage = e => {
    const m = e.data as ToFrame;
    if (m.type === 'render') {
      const next = new DOMParser().parseFromString(m.html, 'text/html');
      next.querySelectorAll('script,iframe,object,embed,base,meta[http-equiv]').forEach(n => n.remove());
      // Only what the admin listed can be chosen. Anything else is part of the page: another record, or a mark the template got wrong.
      next.querySelectorAll('[data-wb-occurrence]').forEach(n => { if (!Object.hasOwn(m.names, n.getAttribute('data-wb-occurrence')!)) n.removeAttribute('data-wb-occurrence'); });
      next.querySelectorAll('[data-wb-part]').forEach(n => { if (!Object.hasOwn(m.names[n.closest('[data-wb-occurrence]')?.getAttribute('data-wb-occurrence') ?? ''] ?? {}, n.getAttribute('data-wb-part')!)) n.removeAttribute('data-wb-part'); });
      const held = document.activeElement?.closest<HTMLElement>('[data-wb-occurrence]')?.dataset.wbOccurrence, part = (document.activeElement as HTMLElement | null)?.dataset.wbPart;
      const [x, y] = [scrollX, scrollY], samePage = page === m.page;
      document.querySelectorAll('head [data-wb-site]').forEach(n => n.remove());
      next.querySelectorAll('head style').forEach(n => { n.setAttribute('data-wb-site', ''); document.head.append(n); });
      document.title = next.title; document.documentElement.lang = next.documentElement.lang;
      document.body.replaceChildren(...next.body.childNodes);
      generation = m.generation; page = m.page; names = m.names;
      paint(); scrollTo(samePage ? x : 0, samePage ? y : 0);
      if (held) place(all().find(n => n.dataset.wbOccurrence === held), part)?.focus({ preventScroll: true });
      send({ type: 'drawn', occurrences: all().map(n => n.dataset.wbOccurrence) });
    } else if (m.type === 'mode') { mode = m.mode; paint(); }
    else if (m.type === 'select') {
      selection = m; paint();
      const first = chosen()[0];
      if (m.reveal) first?.scrollIntoView({ block: 'center' });
      if (m.focus) { place(first, m.part)?.focus({ preventScroll: true }); if (!first) document.body.focus(); }
    }
  };
  const pick = (target: EventTarget | null) => {
    const el = target instanceof Element ? target : null;
    const occurrence = el?.closest<HTMLElement>('[data-wb-occurrence]');
    if (!occurrence) return false;
    const part = el!.closest<HTMLElement>('[data-wb-part]');
    send({ type: 'select', occurrence: occurrence.dataset.wbOccurrence, part: part && occurrence.contains(part) ? part.dataset.wbPart : null });
    return true;
  };
  addEventListener('click', e => {
    const link = e.target instanceof Element ? e.target.closest('a,area') : null;
    if (link || mode === 'edit') e.preventDefault();
    if (mode === 'edit') pick(e.target);
    else if (link) send({ type: 'navigate', href: link.getAttribute('href') ?? '' });
  }, true);
  addEventListener('auxclick', e => e.preventDefault(), true);
  addEventListener('submit', e => e.preventDefault(), true);
  addEventListener('keydown', e => {
    const typing = e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]');
    if (e.key === 'Enter' && mode === 'edit' && pick(e.target)) e.preventDefault();
    else if (e.key === 'Escape') send({ type: 'key', key: 'Escape' });
    else if (e.key.toLowerCase() === 'p' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) send({ type: 'key', key: 'p' });
  }, true);
  addEventListener('resize', () => {
    const first = chosen()[0], r = first?.getBoundingClientRect();
    if (r && (r.top < 0 || r.bottom > innerHeight)) first!.scrollIntoView({ block: 'center' });
    paint();
  });
  addEventListener('load', paint, true);
  parent.postMessage({ session, generation, type: 'ready' }, '*', [theirs]);
}

const marks = `#wb-tag{position:absolute;z-index:2147483647;padding:2px 7px;background:#214c91;color:#fff;font:13px/18px system-ui,sans-serif;pointer-events:none;white-space:nowrap}
[data-wb-mode=edit] [data-wb-occurrence]{cursor:pointer}[data-wb-mode=edit] [data-wb-occurrence]:hover{outline:1px solid #214c91;outline-offset:3px}
[data-wb-mode=edit] [data-wb-occurrence]:focus-visible,[data-wb-mode=edit] [data-wb-part]:focus-visible{outline:3px solid #214c91;outline-offset:3px;box-shadow:0 0 0 3px #fff}
[data-wb-mode=edit] [data-wb-on]{outline:2px solid #214c91;outline-offset:3px;box-shadow:0 0 0 3px #fff,0 0 0 6px #fff}[data-wb-mode=edit] [data-wb-part][data-wb-on]:not(:focus-visible){outline:0;box-shadow:0 3px 0 #214c91}`;

// Some bundlers wrap named functions in a `__name` helper, which would not exist inside the frame.
/** An empty page that waits for renders. The site’s own scripts never run in it and it can’t load anything remote. Its document never listens for window messages. */
export function frameDocument(session: string): string {
  if (!/^[\w-]+$/.test(session)) throw new TypeError('Unexpected session format');
  const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; script-src 'nonce-${session}'; form-action 'none'; base-uri 'none'`;
  return `<!doctype html><html lang="en" data-wb-mode="edit"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`
    + `<style>${marks}</style></head><body><script nonce="${session}">var __name=f=>f;(${bridge.toString()})(${JSON.stringify(session)})</script></body></html>`;
}
