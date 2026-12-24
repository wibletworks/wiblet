import type { Page } from './open.ts';

// In the page’s own words: a function written here would arrive with this file’s helpers missing.
const WATCH = `{
  const name = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e ? e.localName + '.' + e.className + ' “' + (e.textContent || '').slice(0, 30) + '”' : 'something gone'; };
  const at = r => Math.round(r.x) + ',' + Math.round(r.y) + ' ' + Math.round(r.width) + '×' + Math.round(r.height);
  window.wbMoved = [];
  window.wbTake = list => { for (const entry of list) for (const s of entry.sources) if (at(s.previousRect) !== at(s.currentRect)) window.wbMoved.push(name(s.node) + ': ' + at(s.previousRect) + ' to ' + at(s.currentRect)); };
  window.wbWatch = new PerformanceObserver(l => window.wbTake(l.getEntries()));
  window.wbWatch.observe({ type: 'layout-shift' });
}`;

/**
 * What moved on screen while `act` ran, and in the moment after it, as Chromium saw it. Empty when nothing did.
 * Only what was there both before and after counts, and scrolling doesn’t. Nor do new words in a place that stayed. A move of less than 3px isn’t seen.
 */
export async function moved(page: Page, act: () => Promise<unknown>): Promise<string[]> {
  // What changed just before is drawn first, so that it isn’t counted.
  await page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50))))');
  await page.evaluate(WATCH);
  await act();
  await page.waitForTimeout(300);
  return page.evaluate('window.wbTake(window.wbWatch.takeRecords()), window.wbWatch.disconnect(), window.wbMoved');
}
