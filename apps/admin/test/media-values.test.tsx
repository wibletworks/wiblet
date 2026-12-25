import test from 'node:test';
import assert from 'node:assert/strict';
import type { ContextType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { draftWarning } from '../src/field-note.ts';
import type { Field, Json } from '../src/index.ts';
import { showValue } from '../src/values.ts';
import { DocumentValue, FilmValue } from '../src/ui/MediaValue.tsx';
import { PictureLibrary } from '../src/ui/ImageValue.tsx';

const paper = { id: 'sheet', label: 'Sheet', type: 'document' as const, options: [{ value: 'prices', label: 'Price list', about: 'PDF, 240 kB' }] }, clip: Field = { id: 'clip', label: 'Clip', type: 'video' };
const film = { from: 'vimeo', id: '76979871', title: 'Round the yard' };

test('a document is chosen by name and size, and Media is one step away unless the field is locked', () => {
  const drawn = (value: Json, locked = false, library: ContextType<typeof PictureLibrary> = o => `Media for ${o.kind} ${o.field}, now ${o.chosen}`) => renderToStaticMarkup(<PictureLibrary value={library}><DocumentValue field={paper} value={value} missing="Not available" locked={locked} common={{}} set={() => {}} /></PictureLibrary>);
  assert.match(drawn({ file: 'prices' }), /<option value="prices" selected="">Price list \(PDF, 240 kB\)<\/option><\/select>Media for document sheet, now prices<label[^>]*>What the link says<\/label><input[^>]*placeholder="Price list"/);
  assert.match(drawn(null), /<option value="" selected="">No document<\/option>.*<input[^>]*disabled=""/s, 'there is nothing to word yet'); assert.match(drawn({ file: 'gone' }), /<option value="gone" selected="">Not available</);
  assert.doesNotMatch(drawn({ file: 'prices' }, true), /Media for/); assert.match(drawn({ file: 'prices' }, false, null), /<\/select><label/);
});

test('what the link says is about one document, so another one begins without it', () => {
  const picked = (value: Json, to: string) => { let said: unknown; renderToStaticMarkup(<PictureLibrary value={o => { o.onPick(to); return null; }}><DocumentValue field={paper} value={value} missing="" locked={false} common={{}} set={v => { said = v; }} /></PictureLibrary>); return said; };
  assert.deepEqual([picked(null, 'prices'), picked({ file: 'old', words: 'Prices' }, 'prices'), picked({ words: 'Prices' }, 'prices'), picked({ file: 'prices' }, '')], [{ file: 'prices' }, { file: 'prices' }, { file: 'prices', words: 'Prices' }, null]);
});

test('a film shows its address, its title and where it is, and is never asked for', () => {
  const drawn = (value: Json, more = {}) => renderToStaticMarkup(<FilmValue field={clip} value={value} typed={undefined} locked={false} common={{}} set={() => {}} finish={() => {}} hold={() => {}} onWrong={() => {}} {...more as any} />);
  const html = drawn(film); assert.match(html, /value="https:\/\/vimeo\.com\/76979871".*value="Round the yard".*<a href="https:\/\/vimeo\.com\/76979871" target="_blank" rel="noopener noreferrer">Look at it on Vimeo/s); assert.doesNotMatch(html, /<iframe|<img|player\./);
  assert.match(drawn(null), /placeholder="Paste an address from YouTube or Vimeo".*disabled="".*loads when a visitor presses play/s);
  assert.match(drawn(film, { typed: 'https://example.test/film' }), /value="https:\/\/example\.test\/film"/, 'what someone typed stays'); assert.match(drawn(film, { typed: 'https://example.test/film' }), /aria-invalid="true"/);
});

test('both read as what they are in a comparison, and a film without a title says what it needs', () => {
  assert.deepEqual([{ file: 'prices' }, { file: 'prices', words: 'Our prices' }, { file: 'gone' }].map(v => showValue(paper, v)), ['Price list', 'Price list, as “Our prices”', 'A document we can’t show']);
  assert.deepEqual([film, { ...film, title: ' ' }, { ...film, id: 'x' }].map(v => showValue(clip, v)), ['Round the yard (vimeo.com/76979871)', 'A film without a title (vimeo.com/76979871)', 'A film we can’t show']);
  assert.match(draftWarning(clip, { clip: { ...film, title: ' ' } }, { fields: [clip] } as any) ?? '', /Give this film a title/); assert.equal(draftWarning(clip, { clip: film }, { fields: [clip] } as any), null);
});
