/** Messages between the admin and the page it previews. The frame reports what was chosen; it never authorises a write. */
export type ToFrame =
  | { type: 'render'; generation: number; /** Same page: keep the scroll position. */ page: string; html: string;
      /** The bytes of pictures that this frame hasn’t had yet, each with what stands for it in the HTML. */
      pictures: [standIn: string, src: string][];
      /** The fields each occurrence may lead to, by field ID, with their labels. */
      names: { [occurrence: string]: { [fieldId: string]: string } };
      /** Areas of another entry. They can be chosen, which only offers to open that one, and never typed in. */
      others: string[];
      /** What each text that may be typed here was when this was drawn. */
      texts: { [fieldId: string]: string };
      /** Which of those may have several lines. */
      long: string[];
      /** The same page with stand-in words in every empty text and lines of them in every long one, to see how it prints those. Left out while the last one still holds. Never shown. */
      trial?: string | null;
      /** Where someone comes to on it, where that isn’t the top. */
      land?: Land }
  /** Someone goes to a part of the page that is there. */
  | { type: 'land'; land: Land }
  /** What may be typed changed, and the page didn’t. */
  | { type: 'texts'; texts: { [fieldId: string]: string } }
  /** Someone else’s words may be in what is being typed, so undo can’t take whole texts back any more. */
  | { type: 'shared'; n: number }
  /** Someone else changed what is being typed. Only for a frame that still has `was`. */
  | { type: 'text'; n: number; was: string; text: string; from: number; to: number }
  /** Typing is over. With `drop`, what was typed since may not be stored, so the page shows the draft again. */
  | { type: 'stop'; n: number; drop: boolean }
  | { type: 'mode'; mode: 'edit' | 'browse' }
  /** How much at the foot of the window something else lies over. The page can be scrolled so much further, and what is brought into view stays above it. */
  | { type: 'foot'; height: number }
  /** Does what a click there would do now. */
  | { type: 'choose'; occurrence: string; part: string | null }
  | { type: 'select'; occurrences: string[]; part: string | null; label: string; reveal: boolean; focus: boolean; /** Something lies beside what was chosen here, so say where that is whenever it moves. */ follow: boolean };
/** One step on someone’s way through the site. `at` is the name of a part of the page, and '' its top. With `back` they were at this step before, and come to the place they left. */
export interface Land { step: string; at: string | null; back: boolean }
/** Where something is in the frame’s own window: left, top, width and height. */
export type Box = [number, number, number, number];
export type FromFrame = { session: string; generation: number } & (
  | { type: 'ready' }
  /** The listed occurrences this page really marks, which are the only ones that can be chosen. */
  | { type: 'drawn'; occurrences: string[] }
  | { type: 'select'; occurrence: string; part: string | null; box: Box }
  | { type: 'place'; box: Box }
  /** Where the area is that was just brought into view. */
  | { type: 'shown'; box: Box }
  /** What is being typed in one area, in full, each time it or the caret changes. `n` counts how often typing began. `drawn` is what was there then. */
  | { type: 'write'; n: number; occurrence: string; part: string | null; drawn: string; text: string; from: number; to: number; composing: boolean }
  | { type: 'done'; n: number }
  /** It has heard which mode it is in. Nothing begins while browsing. */
  | { type: 'mode'; mode: 'edit' | 'browse' }
  /** Undo was asked for and refused. */
  | { type: 'undone'; n: number }
  /** In Edit, someone clicked words or a picture that lead to no field. `locked` where the template marks them and the admin didn’t list them. */
  | { type: 'nothing'; locked: boolean }
  | { type: 'navigate'; href: string }
  | { type: 'key'; key: 'Escape' | 'p' | '[' }
);

/** Stands in for an empty text while a page is tried. */
export const STAND_IN = 'wiblet-stand-in';
/** And for a long one: a line, another below it, and one after a blank line. */
export const STAND_IN_LINES = `${STAND_IN} one\n${STAND_IN} two\n\n${STAND_IN} three`;
const isBox = (v: unknown): v is Box => Array.isArray(v) && v.length === 4 && v.every(n => Number.isFinite(n) && Math.abs(n) < 1e6) && v[2] >= 0 && v[3] >= 0;
const count = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;

/** Checks the shape only. The caller also checks the sending window, session and render generation. */
export function readFrameMessage(data: unknown, session: string): FromFrame | null {
  if (typeof data !== 'object' || data === null) return null;
  const m = data as { [k: string]: unknown };
  if (m.session !== session || typeof m.generation !== 'number') return null;
  switch (m.type) {
    case 'ready': return m as FromFrame;
    case 'drawn': return Array.isArray(m.occurrences) && m.occurrences.every(o => typeof o === 'string') ? m as FromFrame : null;
    case 'select': return typeof m.occurrence === 'string' && (m.part === null || typeof m.part === 'string') && isBox(m.box) ? m as FromFrame : null;
    case 'place': case 'shown': return isBox(m.box) ? m as FromFrame : null;
    case 'write': return count(m.n) && typeof m.occurrence === 'string' && (m.part === null || typeof m.part === 'string') && typeof m.drawn === 'string' && typeof m.text === 'string'
      && count(m.from) && count(m.to) && m.from <= m.to && m.to <= m.text.length && typeof m.composing === 'boolean' ? m as FromFrame : null;
    case 'done': case 'undone': return count(m.n) ? m as FromFrame : null;
    case 'mode': return m.mode === 'edit' || m.mode === 'browse' ? m as FromFrame : null;
    case 'nothing': return typeof m.locked === 'boolean' ? m as FromFrame : null;
    case 'navigate': return typeof m.href === 'string' ? m as FromFrame : null;
    case 'key': return m.key === 'Escape' || m.key === 'p' || m.key === '[' ? m as FromFrame : null;
    default: return null;
  }
}

