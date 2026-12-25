// STAND-IN FOR A BROWSER’S PAGE. The least of a document that React needs to keep the admin’s screens, for tests of what is on them and when it comes. It lays nothing out, so
// where something is on screen, and whether it moves, is for a real browser. A frame that shows a page takes what it is sent, as the real one does, and keeps it to be looked at.

/** What a frame was given to draw. */
export interface Drawn { page: string; html: string; pictures: [string, string][] }
type Listener = (e: any) => void;
export class Node {
  childNodes: Node[] = []; parentNode: Node | null = null; nodeType = 1; ownerDocument: any; attrs: { [name: string]: string } = {}; style: any = { setProperty() {} }; data = ''; nodeName = ''; namespaceURI = 'http://www.w3.org/1999/xhtml'; dataset = {};
  value = ''; clientWidth = 1200; clientHeight = 800; offsetWidth = 1200; offsetHeight = 800; scrollTop = 0; scrollLeft = 0; contentWindow: object | undefined; sent: Drawn[] = [];
  get firstChild(): Node | null { return this.childNodes[0] ?? null; } get lastChild(): Node | null { return this.childNodes.at(-1) ?? null; } get nextSibling(): Node | null { const all = this.parentNode?.childNodes; return all?.[all.indexOf(this) + 1] ?? null; }
  get tagName() { return this.nodeName; } get localName() { return this.nodeName.toLowerCase(); } get nodeValue() { return this.data; } set nodeValue(v) { this.data = v; } get options() { return this.all().filter(e => e.nodeName === 'OPTION'); }
  appendChild(c: Node) { return this.insertBefore(c, null); }
  insertBefore(c: Node, b: Node | null) { c.parentNode?.removeChild(c); const at = b ? this.childNodes.indexOf(b) : -1; this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, c); c.parentNode = this; return c; }
  removeChild(c: Node) { this.childNodes.splice(this.childNodes.indexOf(c), 1); c.parentNode = null; return c; }
  setAttribute(name: string, v: unknown) { this.attrs[name] = String(v); if (name.toLowerCase() === 'srcdoc') begin(this, String(v)); }
  removeAttribute(name: string) { delete this.attrs[name]; } getAttribute(name: string) { return this.attrs[name] ?? null; } hasAttribute(name: string) { return name in this.attrs; }
  addEventListener() {} removeEventListener() {} focus() {} blur() {} scrollIntoView() {} showModal() {} close() {} showPopover() {} hidePopover() {} querySelector() { return null; } querySelectorAll() { return []; } contains() { return false; } closest() { return null; } matches() { return false; }
  getBoundingClientRect() { return { left: 0, right: 0, top: 0, bottom: 0, x: 0, y: 0, width: 0, height: 0 }; } get isConnected() { return true; }
  get textContent(): string { return this.nodeType === 3 ? this.data : this.childNodes.map(c => c.textContent).join(''); } set textContent(v: string) { this.childNodes = []; if (v) this.appendChild(text(v)); }
  all(): Node[] { return [this, ...this.childNodes.flatMap(c => c.all())]; }
  /** The first with this name, or with this attribute. */
  find(name: string, attr?: string, v?: string): Node | undefined { return this.all().find(e => (!name || e.localName === name) && (attr === undefined || (v === undefined ? attr in e.attrs : e.attrs[attr] === v))); }
}
const text = (data: string) => { const e = new Node(); e.nodeType = 3; e.data = data; e.ownerDocument = document_; return e; };
const document_: any = { nodeType: 9, addEventListener() {}, removeEventListener() {}, activeElement: null, defaultView: globalThis, visibilityState: 'visible', title: '', createElement(name: string) { const e = new Node(); e.nodeName = name.toUpperCase(); e.ownerDocument = document_; if (name === 'iframe') e.contentWindow = {}; return e; },
  createElementNS: (_: string, name: string) => document_.createElement(name), createTextNode: text, createComment: () => text(''), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
document_.documentElement = document_.createElement('html'); document_.body = document_.createElement('body');
const listeners = new Map<string, Set<Listener>>(), of = (type: string) => { const all = listeners.get(type) ?? new Set(); listeners.set(type, all); return all; }, tell = (type: string, e: object) => { for (const l of [...of(type)]) l(e); };
/** The frame’s own program: it says that it is there, and then marks each page it is given as drawn. */
function begin(frame: Node, html: string) {
  const session = /nonce-([\w-]+)/.exec(html)![1], { port1, port2 } = new MessageChannel(), say = (m: object) => tell('message', { source: frame.contentWindow, data: { session, ...m }, ports: [] });
  port1.onmessage = ({ data: m }) => { if (m.type !== 'render') return; frame.sent.push({ page: m.page, html: m.html, pictures: m.pictures }); say({ generation: m.generation, type: 'drawn', occurrences: Object.keys(m.names) }); };
  setTimeout(() => tell('message', { source: frame.contentWindow, data: { session, generation: 0, type: 'ready' }, ports: [port2] }), 2);
}
class Never {} const kept = new Map<string, string>(), storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); }, get length() { return kept.size; }, key: (n: number) => [...kept.keys()][n] ?? null };
let hash = '';
Object.assign(globalThis, { window: globalThis, document: document_, HTMLElement: Never, HTMLIFrameElement: Never, Element: Never, location: { get hash() { return hash; }, set hash(v: string) { hash = v; tell('hashchange', {}); }, href: 'http://none.test/' }, requestAnimationFrame: (f: () => void) => setTimeout(f, 1), cancelAnimationFrame: clearTimeout,
  ResizeObserver: class { observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} }, addEventListener: (type: string, l: Listener) => of(type).add(l), removeEventListener: (type: string, l: Listener) => of(type).delete(l), matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), localStorage: storage, sessionStorage: storage,
  history: { state: null, replaceState(state: unknown, _: string, to?: string) { this.state = state as null; if (to?.startsWith('#')) hash = to; } }, getSelection: () => null, DOMParser: class { parseFromString() { return { title: '' }; } } });
/** Somewhere to draw. */
export const root = (): Node & Element => document_.createElement('div');
/** Everything that any frame in here was given to draw, in its order. */
export const shownIn = (e: Node): Drawn[] => e.all().flatMap(x => x.sent);
export const pause = (ms = 15) => new Promise<void>(ok => setTimeout(ok, ms));
