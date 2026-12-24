import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { PAGE } from '../../apps/site/src/serve.ts';

// Opens each page that a copy would change as a phone does, and tells Wiblet of a control that is cut off. README.md says how to run it.

/** The one check it answers for, and its version. Raise that whenever it would judge a page differently. */
export const CHECK = 'phone-controls', VERSION = '1';
export const WIDTH = 390, HEIGHT = 844;
const SITE = 'http://copy.invalid'; // Every request to it is answered here, so nothing asks the network.

interface Copy { candidateId: string; digest: string; stage: string; terms: number; version: string; failed: boolean; pages: string[] }
export interface Fault { path: string; what: string }
/** A page or picture of the copy, or null if it has none there. */
export type Get = (path: string) => Promise<{ type: string; bytes: Buffer } | null>;
/** Looks at these pages. It throws when it can’t, which is never the same as finding something. */
export type Look = (paths: string[], get: Get) => Promise<Fault[]>;

/** The three questions a runner may ask. One that got no answer is sent again as it was, because the same report twice is one. */
export function desk(server: string, token: string, pause = 5000) {
  return async (name: 'waiting' | 'file' | 'report', body: object): Promise<{ status: number; json: any }> => {
    for (let tries = 1; ; tries++) {
      const r = await fetch(new URL(`/api/runner/${name}`, server), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) }).catch(() => null);
      if (r?.status === 401) throw new Error('Wiblet doesn’t take this token. Was the runner removed?');
      if (r && r.status < 500 && r.status !== 429) return { status: r.status, json: await r.json() };
      if (tries === 15) throw new Error(r ? `Wiblet answered ${r.status}.` : 'Wiblet doesn’t answer.');
      await wait(pause);
    }
  };
}

/** Looks once at every copy that waits, and says what it did. One that failed before is looked at again only with `again`. */
export async function round(ask: ReturnType<typeof desk>, look: Look, tell: (line: string) => void, again = false): Promise<void> {
  const { status, json } = await ask('waiting', {});
  if (status !== 200) throw new Error(`Wiblet answered ${status}. Give the address that it says it runs at, with 127.0.0.1 and not localhost.`);
  if (json.check !== CHECK) throw new Error(`This token is for the check ${json.check}, and this program is ${CHECK}.`);
  for (const c of json.copies as Copy[]) {
    if (c.failed && !again) continue;
    if (c.version !== VERSION) { tell(`${c.candidateId}: ${c.stage} needs version ${c.version} of this check, and this is version ${VERSION}. Not looked at.`); continue; }
    const had = new Map<string, ReturnType<Get>>();
    const get: Get = path => { if (!had.has(path)) had.set(path, ask('file', { candidateId: c.candidateId, path }).then(({ status, json }) => {
      if (status === 404) return null;
      if (status !== 200) throw new Error('it doesn’t wait any more');
      return { type: json.type, bytes: Buffer.from(json.data, 'base64') };
    })); return had.get(path)!; };
    let found: Fault[];
    try { found = await look(c.pages, get); } catch (error) { tell(`${c.candidateId}: couldn’t be looked at, so nothing is reported. ${String((error as Error).message).split('\n')[0]}`); continue; }
    const { status } = await ask('report', { candidateId: c.candidateId, digest: c.digest, terms: c.terms, version: VERSION, passed: !found.length, found: found.slice(0, 50).map(({ path, what }) => ({ path, what: what.replace(/[\p{C}\p{Z}]+/gu, ' ').trim().slice(0, 300) })) });
    tell(status < 300 ? `${c.candidateId}: ${found.length ? `failed. ${found.map(f => `${f.path}: ${f.what}`).join('. ')}` : `passed, ${c.pages.length} pages`}` : `${c.candidateId}: not reported, because it or the rules changed meanwhile.`);
  }
}