/** Runs inside the sandboxed frame, which has an opaque origin and no access to the admin. */
function bridge(session: string, standIn: string, standInLines: string) {
  let generation = 0, mode = 'edit', page = '', names: Extract<ToFrame, { type: 'render' }>['names'] = {}, others: string[] = [];
  // Content only ever comes over this channel. If the frame is taken elsewhere, the channel dies with this document.
  const { port1: port, port2: theirs } = new MessageChannel();
  let selection: { occurrences: string[]; part: string | null; label: string; follow: boolean } = { occurrences: [], part: null, label: '', follow: false };
  /** What was chosen here last, and where the admin knows it to be. */
  let picked: { occurrence: string; part: string | null } | null = null, placed = '';
  let texts: { [fieldId: string]: string } = {}, long: string[] = [];
  /** How an area prints a text: each paragraph in an element like `like`, which `sep` stands between, or all in one. `br`: a new line is a `<br>`. */
  /** `tried` is the element that was tried, where it can tell something that an empty one can’t. */
  interface Way { sep: string; like: HTMLElement | null; br: boolean; tried?: HTMLElement }
  /** For the areas where that is known: every long text, and every short one that is empty. */
  let ways = new Map<string, Way>();
  const PLAIN: Way = { sep: '', like: null, br: false };
  type Drawing = Extract<ToFrame, { type: 'render' }>;
  /** The newest page we were sent, which may not be all on screen while someone types or holds a button down. */
  let latest: Drawing | null = null, pressed: EventTarget | null = null, due = false;
  /** The one text being typed. Its element stays put until that is over. */
  let writing: { n: number; e: HTMLElement; occurrence: string; part: string | null; field: string; drawn: string; text: string; composing: boolean; ghost: string; before: Map<string, string | null>;
    way: Way; /** Whether the page shows a line break. */ lines: boolean; /** Spaces and lines at its ends, which the page doesn’t show. */ head: string; tail: string; /** All of it, if that is only spaces or lines and nothing else has been typed yet. */ blank: string;
    now: Moment; past: Moment[]; future: Moment[]; last: { kind: string; at: number }; shared: boolean; /** Keeps the height of an empty one. */ floor: string } | null = null;
  interface Moment { text: string; from: number; to: number }
  let begins = 0;
  /** Where someone was at each step when they left it, and the step they are at. */
  const seen = new Map<string, [number, number]>();
  let step = '';
  /** Where the keyboard should be once it is here. */
  let wanted: { at: number; go(): void } | null = null;
  /** Where this frame keeps each picture, by what stands for it in a page. */
  const kept = new Map<string, string>();
  const keep = ([name, src]: [string, string]) => {
    const [, type, coded, data = ''] = /^data:([\w/+.-]+)[^,]*?(;base64)?,(.*)$/s.exec(src) ?? [];
    // One that can’t be read is a broken picture, and the page is there all the same.
    try { const bytes = coded ? atob(data) : unescape(data.replace(/[^\0-\x7f]+/g, encodeURIComponent)); kept.set(name, URL.createObjectURL(new Blob([Uint8Array.from(bytes, c => c.charCodeAt(0))], { type: type! }))); } catch {}
  };
  const send = (m: object) => parent.postMessage({ session, generation, ...m }, '*');
  const areas = (d: Document) => [...d.querySelectorAll<HTMLElement>('[data-wb-occurrence]')], all = () => areas(document);
  const tag = document.createElement('div');
  tag.id = 'wb-tag'; tag.setAttribute('aria-hidden', 'true');
  /** Says what a click would edit, beside what the pointer is on. Its ID finds it again if the page is drawn anew under it. */
  const hint = document.createElement('div');
  hint.id = 'wb-hint'; hint.setAttribute('aria-hidden', 'true');
  let over: { e: HTMLElement; occurrence: string; part: string | null } | null = null;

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
  const key = (zone: HTMLElement, s: { part: string | null; field: string }) => `${zone.dataset.wbOccurrence} ${s.part ?? ''} ${s.field}`;
  const cut = (e: HTMLElement) => { const c = getComputedStyle(e); return (c.overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1) || ((c.overflowY !== 'visible' || (c.webkitLineClamp || 'none') !== 'none') && e.scrollHeight > e.clientHeight + 1); };
  /** Whether a line break in this element can be seen without a `<br>`. */
  const keeps = (e: HTMLElement) => /preserve|break-spaces|^pre/.test(getComputedStyle(e).getPropertyValue('white-space-collapse') || getComputedStyle(e).whiteSpace);
  /** The same for an empty text, whose page may stand in for it with another element. So the one tried is put there for a moment, which nobody sees. */
  const wouldKeep = (e: HTMLElement, way: Way) => {
    if (!way.tried) return keeps(e);
    const like = document.importNode(way.tried, true) as HTMLElement;
    e.after(like);
    try { return keeps(way.like ? like.firstElementChild as HTMLElement : like); } finally { like.remove(); }
  };
  const paragraphs = (e: HTMLElement, way: Way) => way.like && e.firstElementChild ? [...e.children] as HTMLElement[] : null;
  /** What is typed, piece by piece and in order: words, and the places where a line or a paragraph begins. */
  const pieces = (e: HTMLElement, way: Way) => {
    const all: { node: Text | HTMLElement; text: string }[] = [];
    const inside = (box: HTMLElement) => {
      const start = all.length, walk = (n: Node) => { for (const c of n.childNodes) if (c instanceof Text) all.push({ node: c, text: way.br ? c.data.replace(/[\n\r]+/g, '') : c.data }); else if (c instanceof HTMLBRElement) all.push({ node: c, text: '\n' }); else walk(c); };
      walk(box);
      if (all.length > start && all.at(-1)!.node instanceof HTMLBRElement) all.pop(); // The last one only holds the line open.
    };
    const paras = paragraphs(e, way);
    if (!paras) inside(e); else paras.forEach((p, i) => { if (i) all.push({ node: p, text: way.sep }); inside(p); });
    return all;
  };
  const textOf = (e: HTMLElement, way: Way) => pieces(e, way).map(p => p.text).join('');
  /** Without the spaces at the ends of lines, which come from how a template is written. */
  const loose = (text: string) => text.split(/\r?\n/).map(l => l.trim()).join('\n').trim();
  /** Prints a text into an element the way its template does. What is there already is used again. */
  const print = (e: HTMLElement, way: Way, text: string) => {
    const fill = (box: HTMLElement, t: string) => {
      const nodes: Node[] = way.br ? t.split('\n').flatMap((l, i) => [...(i ? [document.createElement('br')] : []), ...(l ? [new Text(l)] : [])]) : t ? [new Text(t)] : [];
      if (!t || t.endsWith('\n')) nodes.push(document.createElement('br'));
      box.replaceChildren(...nodes);
    };
    if (!text) return e.replaceChildren(); // Its own words show in its place.
    if (!way.like) return fill(e, text);
    const old = paragraphs(e, way) ?? [], one = { ...way, like: null };
    // Of three line breaks between two paragraphs, the first is a line at the end of the one before, where someone is typing it.
    e.replaceChildren(...text.split(way.sep === '\n\n' ? /\n\n(?=(?:\n\n)*(?!\n))/ : way.sep).map((t, i) => {
      const p = old[i] ?? document.importNode((i && way.tried?.lastElementChild) || way.like!, false) as HTMLElement; // A template may print the first one differently.
      if (!p.firstChild || textOf(p, one) !== t || !tidy(p, one)) fill(p, t);
      return p;
    }));
  };
  /** Whether only what `print` would make is there. Browsers leave other things behind when lines are joined or removed. */
  const tidy = (e: HTMLElement, way: Way): boolean => way.like && e.firstElementChild
    ? [...e.childNodes].every(c => c instanceof HTMLElement && c.localName === way.like!.localName && tidy(c, { ...way, like: null }))
    : [...e.childNodes].every((c, i, all) => (c instanceof Text && !(way.br && /[\n\r]/.test(c.data)) && !(way.like && c.data)) || (c instanceof HTMLBRElement && (way.br || i === all.length - 1)));
  /** How a page prints a long text, from the lines tried in it. Null when they don’t come out again. */
  const wayOf = (e: HTMLElement, text: string): Way | null => {
    const kids = [...e.children] as HTMLElement[], boxed = kids.length > 0 && kids.every(k => ['p', 'div'].includes(k.localName) && k.localName === kids[0]!.localName);
    const br = !!e.querySelector('br'), tries: Way[] = boxed ? [{ sep: '\n\n', like: kids[0]!, br }, { sep: '\n', like: kids[0]!, br }] : kids.every(k => k.localName === 'br') ? [{ ...PLAIN, br }] : [];
    const way = tries.find(w => loose(textOf(e, w)) === text && (!w.like || [...e.childNodes].every(c => c instanceof HTMLElement || !c.textContent!.trim()) && kids.every(k => [...k.children].every(x => x.localName === 'br'))));
    return way ? { ...way, tried: e } : null;
  };
  /** Where a click in this area would start typing. Only where the page prints exactly what is stored, all of it. */
  const typable = (zone: HTMLElement, part: string | null) => {
    const s = others.includes(zone.dataset.wbOccurrence!) ? null : spot(zone, part);
    if (!s || !Object.hasOwn(texts, s.field) || !(s.e instanceof HTMLElement) || s.e.closest('button,summary,label,select,option,textarea')) return null;
    const text = texts[s.field]!, many = long.includes(s.field), way = many || !text.trim() ? ways.get(key(zone, s)) : PLAIN;
    if (!way) return null;
    const lines = many && (way.br || way.sep === '\n' || (text.trim() ? keeps(paragraphs(s.e, way)?.[0] ?? s.e) : wouldKeep(s.e, way)));
    if (text.trim()) {
      const paras = paragraphs(s.e, way);
      if (way.like && (!paras || paras.some(p => p.localName !== way.like!.localName || [...p.children].some(x => x.localName !== 'br'))) || !way.like && [...s.e.children].some(x => !way.br || x.localName !== 'br')) return null;
      if (loose(textOf(s.e, way)) !== loose(text)) return null;
      // A line break that the page runs together can’t be seen there, so it can’t be changed there.
      if (!lines && (way.sep ? text.trim().split(way.sep) : [text.trim()]).some(t => /[\n\r\t\f]/.test(t))) return null;
    }
    return cut(s.e) || (s.e.parentElement && cut(s.e.parentElement)) ? null : { ...s, zone, way, lines };
  };
  const at = (target: EventTarget | null) => {
    const el = target instanceof Element ? target : null, zone = el?.closest<HTMLElement>('[data-wb-occurrence]'), part = el?.closest<HTMLElement>('[data-wb-part]');
    return zone ? { zone, part: part && zone.contains(part) ? part.dataset.wbPart! : null } : null;
  };
  const place = (e: HTMLElement | undefined, part: string | null | undefined) => e && (ends(e).find(p => p.dataset.wbPart === part) ?? e);
  const offer = (e: HTMLElement, label: string, stop: number, elsewhere: boolean) => {
    if (mode === 'edit') { e.tabIndex = stop; e.setAttribute('aria-description', `Press Enter to ${elsewhere ? 'find where to change' : 'edit'} ${label}`); }
    else { e.removeAttribute('tabindex'); e.removeAttribute('aria-description'); }
  };
  const box = () => {
    const zone = picked && all().find(e => e.dataset.wbOccurrence === picked!.occurrence), r = (zone && (own(zone).find(p => p.dataset.wbPart === picked!.part) ?? zone))?.getBoundingClientRect();
    return r ? [r.x, r.y, r.width, r.height] : null;
  };
  const placing = () => {
    const at = selection.follow ? box() : null, now = JSON.stringify(at);
    if (at && now !== placed) { placed = now; send({ type: 'place', box: at }); }
  };
  const chosen = () => all().filter(e => selection.occurrences.includes(e.dataset.wbOccurrence!));
  /** The chosen area that the label belongs to. */
  const front = () => chosen().find(e => writing && e.contains(writing.e)) ?? chosen()[0];
  function paint() {
    document.documentElement.dataset.wbMode = mode;
    if (footing) underfoot();
    placing();
    for (const e of all()) {
      e.toggleAttribute('data-wb-on', selection.occurrences.includes(e.dataset.wbOccurrence!));
      const parts = ends(e), here = (part: string | null) => { const s = mode === 'edit' ? typable(e, part) : null; s?.e.setAttribute('data-wb-type', ''); return s ? ' here' : ''; };
      for (const x of [e, ...own(e)]) x.removeAttribute('data-wb-type');
      if (e !== writing?.e) offer(e, [...new Set(Object.values(area(e)))].join(', ') + (parts.length ? '' : here(null)), parts.length ? -1 : 0, others.includes(e.dataset.wbOccurrence!));
      for (const p of parts) if (p !== writing?.e) offer(p, area(e)[p.dataset.wbPart!]! + here(p.dataset.wbPart!), 0, others.includes(e.dataset.wbOccurrence!));
      for (const p of e.querySelectorAll<HTMLElement>('[data-wb-part]')) {
        p.toggleAttribute('data-wb-on', e.hasAttribute('data-wb-on') && p.dataset.wbPart === selection.part);
      }
    }
    named();
  }
  let naming = 0;
  /** Puts both labels where they belong, once for all that happens before the next drawing. */
  function named() {
    naming ||= requestAnimationFrame(() => {
      naming = 0;
      const first = mode === 'edit' && selection.label ? front() : undefined, zone = mode === 'edit' && over ? all().find(e => over!.e.isConnected ? e === over!.e || over!.part !== null && own(e).includes(over!.e) : e.dataset.wbOccurrence === over!.occurrence) : undefined;
      hint.remove(); // So that the label of what is chosen doesn’t make way for it.
      if (first) beside(tag, first, selection.label); else tag.remove();
      // What is chosen or typed in has its label already.
      const part = zone && own(zone).find(p => over!.e.isConnected ? p === over!.e : p.dataset.wbPart === over!.part), on = part ?? zone;
      if (!zone || !on || writing && zone.contains(writing.e) || zone.hasAttribute('data-wb-on') && (!part || part.hasAttribute('data-wb-on'))) return;
      const name = part ? area(zone)[over!.part!]! : [...new Set(Object.values(area(zone)))].join(', ');
      beside(hint, on, others.includes(zone.dataset.wbOccurrence!) ? name : `Edit ${name}`); // Another entry’s names say whose they are, and a click may only offer to open that.
    });
  }
  /** Room after the end of the page, for what lies over its foot. A page that fits the window gets none for something small on a computer, where that could bring up a scroll bar and so make the page narrower. */
  const foot = document.createElement('style');
  let footing = 0, given = 0;
  const underfoot = () => {
    given = footing < 100 && matchMedia('(hover:hover)').matches && document.documentElement.scrollHeight - given <= innerHeight ? 0 : footing;
    const rules = `html{scroll-padding-bottom:${footing}px}html::after{content:"";display:block;height:${given}px}`;
    if (!foot.isConnected) document.head.append(foot);
    if (foot.textContent !== rules) foot.textContent = rules;
  };
  function beside(label: HTMLElement, e: HTMLElement, words: string) {
    document.documentElement.append(label); // Beside the body, so that a rule of the site’s about what comes last in it still holds.
    label.textContent = words; label.style.left = label.style.top = '0'; // So that it doesn’t count in how tall the page is, and shows where the page counts from.
    const [x, y] = clearOf(label, e.getBoundingClientRect(), label.offsetWidth, label.offsetHeight), from = label.getBoundingClientRect();
    label.style.left = `${x - from.left}px`; label.style.top = `${y - from.top}px`;
  }
  /** Where the label covers the least: right of the area, over it or under it, at its left or its right end. No words come first, then being in sight, then no picture. */
  function clearOf(label: HTMLElement, r: DOMRect, w: number, h: number): [number, number] {
    const { clientWidth: wide, scrollHeight: tall } = document.documentElement, words: DOMRect[] = [], pictures: DOMRect[] = [], range = document.createRange();
    for (const walk = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT); walk.nextNode();) {
      const n = walk.currentNode;
      if (n instanceof Text) { if (n.data.trim() && !label.contains(n)) { range.selectNodeContents(n); words.push(...range.getClientRects()); } }
      else if ((n as Element).matches('input,select,textarea,button')) words.push((n as Element).getBoundingClientRect());
      else if ((n as Element).matches('img,svg,video,canvas')) pictures.push((n as Element).getBoundingClientRect());
    }
    const left = Math.max(0, r.left), right = Math.max(0, Math.min(r.right, wide) - w), over = r.top - h - 4, under = r.bottom + 4;
    const covered = (all: DOMRect[], x: number, y: number) => all.reduce((sum, s) => sum + Math.max(0, Math.min(s.right, x + w) - Math.max(s.left, x)) * Math.max(0, Math.min(s.bottom, y + h) - Math.max(s.top, y)), 0);
    let best: [number, number] = [right, Math.max(-scrollY, over)], least = Infinity;
    for (const [x, y] of [[r.right + 6, r.top], [left, over], [right, over], [left, under], [right, under]] as const) {
      if (x + w > wide && x > 0 || y + scrollY < 0 || y + scrollY + h > tall) continue; // Not on the page, or it would make it longer.
      const cost = covered(words, x, y) * 1000 + (y < 0 || y + h > innerHeight ? 2 : 0) + (covered(pictures, x, y) ? 1 : 0);
      if (cost < least) { best = [x, y]; least = cost; }
    }
    return best;
  }

  const listed = (html: string) => {
    const next = new DOMParser().parseFromString(html.replace(/data:image\/x-wiblet,\d+-end/g, name => kept.get(name) ?? name), 'text/html');
    // A film plays on the site alone. Here is what visitors see before they press it, as large as it is there, and with nothing to load.
    next.querySelectorAll<HTMLIFrameElement>('iframe[srcdoc]').forEach(f => {
      const inside = new DOMParser().parseFromString(f.srcdoc, 'text/html').querySelector('a'), still = next.createElement('span');
      if (!inside) return;
      still.setAttribute('role', 'img'); still.setAttribute('aria-label', f.title);
      still.setAttribute('style', `${f.getAttribute('style') ?? ''};box-sizing:border-box;display:grid;place-content:center;gap:6px;padding:16px;background:#16161a;color:#fff;font:16px/1.4 system-ui,sans-serif;text-align:center`);
      still.append(...inside.childNodes); f.replaceWith(still);
    });
    // A <link> loads nothing here, but some ask for a server’s name, and that name could be words of the page.
    next.querySelectorAll('script,iframe,object,embed,base,link,meta[http-equiv]').forEach(n => n.remove());
    // Only what the admin listed can be chosen. Anything else is part of the page: another record, or a mark the template got wrong.
    next.querySelectorAll('[data-wb-occurrence]').forEach(n => { if (!Object.hasOwn(names, n.getAttribute('data-wb-occurrence')!)) { n.removeAttribute('data-wb-occurrence'); n.setAttribute('data-wb-locked', ''); } });
    next.querySelectorAll('[data-wb-part]').forEach(n => { if (!Object.hasOwn(names[n.closest('[data-wb-occurrence]')?.getAttribute('data-wb-occurrence') ?? ''] ?? {}, n.getAttribute('data-wb-part')!)) n.removeAttribute('data-wb-part'); });
    return next;
  };

  /** What typing adds to an element, and takes away again. */
  const OURS = ['contenteditable', 'role', 'aria-label', 'aria-multiline', 'aria-description', 'tabindex', 'spellcheck', 'style', 'data-wb-ghost'];
  const dress = (w: NonNullable<typeof writing>) => {
    const { e, before } = w, label = names[w.occurrence]?.[w.field] ?? '';
    const add = { contenteditable: 'plaintext-only', role: 'textbox', 'aria-label': label, 'aria-multiline': String(long.includes(w.field)), 'aria-description': `Saved as you type. Press ${long.includes(w.field) ? '' : 'Enter or '}Escape when you’ve finished.`, tabindex: '0', spellcheck: 'true', 'data-wb-ghost': w.ghost || label,
      // Without this, a space at the end of a line would be typed as another character.
      style: `${before.get('style') ?? ''};white-space-collapse:preserve${w.floor}` };
    for (const [name, value] of Object.entries(add)) if (e.getAttribute(name) !== value) e.setAttribute(name, value);
  };
  /** What is typed now, whole. */
  const read = (w: NonNullable<typeof writing>) => {
    const text = textOf(w.e, w.way);
    if (text) w.blank = '';
    return text ? w.head + (long.includes(w.field) ? text : text.replace(/\s*[\n\r\t\f]\s*/g, ' ')) + w.tail : w.blank;
  };
  /** Where the caret or selection is in what is being typed. */
  const caret = (w: NonNullable<typeof writing>): [number, number] | null => {
    const s = getSelection(), { e, way } = w;
    if (!s?.rangeCount || !e.contains(s.anchorNode) || !e.contains(s.focusNode)) return null;
    const range = s.getRangeAt(0), all = pieces(e, way), length = read(w).length;
    const upTo = (node: Node, offset: number) => {
      const place = document.createRange(); place.setStart(node, offset);
      let n = w.head.length;
      for (const p of all) {
        if (p.node === node && p.node instanceof Text) return Math.min(length, n + offset);
        if (p.node.contains(node) && !(p.node instanceof HTMLBRElement)) { n += p.text.length; continue; } // In the paragraph that begins here.
        if (place.comparePoint(p.node.parentNode!, [...p.node.parentNode!.childNodes].indexOf(p.node)) >= 0) break;
        n += p.text.length;
      }
      return Math.min(length, n);
    };
    return [upTo(range.startContainer, range.startOffset), upTo(range.endContainer, range.endOffset)];
  };
  const put = (w: NonNullable<typeof writing>, from: number, to: number) => {
    const all = pieces(w.e, w.way), place = (o: number): [Node, number] => {
      let n = w.head.length;
      if (all.length && o <= n && !(all[0]!.node instanceof Text)) return [paragraphs(w.e, w.way)?.[0] ?? w.e, 0]; // It begins with an empty line.
      for (const { node, text } of all) {
        if (node instanceof Text && o <= n + text.length) return [node, Math.max(0, o - n)];
        n += text.length;
        if (node instanceof Text || o > n) continue;
        const next = node instanceof HTMLBRElement ? node.nextSibling : node.firstChild;
        return next instanceof Text ? [next, 0] : node instanceof HTMLBRElement ? [node.parentNode!, [...node.parentNode!.childNodes].indexOf(node) + 1] : [node, 0];
      }
      const last = all.at(-1)?.node;
      return last instanceof Text ? [last, last.data.length] : [w.e, 0];
    };
    getSelection()!.setBaseAndExtent(...place(from), ...place(to));
  };
  /** Puts a whole text in, with the caret where it belongs. */
  const set = (w: NonNullable<typeof writing>, m: Moment) => {
    const keep = m.text.startsWith(w.head) && m.text.endsWith(w.tail) && m.text.length >= w.head.length + w.tail.length;
    if (!keep) w.head = w.tail = '';
    w.blank = '';
    print(w.e, w.way, m.text.slice(w.head.length, m.text.length - w.tail.length));
    if (document.activeElement === w.e) put(w, m.from, m.to);
  };
  /** Notes what was there before a change, so that it can be undone. What is typed in one go is undone in one go. */
  const change = (kind: string) => {
    named(); // The area can have grown to where the label is.
    const w = writing!, at = performance.now(), was = w.now;
    if (w.composing) return tell();
    const text = read(w), [from, to] = caret(w) ?? [text.length, text.length];
    if (text !== was.text && !w.shared) {
      if (kind !== w.last.kind || !['type', 'erase'].includes(kind) || at - w.last.at > 1500 || was.from !== was.to) w.past.push(was);
      w.future = []; w.last = { kind, at };
    }
    w.now = { text, from, to };
    tell();
  };
  /** Types something over what is selected. For what a browser would do in ways of its own: new lines and pasted words. */
  const insert = (words: string, kind: string) => {
    const w = writing!, text = read(w), [from, to] = caret(w) ?? [text.length, text.length];
    w.now = { text, from, to };
    set(w, { text: text.slice(0, from) + words + text.slice(to), from: from + words.length, to: from + words.length });
    change(kind);
    const s = getSelection(), r = s?.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null;
    if (r?.height && (r.bottom > innerHeight || r.top < 0)) scrollBy(0, r.top < 0 ? r.top - 8 : r.bottom - innerHeight + 8);
  };
  const turn = (back: boolean) => {
    const w = writing!;
    if (w.shared) return send({ type: 'undone', n: w.n });
    const [from, to] = back ? [w.past, w.future] : [w.future, w.past], m = from.pop();
    if (!m) return;
    to.push(w.now); w.now = m; w.last = { kind: '', at: 0 }; set(w, m); tell();
  };
  /** Enter. A paragraph where the page has those, and a line where it doesn’t, or with Shift. Nothing where neither would show. */
  const line = (shift: boolean) => {
    const w = writing!;
    if (!long.includes(w.field)) return finish(true);
    const words = w.way.sep && !shift ? w.way.sep : w.lines ? '\n' : '';
    if (words) insert(words, 'line');
  };
  let said = '';
  const tell = () => {
    const w = writing;
    if (!w) return;
    w.text = read(w);
    const [from, to] = caret(w) ?? [w.text.length, w.text.length];
    const m = { type: 'write', n: w.n, occurrence: w.occurrence, part: w.part, drawn: w.drawn, text: w.text, from, to, composing: w.composing }, now = JSON.stringify(m);
    if (now === said) return;
    said = now; send(m);
  };

  const begin = (s: NonNullable<ReturnType<typeof typable>>, point: { x: number; y: number } | null) => {
    const { e } = s, text = texts[s.field]!, before = new Map(OURS.map(n => [n, n === 'aria-description' ? null : e.getAttribute(n)]));
    const inner = text.trim(), shown = textOf(e, s.way), kept = getSelection()?.rangeCount && e.contains(getSelection()!.anchorNode) && !getSelection()!.isCollapsed;
    const w = { n: ++begins, e, occurrence: s.zone.dataset.wbOccurrence!, part: s.part, field: s.field, drawn: text, text, composing: false, ghost: inner ? '' : e.textContent!.trim(), before,
      way: s.way, lines: s.lines, head: inner ? text.slice(0, text.indexOf(inner)) : '', tail: inner ? text.slice(text.indexOf(inner) + inner.length) : '', blank: inner ? '' : text,
      now: { text, from: 0, to: 0 }, past: [], future: [], last: { kind: '', at: 0 }, shared: false, floor: '' };
    const asItIs = !!inner && shown === inner && tidy(e, s.way);
    if (!inner) w.floor = `;min-height:${e.offsetHeight}px`;
    if (!asItIs) print(e, s.way, inner);
    dress(w);
    // Not every element or browser can do this. Then it is a choice like any other.
    if (!e.isContentEditable) { undress(w); return false; }
    writing = w;
    const selected = kept && asItIs && caret(w); // Words dragged over before typing began.
    e.focus({ preventScroll: true });
    if (selected && selected[0] !== selected[1]) put(w, ...selected);
    else {
      const p = point && (document.caretPositionFromPoint?.(point.x, point.y) ?? null), r = point && !p ? document.caretRangeFromPoint?.(point.x, point.y) : null;
      const node = p?.offsetNode ?? r?.startContainer, offset = p?.offset ?? r?.startOffset ?? 0;
      if (node && e.contains(node)) getSelection()!.collapse(node, offset); else put(w, w.head.length + inner.length, w.head.length + inner.length);
    }
    const [from, to] = caret(w) ?? [0, 0]; w.now = { text, from, to };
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

  /** Gives an element the attributes of its twin on the new page. Ours stay. */
  const wear = (e: Element, like: Element) => {
    // Whether a visitor has opened it is theirs, and not the page’s.
    const ours = (name: string) => ['data-wb-mode', 'data-wb-on', 'data-wb-type'].includes(name) || name === 'open' && e.localName === 'details';
    for (const { name } of [...e.attributes]) if (!ours(name) && !like.hasAttribute(name)) e.removeAttribute(name);
    // As nodes: a page may have names that setAttribute refuses.
    for (const a of [...like.attributes]) if (!ours(a.name) && e.getAttribute(a.name) !== a.value) e.setAttributeNode(a.cloneNode() as Attr);
  };
  /** Makes the inside of one element that of another, and leaves alone all that is the same already. */
  const settle = (now: Node, next: Node) => {
    const old = [...now.childNodes], all = [...next.childNodes];
    let from = 0, to = old.length, i = 0, end = all.length;
    while (from < to && i < end && old[from]!.isEqualNode(all[i]!)) { from++; i++; }
    while (to > from && end > i && old[to - 1]!.isEqualNode(all[end - 1]!)) { to--; end--; }
    /** Makes old ones up to `last` into new ones up to `stop`, one kind into the same kind, and puts in or takes out the rest. */
    const turn = (last: number, stop: number) => {
      for (; i < stop; i++) {
        const n = all[i]!; let at = from;
        while (at < last && old[at]!.nodeName !== n.nodeName) at++;
        if (at === last) { now.insertBefore(n, old[from] ?? null); continue; }
        while (from < at) old[from++]!.remove();
        const o = old[from++]!;
        if (o instanceof Element) { wear(o, n as Element); settle(o, n); } else if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue;
      }
      while (from < last) old[from++]!.remove();
    };
    for (const [o, n] of alike(old.slice(from, to), all.slice(i, end)).map(([o, n]) => [o + from, n + i] as const)) { turn(o, n); from++; i++; }
    turn(to, end);
  };
  /** Which of these are the same but for what a visitor opened, in order, as many as there can be. So something put in before them doesn’t turn each into the next. */
  const alike = (old: Node[], all: Node[]): [number, number][] => {
    if (!old.length || !all.length || old.length * all.length > 250_000) return [];
    const words = (n: Node) => n instanceof Element ? n.outerHTML.replace(/(<details(?: [^ =>]+="[^"]*")*?) open=""/g, '$1') : `${n.nodeType} ${n.nodeValue}`, a = old.map(words), b = all.map(words);
    const most = a.map(() => new Uint32Array(b.length + 1)); most.push(new Uint32Array(b.length + 1));
    for (let i = a.length; i--;) for (let j = b.length; j--;) most[i]![j] = a[i] === b[j] ? most[i + 1]![j + 1]! + 1 : Math.max(most[i + 1]![j]!, most[i]![j + 1]!);
    const pairs: [number, number][] = [];
    for (let i = 0, j = 0; i < a.length && j < b.length;) if (a[i] === b[j]) pairs.push([i++, j++]); else if (most[i + 1]![j]! >= most[i]![j + 1]!) i++; else j++;
    return pairs;
  };
  /** `how` is `auto` on the page that is there, where the site may let it glide. A page that has only just come is at its place at once. */
  const land = ({ at, back, step: now }: Land, left: [number, number], how: ScrollBehavior) => {
    seen.set(step, left); step = now;
    const was = back ? seen.get(step) : undefined;
    if (was) return scrollTo({ left: was[0], top: was[1], behavior: 'instant' });
    const to = at ? document.getElementById(at) ?? document.getElementsByName(at)[0] : null;
    if (!to) { if (!at || at === 'top') scrollTo({ left: 0, top: 0, behavior: how }); return; }
    to.scrollIntoView({ behavior: how });
    // Tab goes on from there, as after any link to a part of a page.
    if (to.matches('[tabindex]')) to.focus({ preventScroll: true }); else getSelection()?.collapse(to, 0);
  };

  const redraw = () => {
    if (!latest) return;
    if (pressed && !(writing && pressed instanceof Node && writing.e.contains(pressed))) { due = true; return; } // Replacing what is being pressed would lose the click.
    due = false;
    const m = latest, next = listed(m.html), samePage = page === m.page;
    const styles = () => {
      const old = [...document.querySelectorAll('head [data-wb-site]')], now = [...next.querySelectorAll('head style,head meta[name=color-scheme]')];
      now.forEach(n => n.setAttribute('data-wb-site', ''));
      // The same rules put in again would begin every movement on the page anew.
      if (old.length !== now.length || old.some((n, i) => !n.isEqualNode(now[i]!))) { old.forEach(n => n.remove()); document.head.append(...now); }
      document.title = next.title;
      wear(document.documentElement, next.documentElement); wear(document.body, next.body);
    };
    const [x, y] = [scrollX, scrollY];
    // Which parts a visitor opened isn’t the page’s to say. With as many as before, each is the same one.
    const parts = [...document.querySelectorAll('details')], again = [...next.querySelectorAll('details')];
    if (samePage && parts.length === again.length) again.forEach((d, i) => { d.open = parts[i]!.open; });
    if (writing) { if (!around(next)) return; styles(); paint(); return scrollTo(x, y); }
    const held = document.activeElement?.closest<HTMLElement>('[data-wb-occurrence]')?.dataset.wbOccurrence, part = (document.activeElement as HTMLElement | null)?.dataset.wbPart;
    styles();
    // Whoever only looks at it may have opened, selected or scrolled something, so what can stay does. An editor’s areas are begun anew.
    const to = m.land; delete m.land; // Once, however often this is drawn.
    tag.remove(); hint.remove();
    if (samePage && mode === 'browse') { settle(document.body, next.body); paint(); return to && land(to, [x, y], 'auto'); }
    document.body.replaceChildren(...next.body.childNodes);
    page = m.page;
    paint(); scrollTo({ left: samePage ? x : 0, top: samePage ? y : 0, behavior: 'instant' });
    if (to) land(to, [x, y], 'instant');
    if (held) place(all().find(n => n.dataset.wbOccurrence === held), part)?.focus({ preventScroll: true });
  };

  port.onmessage = e => {
    const m = e.data as ToFrame;
    if (m.type === 'render') {
      if (m.page !== page) { finish(false); pressed = null; }
      placed = ''; // What was said of the last drawing may not have been heard.
      latest = m; generation = m.generation; names = m.names; others = m.others; texts = m.texts;
      long = m.long; m.pictures.forEach(keep);
      if (m.trial !== undefined) ways = new Map(!m.trial ? [] : areas(listed(m.trial)).flatMap(a => [null, ...own(a).map(p => p.dataset.wbPart!)].flatMap((part): [string, Way][] => {
        const s = spot(a, part), way = s && (long.includes(s.field) ? wayOf(s.e, standInLines) : !s.e.childElementCount && s.e.textContent!.trim() === standIn ? PLAIN : null);
        return s && way ? [[key(a, s), way]] : [];
      })));
      redraw();
      send({ type: 'drawn', occurrences: all().map(n => n.dataset.wbOccurrence) });
    } else if (m.type === 'texts') { texts = m.texts; paint(); }
    else if (m.type === 'foot') { footing = m.height; underfoot(); }
    else if (m.type === 'choose') { const zone = mode === 'edit' && all().find(e => e.dataset.wbOccurrence === m.occurrence); if (zone) pick(own(zone).find(p => p.dataset.wbPart === m.part) ?? zone, null); }
    else if (m.type === 'land') land(m.land, [scrollX, scrollY], 'auto');
    else if (m.type === 'text') {
      const w = writing;
      // Typing ended meanwhile, and the page may not have this in it yet.
      if (!w && latest && Object.values(latest.texts).includes(m.text)) return redraw();
      if (!w || w.n !== m.n || w.composing || read(w) !== m.was) return; // Something was typed meanwhile. The admin hears of it and asks again.
      set(w, m); w.now = { text: m.text, from: m.from, to: m.to }; w.past = []; w.future = [];
      tell();
    } else if (m.type === 'shared') {
      if (writing?.n === m.n) { writing.shared = true; writing.past = []; writing.future = []; }
    } else if (m.type === 'stop') { if (writing?.n === m.n) finish(false, m.drop); }
    else if (m.type === 'mode') { mode = m.mode; if (mode !== 'edit') finish(false); paint(); send({ type: 'mode', mode }); }
    else if (m.type === 'select') {
      selection = m; paint();
      const first = chosen()[0];
      if (m.reveal && first) { first.scrollIntoView({ block: 'center' }); const { x, y, width, height } = first.getBoundingClientRect(); send({ type: 'shown', box: [x, y, width, height] }); }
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
    if (!s || !begin(s, point)) { picked = { occurrence: chose.zone.dataset.wbOccurrence!, part: chose.part }; const at = box()!; placed = JSON.stringify(at); send({ type: 'select', ...picked, box: at }); }
    return true;
  };
  const inside = (e: Event) => !!writing && e.target instanceof Node && writing.e.contains(e.target);
  /** Whether a click was on words or a picture, and not on the empty page beside them. One made by a key is on what has the keyboard. */
  const onSomething = ({ target, detail, clientX: x, clientY: y }: MouseEvent) => {
    if (!(target instanceof Element) || !detail || target.closest('img,svg,video,canvas')) return target instanceof Element;
    const range = document.createRange();
    return [...target.childNodes].some(n => n instanceof Text && !!n.data.trim() && (range.selectNodeContents(n), [...range.getClientRects()].some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)));
  };
  addEventListener('click', e => {
    const link = e.target instanceof Element ? e.target.closest('a,area') : null;
    // A part of the page can be opened and closed while editing too, by its heading, unless that is something to choose.
    if (link || mode === 'edit' && !(e.target instanceof Element && e.target.closest('summary') && !at(e.target))) e.preventDefault();
    if (inside(e)) return;
    if (mode === 'edit') { if (!pick(e.target, e.detail ? { x: e.clientX, y: e.clientY } : null) && e.defaultPrevented && onSomething(e)) send({ type: 'nothing', locked: !!(e.target as Element).closest('[data-wb-locked]') }); }
    else if (link?.hasAttribute('href')) send({ type: 'navigate', href: link.getAttribute('href')! }); // One without it leads nowhere.
  }, true);
  addEventListener('auxclick', e => e.preventDefault(), true);
  // A finger has no pointer to stay on something.
  addEventListener('pointerover', e => {
    const on = e.pointerType === 'mouse' && mode === 'edit' ? at(e.target) : null, now = on && { e: on.part === null ? on.zone : (e.target as Element).closest<HTMLElement>('[data-wb-part]')!, occurrence: on.zone.dataset.wbOccurrence!, part: on.part };
    if (now?.e !== over?.e) { over = now; named(); }
  }, true);
  document.documentElement.addEventListener('pointerleave', () => { if (over) { over = null; named(); } });
  addEventListener('submit', e => e.preventDefault(), true);
  // After a tap, the press that ends typing and chooses comes only once the finger is up.
  for (const type of ['pointerdown', 'mousedown'] as const) addEventListener(type, e => { pressed = e.target; }, true);
  // After the click that this press may be.
  const up = () => { setTimeout(() => { pressed = null; if (due) redraw(); }); };
  for (const type of ['pointerup', 'mouseup', 'pointercancel'] as const) addEventListener(type, up, true);
  addEventListener('blur', up);

  addEventListener('input', e => {
    if (!inside(e)) return;
    const w = writing!, kind = (e as InputEvent).inputType;
    if (!w.composing && (!tidy(w.e, w.way) || !textOf(w.e, w.way))) { const text = read(w), [from, to] = caret(w) ?? [text.length, text.length]; set(w, { text, from, to }); }
    change(kind === 'insertText' ? 'type' : kind.startsWith('delete') ? 'erase' : kind);
  }, true);
  addEventListener('compositionstart', e => { if (inside(e)) { writing!.composing = true; tell(); } }, true);
  addEventListener('compositionend', e => { if (inside(e)) { writing!.composing = false; change('compose'); } }, true);
  document.addEventListener('selectionchange', () => {
    const w = writing, at = w && document.activeElement === w.e ? caret(w) : null;
    if (!w || !at || w.composing || read(w) !== w.now.text) return;
    if (at[0] !== w.now.from || at[1] !== w.now.to) { w.now = { ...w.now, from: at[0], to: at[1] }; w.last = { kind: '', at: 0 }; }
    tell();
  });
  addEventListener('beforeinput', e => {
    if (!inside(e)) return;
    if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') { e.preventDefault(); line(false); } // A phone’s keyboard may send no key.
    else if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); turn(e.inputType === 'historyUndo'); }
    else if (e.inputType === 'insertFromDrop') e.preventDefault();
  }, true);
  addEventListener('paste', e => {
    if (!inside(e)) return;
    e.preventDefault();
    const w = writing!, all = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n'), flat = (t: string) => t.replace(/\s*[\n\t\f]+\s*/g, ' ');
    const text = !long.includes(w.field) ? flat(all) : w.lines ? all : w.way.sep ? all.split(/\n{2,}/).map(flat).join(w.way.sep) : flat(all);
    if (text) insert(text, 'paste');
  }, true);
  for (const type of ['dragstart', 'dragover', 'drop'] as const) addEventListener(type, e => { if (inside(e) || type !== 'dragstart') e.preventDefault(); }, true);
  // Another window or the admin taking the keyboard isn’t the end. The admin says so when it is.
  addEventListener('blur', e => { if (inside(e) && document.hasFocus()) finish(false); }, true);

  addEventListener('keydown', e => {
    if (inside(e)) {
      if (e.isComposing || writing!.composing || e.keyCode === 229) return; // The key that ends a composed character isn’t for us either.
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat || long.includes(writing!.field)) line(e.shiftKey); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(true); }
      else if ((e.ctrlKey || e.metaKey) && !e.altKey && ['z', 'y'].includes(e.key.toLowerCase())) { e.preventDefault(); turn(e.key.toLowerCase() === 'z' && !e.shiftKey); }
      else if (e.key === 'Tab') finish(true); // The browser then moves on from this area.
      return;
    }
    const typing = e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable]');
    if (e.key === 'Enter' && mode === 'edit' && (e.repeat || pick(e.target, null))) e.preventDefault();
    else if (e.key === 'Escape') send({ type: 'key', key: 'Escape' });
    else if (e.key.toLowerCase() === 'p' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) send({ type: 'key', key: 'p' });
    else if (e.key === '[' && !typing && !e.repeat && (!e.ctrlKey && !e.metaKey || e.getModifierState('AltGraph')) && !e.isComposing) send({ type: 'key', key: '[' });
  }, true);
  addEventListener('resize', () => {
    const first = front(), r = first?.getBoundingClientRect();
    // What is being typed only has to stay in sight, as when a phone’s keyboard comes up.
    if (r && (r.top < 0 || r.bottom > innerHeight)) first!.scrollIntoView({ block: writing ? 'nearest' : 'center' });
    paint();
  });
  addEventListener('load', paint, true); addEventListener('scroll', placing, true);
  parent.postMessage({ session, generation, type: 'ready' }, '*', [theirs]);
}

