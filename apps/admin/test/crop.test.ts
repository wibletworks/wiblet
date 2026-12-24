import { test } from 'node:test';
import assert from 'node:assert/strict';
import { served } from '../example/fixture.ts';
import { renderSite } from '../example/site.ts';

test('a crop frames the picture in one exhibition, the same for visitors as in the preview, and no other use of it', () => {
  const same = { ...served.banks!, cover: { ...(served.tides!.cover as object) } }, crop = { x: 30, y: 0, zoom: 150 };
  const draw = (path: string, cover: object, purpose: 'preview' | 'public' = 'public') => renderSite(path, { tides: { ...served.tides!, cover: { ...(served.tides!.cover as object), ...cover } }, banks: same }, purpose).html;
  const style = 'style="object-position:30% 0%;transform:scale(1.5);transform-origin:30% 0%"';
  for (const path of ['/exhibitions/tides', '/exhibitions']) {
    const page = draw(path, { crop });
    assert.equal(page.split(style).length, 2, path); assert.equal(page.split('class="frame"').length, 2, path);
    const preview = draw(path, { crop }, 'preview');
    assert.equal(preview.replaceAll(/ data-wb-(occurrence|part)="[^"]*"/g, ''), page);
    assert.match(preview, /<span class="frame" data-wb-occurrence="(card-)?cover:tides"><img style=/, 'the frame is what can be chosen');
  }
  assert.equal(draw('/exhibitions/banks', { crop }), draw('/exhibitions/banks', {}), 'the other exhibition’s page doesn’t change by a byte');
  const card = (html: string) => html.slice(html.indexOf('href="/exhibitions/banks"'));
  assert.equal(card(draw('/exhibitions', { crop })), card(draw('/exhibitions', {})));
  // A draft whose field isn’t checked could hold anything. It is never printed, and the whole picture shows.
  for (const bad of [null, {}, { x: 30, y: 0 }, { ...crop, zoom: 99 }, { ...crop, x: 101 }, { ...crop, y: 0.5 }, { ...crop, x: '0%;background:url(//example.test/x)' }]) assert.equal(draw('/exhibitions/tides', { crop: bad }), draw('/exhibitions/tides', {}), JSON.stringify(bad));
});
