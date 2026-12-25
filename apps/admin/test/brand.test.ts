import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { BRAND_AT } from '../src/brand/at.ts';
import { BRAND_HEAD, brandFile } from '../src/brand/files.ts';
import { BRAND_ICONS } from '../src/brand/icons.ts';

const at = (path: string) => new URL(`../${path}`, import.meta.url), read = (path: string) => readFileSync(at(path), 'utf8');

test('the brand’s drawings are as its package has them', () => {
  const files = ['crew', 'marks', 'scenes', 'site', 'spots'].flatMap(dir => readdirSync(at(`src/brand/${dir}/`)).sort().map(f => `${dir}/${f}`)), sum = createHash('sha256').update(JSON.stringify(BRAND_ICONS));
  for (const f of files) sum.update(f).update(readFileSync(at(`src/brand/${f}`)));
  // Changed by tools/take-brand.mjs alone, with a new version of the package. `src/brand/NOTICE.md` says which version this is.
  assert.equal(sum.digest('hex'), '66284a6ae81a9af63c26beb3234be3364f51ea5d205eedea88a89ee57d71a371');
  for (const f of files.filter(f => f.endsWith('.svg'))) assert.doesNotMatch(read(`src/brand/${f}`), /<script|<metadata|<style|href=|url\(|\son\w+=/i, f);
});

test('the server has everything that a page asks for from here, and nothing else in the folder', () => {
  const app = JSON.parse(Buffer.from(brandFile(`${BRAND_AT}site.webmanifest`)!.bytes).toString());
  const asked = [...[...BRAND_HEAD.matchAll(/href="([^"]*)"/g)].map(m => m[1]!), ...app.icons.map((i: { src: string }) => BRAND_AT + i.src), ...[...read('src/ui/brand.tsx').matchAll(/marks\/[\w-]+\.svg/g)].map(m => BRAND_AT + m[0])];
  assert.equal(asked.length, 10); for (const path of asked) assert.ok(brandFile(path)?.bytes.length, path);
  for (const path of ['', 'NOTICE.md', 'icons.ts', 'files.ts', 'marks/', 'marks/../icons.ts', '../ui/icons.tsx']) assert.equal(brandFile(BRAND_AT + path), undefined, path);
});
