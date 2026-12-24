import { test } from 'node:test';
import assert from 'node:assert/strict';
import { served } from '../example/fixture.ts';
import { renderSite } from '../example/site.ts';
import { comparisonNote, cropOf, showValue } from '../src/values.ts';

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

test('two covers that differ only in framing read differently, and say so when they can’t', () => {
  const field = { id: 'cover', label: 'Cover image', type: 'image' as const, options: [{ value: 'sea', label: 'sea.svg', src: 'data:,' }] };
  const cover = (crop?: object) => ({ asset: 'sea', alt: 'Water.', ...(crop ? { crop } : {}) }) as { [k: string]: string };
  const crop = { x: 30, y: 0, zoom: 150 }, mine = cover(crop), note = (theirs: object) => comparisonNote(field, { mine, theirs: theirs as {}, by: 'Kit', kept: true });
  assert.equal(showValue(field, cover()), 'sea.svg, described as “Water.”', 'a cover nobody framed reads as it did');
  assert.equal(showValue(field, mine), 'sea.svg, described as “Water.”, framed 30% across and 0% down at 150% zoom');
  for (const theirs of [cover(), cover({ ...crop, x: 31 }), cover({ ...crop, y: 1 }), cover({ ...crop, zoom: 151 })]) {
    assert.notEqual(showValue(field, theirs), showValue(field, mine)); assert.equal(note(theirs), null);
  }
  // Framing we can’t read is named as such, and two of those are never passed off as a choice between them.
  const odd = [cover({ ...crop, zoom: 0 }), cover({ x: 'left' })];
  for (const o of odd) { assert.equal(cropOf((o as { crop?: {} }).crop), null); assert.match(showValue(field, o), /, framed in a way we can’t show$/); }
  assert.match(comparisonNote(field, { mine: odd[0], theirs: odd[1], by: 'Kit', kept: true })!.text, /Nothing here tells yours and Kit’s apart/);
});
