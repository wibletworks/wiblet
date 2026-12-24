import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { dataUrl, png } from './picture-kit.ts';
import { SITE, world, type World } from './release-world.ts';

// A picture added by hand goes out like any other, and correcting its name changes no copy and no release.
let w: World;
before(async () => { w = await world('releasepictures'); });
after(async () => { await w?.stop(); });
const one = async (sql: string, ...values: unknown[]) => Object.values((await w.admin.query(sql, values)).rows[0])[0] as string;
const correct = async (id: string, base: number, label: string) => assert.equal(JSON.parse(JSON.stringify(await one('SELECT correct_picture($1, $2, $3, $4, $5::jsonb)', SITE, 'jo', id, base, JSON.stringify({ label, credit: '', alt: '' })))).status, 'saved');
const pinned = async (id: string) => JSON.parse(await one('SELECT o.body FROM releases.candidates c JOIN releases.contents o ON o.hash = c.content WHERE c.id = $1', id)).links.cover;

test('an added picture is published from its own bytes, and a corrected name reaches only new choices and new copies', async () => {
  const first = await w.seed(), file = png(40, 30);
  await w.admin.query("INSERT INTO site_owners VALUES ($1, 'jo')", [SITE]);
  const id = (await one('SELECT add_picture($1, $2, $3, $4, $5, 40, 30)', SITE, 'jo', 'harbour', 'Harbour', dataUrl(file))).slice(4), cover = { asset: id, alt: 'Boats, at low tide.' };
  await w.edit('ana', 'tides', { cover });
  const waiting = await w.frozen([w.change('tides', 'cover', cover)]);
  assert.equal(waiting.names!.cover![id], 'Harbour');

  await correct(id, 0, 'Port'); await correct('river-banks', 0, 'Banks at noon');
  const choices = await w.editor('ana').choices('tides', 'cover') as { choices: { value: string; label: string }[] };
  assert.deepEqual(choices.choices.filter(c => [id, 'river-banks'].includes(c.value)).map(c => c.label), ['Banks at noon', 'Port']);
  const now = await w.copy(waiting.id), old = await w.copy(first.id);
  assert.deepEqual([now.digest, now.names, now.blockers], [waiting.digest, waiting.names, []], 'the waiting copy is as it was');
  assert.deepEqual([old.digest, old.names], [first.digest, first.names], 'and so is the old release');
  assert.ok(!JSON.stringify([now, old]).includes('Port') && !JSON.stringify([now, old]).includes('Banks at noon'));

  await w.publish(now);
  const src = /src="(\/media\/[0-9a-f]{64}\.png)"/.exec((await w.visit('/exhibitions/tides')).text)![1]!, got = await fetch(w.site.origin + src);
  assert.deepEqual([src, got.headers.get('content-type'), Buffer.from(await got.arrayBuffer())], [`/media/${sha256(file)}.png`, 'image/png', file]);

  // What is served keeps the name it went out with. A picture that first goes out now has its name of now.
  await w.edit('ana', 'banks', { cover });
  const again = await w.frozen([w.change('banks', 'cover', cover)]);
  assert.equal((await pinned(again.id))[id].label, 'Harbour');
  const more = (await one('SELECT add_picture($1, $2, $3, $4, $5, 40, 30)', SITE, 'jo', 'more', 'Mast', dataUrl(png(40, 30, { grey: 9 })))).slice(4);
  await correct(more, 0, 'Tall mast'); await w.edit('ana', 'banks', { cover: { asset: more, alt: 'A mast.' } });
  const c = await w.frozen([w.change('banks', 'cover', { asset: more, alt: 'A mast.' })]);
  assert.equal(c.names!.cover![more], 'Tall mast');
  assert.equal(sha256(canonical(JSON.parse(await one('SELECT o.body FROM releases.candidates c JOIN releases.contents o ON o.hash = c.content WHERE c.id = $1', waiting.id)))), await one('SELECT content FROM releases.candidates WHERE id = $1', waiting.id));
});
