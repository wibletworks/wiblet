/** Messages between the admin and the page it previews. The frame reports what was chosen; it never authorises a write. */
export type ToFrame =
  | { type: 'render'; generation: number; /** Same page: keep the scroll position. */ page: string; html: string; /** The fields each occurrence may lead to, by field ID, with their labels. */ names: { [occurrence: string]: { [fieldId: string]: string } };
      /** What each text that may be typed here was when this was drawn. */
      texts: { [fieldId: string]: string };
      /** The same page with a stand-in word in every empty text, to see which areas print it alone. Null when none is empty. Never shown. */
      trial: string | null }
  /** What may be typed changed, and the page didn’t. */
  | { type: 'texts'; texts: { [fieldId: string]: string } }
  /** Someone else changed what is being typed. Only for a frame that still has `was`. */
  | { type: 'text'; n: number; was: string; text: string; from: number; to: number }
  /** Typing is over. With `drop`, what was typed since may not be stored, so the page shows the draft again. */
  | { type: 'stop'; n: number; drop: boolean }
  | { type: 'mode'; mode: 'edit' | 'browse' }
  | { type: 'select'; occurrences: string[]; part: string | null; label: string; reveal: boolean; focus: boolean };
export type FromFrame = { session: string; generation: number } & (
  | { type: 'ready' }
  /** The listed occurrences this page really marks, which are the only ones that can be chosen. */
  | { type: 'drawn'; occurrences: string[] }
  | { type: 'select'; occurrence: string; part: string | null }
  /** What is being typed in one area, in full, each time it or the caret changes. `n` counts how often typing began. `drawn` is what was there then. */
  | { type: 'write'; n: number; occurrence: string; part: string | null; drawn: string; text: string; from: number; to: number; composing: boolean }
  | { type: 'done'; n: number }
  /** It has heard which mode it is in. Nothing begins while browsing. */
  | { type: 'mode'; mode: 'edit' | 'browse' }
  | { type: 'navigate'; href: string }
  | { type: 'key'; key: 'Escape' | 'p' }
);

/** Stands in for an empty text while a page is tried. */
export const STAND_IN = 'wiblet-stand-in';
const count = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;

/** Checks the shape only. The caller also checks the sending window, session and render generation. */
export function readFrameMessage(data: unknown, session: string): FromFrame | null {
  if (typeof data !== 'object' || data === null) return null;
  const m = data as { [k: string]: unknown };
  if (m.session !== session || typeof m.generation !== 'number') return null;
  switch (m.type) {
    case 'ready': return m as FromFrame;
    case 'drawn': return Array.isArray(m.occurrences) && m.occurrences.every(o => typeof o === 'string') ? m as FromFrame : null;
    case 'select': return typeof m.occurrence === 'string' && (m.part === null || typeof m.part === 'string') ? m as FromFrame : null;
    case 'write': return count(m.n) && typeof m.occurrence === 'string' && (m.part === null || typeof m.part === 'string') && typeof m.drawn === 'string' && typeof m.text === 'string'
      && count(m.from) && count(m.to) && m.from <= m.to && m.to <= m.text.length && typeof m.composing === 'boolean' ? m as FromFrame : null;
    case 'done': return count(m.n) ? m as FromFrame : null;
    case 'mode': return m.mode === 'edit' || m.mode === 'browse' ? m as FromFrame : null;
    case 'navigate': return typeof m.href === 'string' ? m as FromFrame : null;
    case 'key': return m.key === 'Escape' || m.key === 'p' ? m as FromFrame : null;
    default: return null;
  }
}

