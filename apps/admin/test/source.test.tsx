import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Door } from '../connected/door.tsx';
import { SourceCode, sourceIn } from '../connected/source.tsx';

const own = 'https://github.com/wibletworks/wiblet';
const markup = (source: Parameters<typeof SourceCode>[0]['source']) => renderToStaticMarkup(<SourceCode source={source} />);
/** What the page the server sends has in its head. */
const head = (content: string, is: string, version = '') => ({ querySelector: (what: string) => what === 'meta[name="wiblet-source"]' ? { content, dataset: { is, version } } : null }) as unknown as Document;

test('it leads to the source and the licence, each in a tab of its own', () => {
  const said = markup({ is: 'version', address: `${own}/tree/abc`, version: 'abc1234' });
  assert.match(said, new RegExp(`<a [^>]*href="${own}/tree/abc"[^>]*>Source code</a>`));
  assert.match(said, /<a [^>]*href="https:\/\/www\.gnu\.org\/licenses\/agpl-3\.0\.html"[^>]*>AGPL-3\.0 licence<\/a>/);
  assert.equal(said.match(/target="_blank" rel="noreferrer"/g)?.length, 2);
});

test('it says a match only where the version is known', () => {
  assert.match(markup({ is: 'version', address: own, version: 'abc1234' }), /Version abc1234/);
  assert.match(markup({ is: 'unknown', address: own }), /Wiblet’s own\. This copy may differ\./);
  const given = markup({ is: 'given', address: 'https://code.example.test/' });
  assert.match(given, /Given by whoever runs this copy\./); assert.doesNotMatch(given, /Version|differ/);
});

test('it is read from the page itself, so it is there when the server no longer answers', () => {
  assert.deepEqual(sourceIn(head('https://code.example.test/', 'given')), { is: 'given', address: 'https://code.example.test/' });
  assert.deepEqual(sourceIn(head(`${own}/tree/abc`, 'version', 'abc1234')), { is: 'version', address: `${own}/tree/abc`, version: 'abc1234' });
  for (const nothing of [undefined, head('', 'given'), head('javascript:alert(1)', 'given'), head(`${own}/tree/abc`, 'version'), head('https://code.example.test/', 'else')]) assert.deepEqual(sourceIn(nothing), { is: 'unknown', address: own });
});

test('every screen for someone who isn’t in has it', () => {
  assert.match(renderToStaticMarkup(<Door title="Can’t reach Wiblet">…</Door>), />Source code<\/a>/);
});
