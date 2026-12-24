import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CHANGES, MAX_LENGTH, follow, mergeText } from '../src/text-merge.ts';

/** Base, mine, theirs, and what comes of them. */
const cases = (all: [what: string, base: string, mine: string, theirs: string, both: string | null][]) => {
  for (const [what, base, mine, theirs, both] of all) test(what, () => assert.equal(mergeText(base, mine, theirs), both));
};

cases([
  ['edits in different places are both kept', 'Pencil on card. Forty sheets.', 'Ink on card. Forty sheets.', 'Pencil on card. Fifty sheets.', 'Ink on card. Fifty sheets.'],
  ['so are edits to neighbouring words', 'Pencil on card.', 'Ink on card.', 'Pencil upon card.', 'Ink upon card.'],
  ['only one side changed', 'One.', 'One.', 'One. Two.', 'One. Two.'],
  ['additions at the same place are both kept, theirs first', 'A shore.', 'A shore. Mine.', 'A shore. Theirs.', 'A shore. Theirs. Mine.'],
  ['in the middle too', 'Two drawings.', 'Two blue drawings.', 'Two small drawings.', 'Two small blue drawings.'],
  ['and in a text that was empty, without running two words together', '', 'Clay.', 'Willow', 'Willow Clay.'],
  ['new paragraphs stay paragraphs', 'One.', 'One.\n\nMine.', 'One.\n\nTheirs.', 'One.\n\nTheirs.\n\nMine.'],
  ['the same edit made twice is kept once', 'One. Two.', 'One. Two and a half.', 'One. Two and a half.', 'One. Two and a half.'],
  ['also beside another edit', 'Pencil on card. Three rivers.', 'Ink on card. Three rivers.', 'Ink on card. Three rivers. A long wall.', 'Ink on card. Three rivers. A long wall.'],
  ['and with an edit of my own', 'Pencil on card. Three rivers.', 'Ink on card. Four rivers.', 'Ink on card. Three rivers. A long wall.', 'Ink on card. Four rivers. A long wall.'],
  ['an addition that begins with all of the other holds both', 'One.', 'One. Two. Three.', 'One. Two.', 'One. Two. Three.'],
  ['whichever side has more', 'One.', 'One. Two.', 'One. Two. Three.', 'One. Two. Three.'],
  ['a word they were still typing is finished beside mine', 'Pencil on', 'Pencil on card', 'Pencil one', 'Pencil one card'],
  ['the same word changed differently asks', 'Pencil on card.', 'Ink on card.', 'Charcoal on card.', null],
  ['a word removed by one and changed by the other asks', 'Pencil on blue card.', 'Pencil on card.', 'Pencil on green card.', null],
  ['words added inside something removed ask', 'One. Two old words. Three.', 'One. Two very old words. Three.', 'One. Three.', null],
  ['overlapping removals ask', 'a b c d e', 'a d e', 'a b e', null],
  ['a rewritten sentence isn’t filled with someone else’s word', 'Forty drawings of one shore.', 'Clay taken out of three rivers.', 'Forty drawings of just one shore.', null],
  ['a space between two numbers is no part of them', 'Rooms 3 and 4 5.', 'Rooms 6 and 4 5.', 'Rooms 3 and 4 7.', 'Rooms 6 and 4 7.'],
  ['two that would run together ask', 'Rooms 3; 4.', 'Rooms 3 4.', 'Rooms 3;4.', null],
  ['a full stop after a number is no part of it', 'Room 5. Up.', 'Room 6. Up.', 'Room 5. Go up.', 'Room 6. Go up.'],
  ['removing everything is a change to all of it', 'One. Two.', '', 'One. Two. Three.', ' Three.'],
  ['an emoji made of several parts stays whole', '👩‍👩‍👧 here', '👩‍👩‍👦 here', '👩‍👩‍👧 here now', '👩‍👩‍👦 here now'],
  ['two emoji in place of one ask, though they share half of their code', 'A 😀.', 'A 😁.', 'A 😂.', null],
  ['an accent stays with its letter', 'cafe\u0301 a', 'cafe\u0301 b', 'cafe a', 'cafe b'],
  ['characters stand alone where words have no spaces', '海の線', '海の青い線', '大きな海の線', '大きな海の青い線'],
  ['line endings a text box changes aren’t an edit', 'One.\r\nTwo.', 'One.\nTwo. Mine.', 'Now one.\r\nTwo.', 'Now one.\nTwo. Mine.'],
]);