/** Runs inside the sandboxed frame, which has an opaque origin and no access to the admin. */
function bridge(session: string, standIn: string) {
  let generation = 0, mode = 'edit', page = '', names: Extract<ToFrame, { type: 'render' }>['names'] = {};
  // Content only ever comes over this channel. If the frame is taken elsewhere, the channel dies with this document.
  const { port1: port, port2: theirs } = new MessageChannel();
  let selection: { occurrences: string[]; part: string | null; label: string } = { occurrences: [], part: null, label: '' };
  let texts: { [fieldId: string]: string } = {}, blank = new Set<string>();
  type Drawing = Extract<ToFrame, { type: 'render' }>;
  /** The newest page we were sent, which may not be all on screen while someone types or holds a button down. */
  let latest: Drawing | null = null, pressed: EventTarget | null = null, due = false;
  /** The one text being typed. Its element stays put until that is over. */
  let writing: { n: number; e: HTMLElement; occurrence: string; part: string | null; field: string; drawn: string; text: string; composing: boolean; ghost: string; before: Map<string, string | null> } | null = null;
  let begins = 0;
  /** Where the keyboard should be once it is here. */
  let wanted: { at: number; go(): void } | null = null;
  const send = (m: object) => parent.postMessage({ session, generation, ...m }, '*');
  const areas = (d: Document) => [...d.querySelectorAll<HTMLElement>('[data-wb-occurrence]')], all = () => areas(document);
  const tag = document.createElement('div');
  tag.id = 'wb-tag'; tag.setAttribute('aria-hidden', 'true');

  const area = (e: Element) => names[(e as HTMLElement).dataset.wbOccurrence ?? ''] ?? {};
  /** The parts that lead to a field of their own. With two or more, each is a keyboard stop in place of the whole area. */
  const own = (e: HTMLElement) => [...e.querySelectorAll<HTMLElement>('[data-wb-part]')].filter(p => p.closest('[data-wb-occurrence]') === e);
  const ends = (e: HTMLElement) => { const parts = own(e); return parts.length > 1 ? parts : []; };

  /** The element that prints one field and nothing else, for something chosen in an area. Null when it isn’t clear which that is. */
  const spot = (zone: HTMLElement, part: string | null) => {
    const parts = own(zone), fields = Object.keys(area(zone)), field = part ?? (fields.length === 1 ? fields[0]! : null);
    if (field === null) return null;
    const its = parts.filter(p => p.dataset.wbPart === field);
    return its.length === 1 ? { e: its[0]!, part: field, field } : !its.length && fields.length === 1 ? { e: zone, part: null, field } : null;
  };
  const words = (e: HTMLElement) => [...e.childNodes].every(n => n.nodeType === Node.TEXT_NODE);
  const key = (zone: HTMLElement, s: { part: string | null; field: string }) => `${zone.dataset.wbOccurrence} ${s.part ?? ''} ${s.field}`;
  const cut = (e: HTMLElement) => { const c = getComputedStyle(e); return (c.overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1) || ((c.overflowY !== 'visible' || (c.webkitLineClamp || 'none') !== 'none') && e.scrollHeight > e.clientHeight + 1); };
  /** Where a click in this area would start typing. Only where the page prints exactly what is stored, all of it. */
  const typable = (zone: HTMLElement, part: string | null) => {
    const s = spot(zone, part);
    if (!s || !Object.hasOwn(texts, s.field) || !words(s.e) || !(s.e instanceof HTMLElement) || s.e.closest('button,summary,label,select,option,textarea')) return null;
    const text = texts[s.field]!;
    if (text ? s.e.textContent!.trim() !== text.trim() || /[\n\r\t\f]/.test(text) : !blank.has(key(zone, s))) return null;
    return cut(s.e) || (s.e.parentElement && cut(s.e.parentElement)) ? null : { ...s, zone };
  };
  const at = (target: EventTarget | null) => {
    const el = target instanceof Element ? target : null, zone = el?.closest<HTMLElement>('[data-wb-occurrence]'), part = el?.closest<HTMLElement>('[data-wb-part]');
    return zone ? { zone, part: part && zone.contains(part) ? part.dataset.wbPart! : null } : null;
  };
  const place = (e: HTMLElement | undefined, part: string | null | undefined) => e && (ends(e).find(p => p.dataset.wbPart === part) ?? e);
  const offer = (e: HTMLElement, label: string, stop: number) => {
    if (mode === 'edit') { e.tabIndex = stop; e.setAttribute('aria-description', `Press Enter to edit ${label}`); }
    else { e.removeAttribute('tabindex'); e.removeAttribute('aria-description'); }
  };
  const chosen = () => all().filter(e => selection.occurrences.includes(e.dataset.wbOccurrence!));
  /** The chosen area that the label belongs to. */
  const front = () => chosen().find(e => writing && e.contains(writing.e)) ?? chosen()[0];
  function paint() {
    document.documentElement.dataset.wbMode = mode;
    for (const e of all()) {
      e.toggleAttribute('data-wb-on', selection.occurrences.includes(e.dataset.wbOccurrence!));
      const parts = ends(e), here = (part: string | null) => { const s = mode === 'edit' ? typable(e, part) : null; s?.e.setAttribute('data-wb-type', ''); return s ? ' here' : ''; };
      for (const x of [e, ...own(e)]) x.removeAttribute('data-wb-type');
      if (e !== writing?.e) offer(e, Object.values(area(e)).join(', ') + (parts.length ? '' : here(null)), parts.length ? -1 : 0);
      for (const p of parts) if (p !== writing?.e) offer(p, area(e)[p.dataset.wbPart!]! + here(p.dataset.wbPart!), 0);
      for (const p of e.querySelectorAll<HTMLElement>('[data-wb-part]')) {
        p.toggleAttribute('data-wb-on', e.hasAttribute('data-wb-on') && p.dataset.wbPart === selection.part);
      }
    }
    const first = front();
    if (!first || !selection.label || mode !== 'edit') return tag.remove();
    document.body.append(tag);
    tag.textContent = selection.label;
    const r = first.getBoundingClientRect();
    const beside = r.right + 6 + tag.offsetWidth <= innerWidth;
    tag.style.left = `${scrollX + (beside ? r.right + 6 : Math.max(0, r.left))}px`;
    tag.style.top = `${scrollY + (beside ? r.top : Math.max(0, r.top - tag.offsetHeight - 4))}px`;
  }

  const listed = (html: string) => {
    const next = new DOMParser().parseFromString(html, 'text/html');
    next.querySelectorAll('script,iframe,object,embed,base,meta[http-equiv]').forEach(n => n.remove());
    // Only what the admin listed can be chosen. Anything else is part of the page: another record, or a mark the template got wrong.
    next.querySelectorAll('[data-wb-occurrence]').forEach(n => { if (!Object.hasOwn(names, n.getAttribute('data-wb-occurrence')!)) n.removeAttribute('data-wb-occurrence'); });
    next.querySelectorAll('[data-wb-part]').forEach(n => { if (!Object.hasOwn(names[n.closest('[data-wb-occurrence]')?.getAttribute('data-wb-occurrence') ?? ''] ?? {}, n.getAttribute('data-wb-part')!)) n.removeAttribute('data-wb-part'); });
    return next;
  };

  /** What typing adds to an element, and takes away again. */
  const OURS = ['contenteditable', 'role', 'aria-label', 'aria-multiline', 'aria-description', 'tabindex', 'spellcheck', 'style', 'data-wb-ghost'];
  const dress = (w: NonNullable<typeof writing>) => {
    const { e, before } = w, label = names[w.occurrence]?.[w.field] ?? '';
    const add = { contenteditable: 'plaintext-only', role: 'textbox', 'aria-label': label, 'aria-multiline': 'false', 'aria-description': 'Saved as you type. Press Enter or Escape when you’ve finished.', tabindex: '0', spellcheck: 'true', 'data-wb-ghost': w.ghost || label,
      // Without this, a space at the end of a line would be typed as another character.
      style: `${before.get('style') ?? ''};white-space-collapse:preserve` };
    for (const [name, value] of Object.entries(add)) if (e.getAttribute(name) !== value) e.setAttribute(name, value);
  };
  const read = (e: HTMLElement) => e.textContent!.replace(/\s*[\n\r\t\f]\s*/g, ' ');
  /** Where the caret or selection is in what is being typed. */
  const caret = (e: HTMLElement): [number, number] | null => {
    const s = getSelection();
    if (!s?.rangeCount || !e.contains(s.anchorNode) || !e.contains(s.focusNode)) return null;
    const { startContainer, startOffset, endContainer, endOffset } = s.getRangeAt(0), upTo = (n: Node, o: number) => { const r = document.createRange(); r.selectNodeContents(e); r.setEnd(n, o); return Math.min(read(e).length, r.toString().length); };
    return [upTo(startContainer, startOffset), upTo(endContainer, endOffset)];
  };
  const put = (e: HTMLElement, from: number, to: number) => { const t = e.firstChild; if (t) getSelection()!.setBaseAndExtent(t, from, t, to); else getSelection()!.collapse(e, 0); };
  let said = '';
  const tell = () => {
    const w = writing;
    if (!w) return;
    w.text = read(w.e);
    const [from, to] = caret(w.e) ?? [w.text.length, w.text.length];
    const m = { type: 'write', n: w.n, occurrence: w.occurrence, part: w.part, drawn: w.drawn, text: w.text, from, to, composing: w.composing }, now = JSON.stringify(m);
    if (now === said) return;
    said = now; send(m);
  };

  const begin = (s: NonNullable<ReturnType<typeof typable>>, point: { x: number; y: number } | null) => {
    const { e } = s, text = texts[s.field]!, before = new Map(OURS.map(n => [n, n === 'aria-description' ? null : e.getAttribute(n)]));
    const w = { n: ++begins, e, occurrence: s.zone.dataset.wbOccurrence!, part: s.part, field: s.field, drawn: text, text, composing: false, ghost: text ? '' : e.textContent!, before };
    if (e.textContent !== text) { if (text) e.textContent = text; else e.replaceChildren(); }
    dress(w);
    // Not every element or browser can do this. Then it is a choice like any other.
    if (!e.isContentEditable) { undress(w); return false; }
    writing = w;
    const kept = caret(e), selected = kept && kept[0] !== kept[1]; // Words dragged over before typing began.
    e.focus({ preventScroll: true });
    if (selected) put(e, ...kept);
    else {
      const p = point && (document.caretPositionFromPoint?.(point.x, point.y) ?? null), r = point && !p ? document.caretRangeFromPoint?.(point.x, point.y) : null;
      const node = p?.offsetNode ?? r?.startContainer, offset = p?.offset ?? r?.startOffset ?? 0;
      if (node && e.contains(node)) getSelection()!.collapse(node, offset); else put(e, text.length, text.length);
    }
    e.removeAttribute('data-wb-type');
    tell();
    return true;
  };
  const undress = (w: NonNullable<typeof writing>) => {
    for (const [name, value] of w.before) if (name !== 'tabindex') { if (value === null) w.e.removeAttribute(name); else w.e.setAttribute(name, value); }
    if (!w.e.firstChild && w.ghost) w.e.textContent = w.ghost;
  };
  /** Ends typing. `stay` keeps the keyboard on the area. `drop` shows the draft again, whatever was typed. */
  function finish(stay: boolean, drop = false) {
    const w = writing;
    if (!w) return;
    tell(); writing = null;
    const held = document.activeElement === w.e;
    undress(w);
    if (!drop) send({ type: 'done', n: w.n });
    paint();
    if (stay && held) place(w.e.closest<HTMLElement>('[data-wb-occurrence]') ?? undefined, w.part)?.focus({ preventScroll: true });
    if (w.before.get('tabindex') === null) w.e.removeAttribute('tabindex');
    // The page was only drawn around these words. Draw it whole, unless a page with the last of them is still to come.
    if (drop || latest?.texts[w.field] === w.text) redraw();
  }

  /** Draws the page around the words being typed, whose element and everything it is inside stay where they are. False when the new page is built too differently. */
  const around = (next: Document) => {
    const w = writing!, twin = areas(next).find(n => n.dataset.wbOccurrence === w.occurrence), its = twin && spot(twin, w.part);
    if (!its) return false;
    const up = (e: Element, top: Element) => { const all: Element[] = []; for (let x: Element | null = e; x && x !== top; x = x.parentElement) all.push(x); return all; };
    const mine = up(w.e, document.body), theirs = up(its.e, next.body);
    if (mine.length !== theirs.length || mine.some((e, i) => e.localName !== theirs[i]!.localName)) return false;
    if (!w.text && !latest!.texts[w.field]) w.ghost = its.e.textContent!.trim() || w.ghost;
    mine.forEach((e, i) => {
      const like = theirs[i]!, within = e.parentNode!;
      for (const { name } of [...e.attributes]) if (!like.hasAttribute(name) && !(i === 0 && OURS.includes(name))) e.removeAttribute(name);
      // As nodes: a page may have names that setAttribute refuses.
      for (const a of [...like.attributes]) if (!(i === 0 && OURS.includes(a.name)) && e.getAttribute(a.name) !== a.value) e.setAttributeNode(a.cloneNode() as Attr);
      while (e.previousSibling) e.previousSibling.remove();
      while (e.nextSibling) e.nextSibling.remove();
      while (like.previousSibling) within.insertBefore(like.previousSibling, within.firstChild);
      while (like.nextSibling) within.appendChild(like.nextSibling);
    });
    for (const n of OURS) if (n !== 'tabindex' && n !== 'aria-description') w.before.set(n, its.e.getAttribute(n));
    dress(w);
    return true;
  };

  const redraw = () => {
    if (!latest) return;
    if (pressed && !(writing && pressed instanceof Node && writing.e.contains(pressed))) { due = true; return; } // Replacing what is being pressed would lose the click.
    due = false;
    const m = latest, next = listed(m.html), samePage = page === m.page;
    const styles = () => {
      document.querySelectorAll('head [data-wb-site]').forEach(n => n.remove());
      next.querySelectorAll('head style').forEach(n => { n.setAttribute('data-wb-site', ''); document.head.append(n); });
      document.title = next.title; document.documentElement.lang = next.documentElement.lang;
    };
    const [x, y] = [scrollX, scrollY];
    if (writing) { if (!around(next)) return; styles(); paint(); return scrollTo(x, y); }
    const held = document.activeElement?.closest<HTMLElement>('[data-wb-occurrence]')?.dataset.wbOccurrence, part = (document.activeElement as HTMLElement | null)?.dataset.wbPart;
    styles();
    document.body.replaceChildren(...next.body.childNodes);
    page = m.page;
    paint(); scrollTo(samePage ? x : 0, samePage ? y : 0);
    if (held) place(all().find(n => n.dataset.wbOccurrence === held), part)?.focus({ preventScroll: true });
  };

  port.onmessage = e => {
    const m = e.data as ToFrame;
    if (m.type === 'render') {
      if (m.page !== page) { finish(false); pressed = null; }
      latest = m; generation = m.generation; names = m.names; texts = m.texts;
      if (m.trial === null) blank.clear();
      else blank = new Set(areas(listed(m.trial)).flatMap(a => [null, ...own(a).map(p => p.dataset.wbPart!)].flatMap(part => {
        const s = spot(a, part);
        return s && words(s.e) && s.e.textContent!.trim() === standIn ? [key(a, s)] : [];
      })));
      redraw();
      send({ type: 'drawn', occurrences: all().map(n => n.dataset.wbOccurrence) });
    } else if (m.type === 'texts') { texts = m.texts; paint(); }
    else if (m.type === 'text') {
      const w = writing;
      // Typing ended meanwhile, and the page may not have this in it yet.
      if (!w && latest && Object.values(latest.texts).includes(m.text)) return redraw();
      if (!w || w.n !== m.n || w.composing || read(w.e) !== m.was) return; // Something was typed meanwhile. The admin hears of it and asks again.
      if (m.text) w.e.textContent = m.text; else w.e.replaceChildren();
      if (document.activeElement === w.e) put(w.e, m.from, m.to);
      tell();
    } else if (m.type === 'stop') { if (writing?.n === m.n) finish(false, m.drop); }
    else if (m.type === 'mode') { mode = m.mode; if (mode !== 'edit') finish(false); paint(); send({ type: 'mode', mode }); }
    else if (m.type === 'select') {
      selection = m; paint();
      const first = chosen()[0];
      if (m.reveal) first?.scrollIntoView({ block: 'center' });
      // The keyboard comes to this window by itself, a little before or after this. If the person has gone on to a field since, it doesn’t, and mustn’t be fetched back.
      if (m.focus) { wanted = { at: performance.now(), go: () => { place(chosen()[0], m.part)?.focus({ preventScroll: true }); if (!chosen()[0]) document.body.focus(); } }; come(); }
    }
  };
  const come = () => { if (wanted && document.hasFocus()) { if (performance.now() - wanted.at < 500) wanted.go(); wanted = null; } };
  addEventListener('focus', come);
  const pick = (target: EventTarget | null, point: { x: number; y: number } | null) => {
    finish(false);
    const chose = at(target);
    if (!chose) return false;
    const s = typable(chose.zone, chose.part);
    if (!s || !begin(s, point)) send({ type: 'select', occurrence: chose.zone.dataset.wbOccurrence, part: chose.part });
    return true;
  };
  const inside = (e: Event) => !!writing && e.target instanceof Node && writing.e.contains(e.target);
  addEventListener('click', e => {
    const link = e.target instanceof Element ? e.target.closest('a,area') : null;
    if (link || mode === 'edit') e.preventDefault();
    if (inside(e)) return;
    if (mode === 'edit') pick(e.target, e.detail ? { x: e.clientX, y: e.clientY } : null);
    else if (link) send({ type: 'navigate', href: link.getAttribute('href') ?? '' });
  }, true);
  addEventListener('auxclick', e => e.preventDefault(), true);
  addEventListener('submit', e => e.preventDefault(), true);
  addEventListener('pointerdown', e => { pressed = e.target; }, true);
  // After the click that this press may be.
  const up = () => { setTimeout(() => { pressed = null; if (due) redraw(); }); };
  addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true); addEventListener('blur', up);

  addEventListener('input', e => { if (!inside(e)) return; if (!writing!.e.textContent) writing!.e.replaceChildren(); tell(); }, true);
  addEventListener('compositionstart', e => { if (inside(e)) { writing!.composing = true; tell(); } }, true);
  addEventListener('compositionend', e => { if (inside(e)) { writing!.composing = false; tell(); } }, true);
  document.addEventListener('selectionchange', () => { if (writing && document.activeElement === writing.e) tell(); });
  addEventListener('beforeinput', e => {
    if (!inside(e)) return;
    if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') { e.preventDefault(); finish(true); } // A phone’s keyboard may send no key.
    else if (e.inputType === 'insertFromDrop') e.preventDefault();
  }, true);
  addEventListener('paste', e => {
    if (!inside(e)) return;
    e.preventDefault();
    const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\s*[\n\r\t\f]+\s*/g, ' ');
    if (text) document.execCommand('insertText', false, text); // So that the browser can undo it.
  }, true);
  for (const type of ['dragstart', 'dragover', 'drop'] as const) addEventListener(type, e => { if (inside(e) || type !== 'dragstart') e.preventDefault(); }, true);
  // Another window or the admin taking the keyboard isn’t the end. The admin says so when it is.
  addEventListener('blur', e => { if (inside(e) && document.hasFocus()) finish(false); }, true);

  addEventListener('keydown', e => {
    if (inside(e)) {
      if (e.isComposing || writing!.composing || e.keyCode === 229) return; // The key that ends a composed character isn’t for us either.
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); if (!e.repeat) finish(true); } else if (e.key === 'Tab') finish(true); // The browser then moves on from this area.
      return;
    }
    const typing = e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]');
    if (e.key === 'Enter' && mode === 'edit' && (e.repeat || pick(e.target, null))) e.preventDefault();
    else if (e.key === 'Escape') send({ type: 'key', key: 'Escape' });
    else if (e.key.toLowerCase() === 'p' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) send({ type: 'key', key: 'p' });
  }, true);
  addEventListener('resize', () => {
    const first = front(), r = first?.getBoundingClientRect();
    // What is being typed only has to stay in sight, as when a phone’s keyboard comes up.
    if (r && (r.top < 0 || r.bottom > innerHeight)) first!.scrollIntoView({ block: writing ? 'nearest' : 'center' });
    paint();
  });
  addEventListener('load', paint, true);
  parent.postMessage({ session, generation, type: 'ready' }, '*', [theirs]);
}

