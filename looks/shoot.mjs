// Pictures for looking at, printed to the log because nothing else leaves the runner. A trial branch only.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(join(process.env.WIBLET_PLAYWRIGHT, 'package.json'))('playwright');
const b = await chromium.launch();
const say = (name, buf) => { const t = buf.toString('base64'); console.log(`@@ ${name} ${t.length}`); for (let i = 0; i < t.length; i += 4000) console.log(`@@+${t.slice(i, i + 4000)}`); console.log('@@ end'); };
const jobs = (await import('./jobs.mjs')).default;
for (const j of jobs) {
  const c = await b.newContext({ viewport: { width: j.w, height: j.h }, colorScheme: j.dark ? 'dark' : 'light', deviceScaleFactor: j.x ?? 1 });
  const p = await c.newPage(); p.on('pageerror', e => console.log('PAGE ERROR', j.name, e.message));
  await p.goto(pathToFileURL(join(import.meta.dirname, j.file)).href); await p.waitForTimeout(300);
  if (j.each) { const all = await p.$$(j.each); for (const [n, e] of all.entries()) say(`${j.name}-${n}`, await e.screenshot({ type: 'jpeg', quality: 82 })); }
  else say(j.name, await p.screenshot({ type: 'jpeg', quality: 80, fullPage: !!j.full }));
  console.log('wide', j.name, await p.evaluate(() => document.documentElement.scrollWidth), j.w);
  await c.close();
}
await b.close();