for (const [base, mine, theirs] of [['1.5', '1.6', '2.5'], ['1,200', '1,250', '2,200'], ['10 000', '11 000', '10 500'], ['10\u00A0000', '11\u00A0000', '10\u00A0500'], ['1’000', '2’000', '1’500'], ['10:30', '10:45', '11:30'],
  ['3/10', '3/11', '4/10'], ['10–12', '11–12', '10–13'], ['10\u201112', '11\u201112', '10\u201113'], ['\u0661\u066B\u0665', '\u0662\u066B\u0665', '\u0661\u066B\u0666'], ['๑๒', '๓๒', '๑๔']] as const) {
  test(`${base} changed to ${mine} and to ${theirs} asks`, () => assert.equal(mergeText(`It was ${base} then.`, `It was ${mine} then.`, `It was ${theirs} then.`), null));
}

test('whoever merges, edits in different places give the same text, and no word is lost, doubled or cut', () => {
  let seed = 7;
  const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  let merged = 0;
  for (let run = 0; run < 3000; run++) {
    const base = Array.from({ length: 3 + next(12) }, (_, i) => `w${i}`), made: string[] = [];
    const edit = (who: string) => {
      const words = [...base];
      for (let i = 0; i <= next(3); i++) { const at = next(words.length + 1), word = next(4) ? `${who}${i}` : `${who}😀${i}`; if (next(3)) words.splice(at, 0, word); else words.splice(at, 1, word); }
      made.push(...words.filter(w => w.startsWith(who)));
      return words.join(' ');
    };
    const text = base.join(' '), mine = edit('m'), theirs = edit('t');
    const one = mergeText(text, mine, theirs), other = mergeText(text, theirs, mine);
    assert.equal(one === null, other === null);
    assert.equal(mergeText(text, mine, text), mine); assert.equal(mergeText(text, text, theirs), theirs); assert.equal(mergeText(text, mine, mine), mine);
    if (one === null) continue;
    merged++;
    assert.deepEqual(one.split(' ').sort(), other!.split(' ').sort());
    assert.doesNotMatch(one, /\p{Surrogate}/u); const words = one.split(' ');
    for (const w of made) assert.equal(words.filter(x => x === w).length, 1, `${w} in ${one}`);
    for (const w of base) assert.equal(words.filter(x => x === w).length, Number(mine.split(' ').includes(w) && theirs.split(' ').includes(w)), `${w} in ${one}`);
    // Merged again, as after a lost reply that was settled, nothing is added.
    assert.equal(mergeText(theirs, one, theirs), one); assert.equal(mergeText(one, one, one), one);
  }
  assert.ok(merged > 1000, `${merged} merged`);
});

test('long texts merge quickly, and past the limit it asks instead', () => {
  const long = 'A line of words. '.repeat(Math.floor(MAX_LENGTH / 17) - 1), started = performance.now();
  assert.equal(mergeText(long, `Mine. ${long}`, `${long}Theirs.`), `Mine. ${long}Theirs.`);
  const many = (word: string) => Array.from({ length: MAX_CHANGES }, (_, i) => `${word}${i}`).join(' ');
  assert.equal(mergeText(many('a'), `${many('b')} mine`, `${many('a')} theirs`), null, 'too much changed');
  assert.ok(performance.now() - started < 2000);
  assert.equal(mergeText('x'.repeat(MAX_LENGTH + 1), 'x', 'y'), null);
});

test('a place in the text is followed as other words arrive', () => {
  const at = (before: string, now: string, after = false) => { const place = before.indexOf('|'); const to = follow(before.replace('|', ''), now, place, after); return `${now.slice(0, to)}|${now.slice(to)}`; };
  assert.equal(at('Pencil on ca|rd.', 'New. Pencil on card.'), 'New. Pencil on ca|rd.');
  assert.equal(at('Pencil| on card.', 'Pencil on card. More.'), 'Pencil| on card. More.');
  assert.equal(at('S. Mine|', 'S. Theirs. Mine'), 'S. Theirs. Mine|');
  assert.equal(at('One.|', 'One. Two.'), 'One.| Two.', 'what arrives at the caret goes after it');
  assert.equal(at('One.|', 'One. Two.', true), 'One. Two.|', 'and before a selection that starts there');
  assert.equal(at('Pen|cil on card.', 'Ink on card.'), 'Ink| on card.');
  assert.equal(at('a 😀😀b|', 'a 👩‍👩‍👧'), 'a 👩‍👩‍👧|'); assert.equal(at('a wo|rd', 'a 👩‍👩‍👧'), 'a |👩‍👩‍👧', 'never inside a character');
  const words = Array.from({ length: MAX_CHANGES }, (_, i) => `w${i}`).join(' ');
  assert.equal(follow(`${words} end`, `${words.replaceAll('w', 'v')} end`, words.length + 2), words.length + 2);
});