const marks = `#wb-tag{position:absolute;z-index:2147483647;padding:2px 7px;background:#214c91;color:#fff;font:13px/18px system-ui,sans-serif;pointer-events:none;white-space:nowrap}
[data-wb-mode=edit] [data-wb-occurrence]{cursor:pointer}[data-wb-mode=edit] [data-wb-type],[data-wb-mode=edit] [data-wb-ghost]{cursor:text}[data-wb-ghost]:empty::before{content:attr(data-wb-ghost);opacity:.55}
[data-wb-mode=edit] [data-wb-occurrence]:hover{outline:1px solid #214c91;outline-offset:3px}
[data-wb-mode=edit] [data-wb-occurrence]:focus-visible,[data-wb-mode=edit] [data-wb-part]:focus-visible{outline:3px solid #214c91;outline-offset:3px;box-shadow:0 0 0 3px #fff}
[data-wb-mode=edit] [data-wb-on]{outline:2px solid #214c91;outline-offset:3px;box-shadow:0 0 0 3px #fff,0 0 0 6px #fff}[data-wb-mode=edit] [data-wb-part][data-wb-on]:not(:focus-visible){outline:0;box-shadow:0 3px 0 #214c91}`;

// Some bundlers wrap named functions in a `__name` helper, which would not exist inside the frame.
/** An empty page that waits for renders. The site’s own scripts never run in it and it can’t load anything remote. Its document never listens for window messages. */
export function frameDocument(session: string): string {
  if (!/^[\w-]+$/.test(session)) throw new TypeError('Unexpected session format');
  const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; script-src 'nonce-${session}'; form-action 'none'; base-uri 'none'`;
  return `<!doctype html><html lang="en" data-wb-mode="edit"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`
    + `<style>${marks}</style></head><body><script nonce="${session}">var __name=f=>f;(${bridge.toString()})(${JSON.stringify(session)},${JSON.stringify(STAND_IN)})</script></body></html>`;
}