/** What can be changed is outlined all the while someone edits, in a blue that has a contrast of 3 to 1 on white and on black. An outline takes no room. */
const marks = `#wb-tag,#wb-hint{position:absolute;box-sizing:border-box;max-width:100%;overflow:hidden;text-overflow:ellipsis;z-index:2147483647;padding:2px 7px;background:#214c91;color:#fff;font:13px/18px system-ui,sans-serif;pointer-events:none;white-space:nowrap}
[data-wb-mode=edit] [data-wb-occurrence]{cursor:pointer}[data-wb-mode=edit] [data-wb-type],[data-wb-mode=edit] [data-wb-ghost]{cursor:text}[data-wb-ghost]:empty::before{content:attr(data-wb-ghost);opacity:.55}
[data-wb-mode=edit] [data-wb-occurrence]{outline:1px dashed #3b78d8;outline-offset:3px}[data-wb-mode=edit] [data-wb-occurrence]:hover{outline:2px solid #3b78d8}
[data-wb-mode=edit] [data-wb-occurrence]:focus-visible,[data-wb-mode=edit] [data-wb-part]:focus-visible{outline:3px solid #214c91;outline-offset:3px;box-shadow:0 0 0 3px #fff}
[data-wb-mode=edit] [data-wb-on]{outline:2px solid #214c91;outline-offset:3px;box-shadow:0 0 0 3px #fff,0 0 0 6px #fff}[data-wb-mode=edit] [data-wb-part][data-wb-on]:not(:focus-visible){outline:0;box-shadow:0 3px 0 #214c91}`;

// Some bundlers wrap named functions in a `__name` helper, which would not exist inside the frame.
/** An empty page that waits for renders. The site’s own scripts never run in it and it can’t load anything remote. Its document never listens for window messages. */
export function frameDocument(session: string): string {
  if (!/^[\w-]+$/.test(session)) throw new TypeError('Unexpected session format');
  const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; script-src 'nonce-${session}'; form-action 'none'; base-uri 'none'`;
  return `<!doctype html><html lang="en" data-wb-mode="edit"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta http-equiv="x-dns-prefetch-control" content="off">`
    + `<style>${marks}</style></head><body><script nonce="${session}">var __name=f=>f;(${bridge.toString()})(${JSON.stringify(session)},${JSON.stringify(STAND_IN)},${JSON.stringify(STAND_IN_LINES)})</script></body></html>`;
}
