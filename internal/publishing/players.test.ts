import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filmAt, filmFrame, isFilm, pageOf, playerOf, playersIn, withoutFilms } from './players.ts';

const ID = 'dQw4w9WgXcQ', tube = { from: 'youtube', id: ID }, vimeo = { from: 'vimeo', id: '76979871' };
test('an ordinary address of a film is read, however it was copied', () => {
  for (const at of [`https://www.youtube.com/watch?v=${ID}`, `https://www.youtube.com/watch?app=desktop&v=${ID}&list=PL123&t=43s`, `http://youtube.com/watch?v=${ID}`, `youtube.com/watch?v=${ID}`, ` https://youtu.be/${ID}?si=abc \n`, `https://m.youtube.com/watch?v=${ID}`, `https://music.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/shorts/${ID}`, `https://www.youtube.com/live/${ID}?feature=share`, `https://www.youtube-nocookie.com/embed/${ID}`, `//www.youtube.com/embed/${ID}`, `<iframe width="560" src="https://www.youtube.com/embed/${ID}?si=x&amp;start=4" title="x"></iframe>`]) assert.deepEqual(filmAt(at), tube, at);
  for (const at of ['https://vimeo.com/76979871', 'vimeo.com/76979871?share=copy', 'https://player.vimeo.com/video/76979871', 'https://vimeo.com/channels/staffpicks/76979871', 'https://vimeo.com/groups/name/videos/76979871', 'https://vimeo.com/showcase/12345/video/76979871', 'https://vimeo.com/manage/videos/76979871']) assert.deepEqual(filmAt(at), vimeo, at);
  for (const at of ['https://vimeo.com/76979871/8272103f6e', 'https://player.vimeo.com/video/76979871?h=8272103f6e&dnt=1']) assert.deepEqual(filmAt(at), { ...vimeo, key: '8272103f6e' }, at);
});
test('any other address is refused in words that say what to do', () => {
  for (const at of ['', 'hello', 'https://example.test/watch?v=dQw4w9WgXcQ', `https://youtube.com.example.test/watch?v=${ID}`, `https://example.test/youtube.com/watch?v=${ID}`, `javascript:alert('youtube.com')`, 'https://', `ftp://youtube.com/watch?v=${ID}`, 'https://notvimeo.com/1', '<iframe>', 'https://dailymotion.com/video/x']) assert.match(String(filmAt(at)), /^Paste the address of a film on YouTube or Vimeo/, at);
  assert.match(String(filmAt('https://www.youtube.com/playlist?list=PL1')), /list of films/); assert.match(String(filmAt('https://www.youtube.com/@name')), /a channel/); assert.match(String(filmAt('https://youtube.com/channel/UC1')), /a channel/);
  for (const at of ['https://www.youtube.com/watch?v=short', 'https://youtu.be/', 'https://www.youtube.com/']) assert.match(String(filmAt(at)), /whole address/, at);
  for (const at of ['https://vimeo.com/', 'https://vimeo.com/name', 'https://vimeo.com/showcase/12345', 'https://vimeo.com/event/12345']) assert.match(String(filmAt(at)), /one film on Vimeo/, at);
});
test('a draft holds only what an address could have given', () => {
  assert.ok(isFilm({ ...tube, title: 'Low tide' })); assert.ok(isFilm({ ...vimeo, key: '8272103f6e', title: '' }));
  for (const odd of [null, 'x', [], tube, { ...tube, title: 'x', more: 1 }, { from: 'elsewhere', id: ID, title: '' }, { from: 'constructor', id: ID, title: '' }, { ...tube, id: `${ID}"`, title: '' }, { ...tube, key: 'abcd', title: '' }, { ...vimeo, id: '1/2', title: '' }, { ...vimeo, key: '"><script>', title: '' }, { ...tube, title: 'a\nb' }, { ...tube, title: 'x'.repeat(201) }]) assert.ok(!isFilm(odd), JSON.stringify(odd));
  for (const film of [tube, vimeo, { ...vimeo, key: '8272103f6e' }] as never[]) { assert.deepEqual(filmAt(pageOf(film)), film); assert.deepEqual(filmAt(playerOf(film)), film); }
});
test('a page has a frame that asks nothing of anyone, and says which player it may bring', () => {
  const html = filmFrame({ from: 'youtube', id: ID, title: 'Tide “&" <b>' }); assert.equal(html.match(/<iframe/g)!.length, 1); assert.doesNotMatch(html, /\ssrc=|<script|<img|<b>/i); assert.match(html, /title="Tide “&#38;&#34; &#60;b&#62;"/);
  assert.deepEqual([playersIn(html), playersIn(filmFrame({ from: 'vimeo', id: '1', title: '' })), playersIn(`${filmFrame({ from: 'vimeo', id: '1', title: '' })}${html}`)], [['youtube'], ['vimeo'], ['youtube', 'vimeo']]);
  assert.deepEqual([playersIn('<p>https://www.youtube-nocookie.com/embed/x</p>'), playersIn('<iframe title="&lt;iframe" srcdoc="nothing"></iframe>'), playersIn('')], [[], [], []]);
});

test('only an exact player frame can enable a provider', () => {
  const frame = filmFrame({ from: 'vimeo', id: '12345678', title: 'A & B' }, { words: 'Play <this>', note: '“Hello”' });
  assert.equal(withoutFilms(frame), '');
  assert.deepEqual(playersIn(frame), ['vimeo']);
  for (const other of [
    frame.replace('&#60;a href=', '&#60;iframe src=&#34;https://player.vimeo.com/video/12345678&#34;&#62;&#60;/iframe&#62;&#60;a href='),
    frame.replace('&#60;a href=', '&#999999999999;&#60;a href='),
    frame.replace('allow="autoplay', 'allow="camera'),
    '<iframe src="https://player.vimeo.com/&#xFFFFFFFF;"></iframe>',
  ]) {
    assert.equal(withoutFilms(other), other);
    assert.deepEqual(playersIn(frame + other), []);
  }
});
