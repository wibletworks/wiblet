import { test } from 'node:test';
import assert from 'node:assert/strict';
import { served } from '../example/fixture.ts';
import { pages, renderSite } from '../example/site.ts';

const everyPage = pages.map(p => p.path);

test('the public page carries no trace of the editor’s mapping', () => {
  for (const path of everyPage) {
    const { html } = renderSite(path, served, 'public');
    assert.doesNotMatch(html, /data-wb|<script/i, path);
  }
});

test('the preview is the public page plus marks', () => {
  for (const path of everyPage) {
    const marked = renderSite(path, served, 'preview').html;
    assert.equal(marked.replaceAll(/ data-wb-(occurrence|part)="[^"]*"/g, ''), renderSite(path, served, 'public').html);
  }
});

test('a date range keeps its field IDs when the template prints it in another order', () => {
  const parts = (path: string) => {
    const page = renderSite(path, served, 'preview');
    const dates = page.occurrences.find(o => o.recordId === 'tides' && o.fieldIds.includes('opens'))!;
    const markup = page.html.slice(page.html.indexOf(`data-wb-occurrence="${dates.id}"`));
    return [...markup.matchAll(/data-wb-part="(\w+)"[^>]*>([^<]*)/g)].slice(0, 2).map(m => [m[1], m[2]]);
  };
  assert.deepEqual(parts('/exhibitions/tides'), [['opens', '5 February'], ['closes', '4 April 2027']]);
  assert.deepEqual(parts('/exhibitions'), [['closes', '4 April 2027'], ['opens', '5 February']]);
});

test('two records with the same printed date have separate occurrences', () => {
  const { occurrences } = renderSite('/exhibitions', served, 'preview');
  const dates = occurrences.filter(o => o.fieldIds.includes('opens'));
  assert.deepEqual(dates.map(o => o.recordId), ['tides', 'banks']);
  assert.equal(new Set(occurrences.map(o => o.id)).size, occurrences.length);
});

test('field text cannot become markup', () => {
  const { html } = renderSite('/exhibitions/tides', { ...served, tides: { ...served.tides!, title: '<img src=x onerror=alert(1)>"' } }, 'preview');
  assert.doesNotMatch(html, /<img src=x/);
});
