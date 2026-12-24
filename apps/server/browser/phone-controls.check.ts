import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { lookWith, type Get, type Look } from '../../../tools/phone-controls/phone-controls.mts';

// What the example runner finds in Chromium, on pages made up here. It needs no database and no server.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, look: Look;
before(async () => { browser = await chromium.launch(); look = lookWith(browser); });
after(async () => { await browser?.close(); });

const PAGE = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>x</title><style>body{margin:0;font:16px/1.4 sans-serif}</style></head><body>${body}</body></html>`;
const site = (pages: { [path: string]: string }): Get => async path => path === '/p.svg' ? { type: 'image/svg+xml', bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="50"/>') } : pages[path] === undefined ? null : { type: 'text/html; charset=utf-8', bytes: Buffer.from(PAGE(pages[path])) };
const found = async (body: string) => (await look(['/a'], site({ '/a': body }))).map(f => f.what);

test('a control that is cut off is named, with the side', { timeout: 60_000 }, async () => {
  for (const [html, says] of [
    ['<button style="margin-left:340px;width:120px">Book</button>', '“Book” is cut off on the right'],
    ['<button style="margin-left:-40px;width:120px">Back</button>', '“Back” is cut off on the left'],
    ['<div style="width:200px;overflow:hidden"><a href="/b" style="display:block;width:320px">Plan a visit</a></div>', '“Plan a visit” is cut off on the right'],
    ['<div style="height:20px;overflow:hidden"><button style="height:60px;width:90px">Send</button></div>', '“Send” is cut off on the bottom'],
    ['<button style="width:60px;overflow:hidden;white-space:nowrap;text-align:left">Tell me when it opens</button>', '“Tell me when it opens” is cut off on the right'],
    ['<a href="/b" style="display:block;width:300px;white-space:nowrap">A link with far more words than any phone is ever going to be wide enough for</a>', '“A link with far more words than any phone is ever going to be wide enough for” is cut off on the right'],
    ['<input aria-label="Email" style="width:500px">', '“Email” is cut off on the right'],
  ] as const) assert.deepEqual(await found(html), [says], html);
});

test('what fits, can be moved into sight or is hidden on purpose is no fault', { timeout: 60_000 }, async () => {
  for (const html of [
    '<button>Book</button><p style="width:900px">Wide words are not a control</p>',
    '<a href="/b"><span style="display:block;width:200px;overflow:hidden"><img src="/p.svg" alt="x" style="transform:scale(2)"></span>Tides</a>',
    '<div style="overflow-x:auto;width:300px"><div style="width:900px"><a href="/b" style="margin-left:700px">Later</a></div></div>',
    '<a href="#main" style="position:absolute;left:-9999px">Skip to the words</a>', '<a href="#main" style="position:absolute;width:1px;height:1px;overflow:hidden">Skip</a>',
    '<details><summary>More</summary><button style="width:900px">Inside</button></details>', '<button style="display:none;width:900px">No</button>', '<button style="visibility:hidden;width:900px">No</button>',
    '<div style="height:0;overflow:hidden"><button style="width:90px">In a closed menu</button></div>',
    '<button style="width:120px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Words that end in three dots</button>',
    '<p>Words, and <a href="/b">a link that goes on over the end of one line and further, as links do</a>.</p>',
  ]) assert.deepEqual(await found(html), [], html);
});

test('each page is named, nothing leaves this computer, and one that can’t be had is an error', { timeout: 60_000 }, async () => {
  const wide = '<button style="width:900px">Book</button><img src="http://127.0.0.1:9/x.png">', asked: string[] = [], pages = site({ '/a': '<button>Book</button>', '/b': wide });
  assert.deepEqual(await look(['/a', '/b'], path => { asked.push(path); return pages(path); }), [{ path: '/b', what: '“Book” is cut off on the right' }]);
  assert.deepEqual(asked.filter(p => p !== '/favicon.ico'), ['/a', '/b']);
  await assert.rejects(look(['/gone'], pages), /\/gone didn’t open/);
  await assert.rejects(look(['/a'], async () => { throw new Error('it doesn’t wait any more'); }), /doesn’t wait any more/);
});