/** Runs in the page. What of its controls can be seen only in part, or lies off the side. */
export function cutOff(): string[] {
  const { document: d, getComputedStyle: style, NodeFilter: { SHOW_TEXT } } = globalThis as any, out: string[] = [], root = d.documentElement, EDGE = 1.5;
  const rect = (r: any) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }), hides = (v: string) => v === 'hidden' || v === 'clip', scrolls = (v: string) => v === 'auto' || v === 'scroll';
  for (const c of d.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link]')) {
    const s = style(c); let box = rect(c.getBoundingClientRect());
    // A link for the keyboard may wait out of sight on purpose.
    if (box.right - box.left <= 1 || box.bottom - box.top <= 1 || box.right <= 0 || !c.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || s.clipPath !== 'none') continue;
    const sides = new Set<string>(), against = (b: typeof box, x: boolean, y: boolean) => {
      if (x && box.left < b.left - EDGE) sides.add('left'); if (x && box.right > b.right + EDGE) sides.add('right');
      if (y && box.top < b.top - EDGE) sides.add('top'); if (y && box.bottom > b.bottom + EDGE) sides.add('bottom');
    };
    // Its words can be wider than the control itself.
    if (s.textOverflow !== 'ellipsis' && !/^(?:INPUT|SELECT|TEXTAREA)$/.test(c.tagName)) for (const walk = d.createTreeWalker(c, SHOW_TEXT); walk.nextNode();) {
      const at = walk.currentNode, holder = at.parentElement.getBoundingClientRect(), range = d.createRange(); range.selectNodeContents(at);
      if (!at.data.trim() || holder.width <= 1 || holder.height <= 1) continue; // Only for a screen reader.
      for (const r of range.getClientRects()) if (hides(s.overflowX)) { if (r.right > box.right + EDGE) sides.add('right'); if (r.left < box.left - EDGE) sides.add('left'); } else box = { ...box, left: Math.min(box.left, r.left), right: Math.max(box.right, r.right) };
    }
    let gone = false, position = s.position;
    for (let a = c.parentElement; a && a !== d.body && a !== root && position !== 'fixed' && !gone; a = a.parentElement) {
      const o = style(a);
      if (position === 'absolute' && o.position === 'static' && o.transform === 'none') continue; // It isn’t what holds it.
      position = o.position;
      const r = a.getBoundingClientRect(), b = { left: r.left + a.clientLeft, right: r.left + a.clientLeft + a.clientWidth, top: r.top + a.clientTop, bottom: r.top + a.clientTop + a.clientHeight };
      if (hides(o.overflowX) || hides(o.overflowY)) {
        // Wholly out of sight can be a closed menu, so nobody can say.
        gone = hides(o.overflowX) && (box.left >= b.right || box.right <= b.left) || hides(o.overflowY) && (box.top >= b.bottom || box.bottom <= b.top);
        if (!gone) against(b, hides(o.overflowX), hides(o.overflowY));
      }
      if (scrolls(o.overflowX)) box = { ...box, left: b.left, right: b.right }; // It can be moved into sight.
      if (scrolls(o.overflowY)) box = { ...box, top: b.top, bottom: b.bottom };
    }
    const shut = [root, d.body].some(e => hides(style(e).overflowX));
    if (gone || shut && box.left >= root.clientWidth) continue;
    against({ left: 0, right: root.clientWidth, top: -Infinity, bottom: Infinity }, true, false);
    const name = (c.getAttribute('aria-label') || c.innerText || c.value || c.placeholder || c.querySelector('img')?.alt || c.tagName.toLowerCase()).trim().replace(/\s+/g, ' ').slice(0, 80);
    if (sides.size) out.push(`“${name}” is cut off on the ${[...sides].join(' and ')}`);
  }
  return [...new Set(out)];
}

/** With the operator’s own browser. The pages come under the rules the real site gives them. */
export const lookWith = (browser: any): Look => async (paths, get) => {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, serviceWorkers: 'block' }), found: Fault[] = [];
  try {
    let broken: unknown;
    await context.route('**/*', async (r: any) => {
      const url = new URL(r.request().url());
      const got = url.origin === SITE ? await get(url.pathname).catch(error => { broken = error; return null; }) : null;
      await (got ? r.fulfill({ status: 200, headers: { ...PAGE, 'content-type': got.type }, body: got.bytes }) : url.origin === SITE && !broken ? r.fulfill({ status: 404, contentType: 'text/plain', body: 'Not there.' }) : r.abort());
    });
    const page = await context.newPage();
    for (const path of paths) {
      const answer = await page.goto(SITE + path, { waitUntil: 'load', timeout: 30_000 }).catch((error: unknown) => { throw broken ?? error; });
      if (broken) throw broken;
      if (answer?.status() !== 200) throw new Error(`${path} didn’t open.`);
      for (const what of await page.evaluate(cutOff) as string[]) found.push({ path, what });
    }
    return found;
  } finally { await context.close(); }
};

if (import.meta.main) {
  const words = process.argv.slice(2), { WIBLET_URL = 'http://127.0.0.1:4320', WIBLET_RUNNER_TOKEN: token, WIBLET_PLAYWRIGHT: from } = process.env;
  if (!token || !from || words.some(w => w !== 'once' && w !== 'again')) { console.error('Set WIBLET_RUNNER_TOKEN to the token from wiblet runner phone-controls, and WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules. Then say once, again, both or nothing.'); process.exit(1); }
  const { chromium } = createRequire(join(from, 'package.json'))('playwright'), browser = await chromium.launch(), ask = desk(WIBLET_URL, token);
  try {
    for (;;) {
      await round(ask, lookWith(browser), line => console.log(line), words.includes('again'));
      if (words.includes('once') || words.includes('again')) break; // Again and again would only repeat itself.
      await wait(10_000);
    }
  } catch (error) { console.error((error as Error).message); process.exitCode = 1; } finally { await browser.close(); }
}
