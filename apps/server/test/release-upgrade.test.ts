import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { SITE, world, type World } from './release-world.ts';

// Copies and releases stored before a site had collections. `world` keeps its fields in code only, so what it stores has the shape it had then.
let w: World;
before(async () => { w = await world('releaseupgrade'); });
after(async () => { await w?.stop(); });
const kept = async () => (await w.admin.query('SELECT x.id, x.digest, x.content, x.bundle, x.fixed::text, c.body, b.manifest FROM releases.candidates x JOIN releases.contents c ON c.hash = x.content JOIN releases.bundles b ON b.hash = x.bundle ORDER BY x.n')).rows;

test('copies, approvals and releases from before a site had collections go on as they were', async () => {
  const first = await w.seed();
  await w.edit('jo', 'tides', { opens: '2027-02-12' });
  const waiting = await w.frozen([w.change('tides', 'opens', '2027-02-12')]);
  assert.deepEqual(await w.as('kit').approve(w.intent(waiting)), { status: 'applied' });
  const before = await kept(), page = (await w.visit('/exhibitions/tides')).text;
  assert.ok(before.every(r => !('schemas' in JSON.parse(r.fixed)) && Object.keys(JSON.parse(r.body)).sort().join() === 'links,records'));

  // As the first start of a newer server does.
  await w.admin.query('SELECT record_project($1, $2::jsonb)', [SITE, JSON.stringify(w.schema)]);
  const now = await w.copy(waiting.id);
  assert.deepEqual([now.digest, now.included, now.names, !!now.approval, now.blockers], [waiting.digest, waiting.included, waiting.names, true, []]);
  assert.equal((await w.copy(first.id)).digest, first.digest);
  await w.publish(now);
  assert.match((await w.visit('/exhibitions/tides')).text, /12 February/);

  // The first one comes back from its stored pages, and its content is the very same.
  const back = await w.as('jo').restore({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), releaseId: first.activation!.releaseId, part: 'all', removes: [], note: '' }) as { candidateId: string };
  await w.publish(await w.copy(back.candidateId));
  assert.equal((await w.visit('/exhibitions/tides')).text, page);
  const after = await kept();
  assert.deepEqual(after.slice(0, before.length), before);
  assert.equal(after.at(-1)!.content, before[0]!.content);
  assert.deepEqual(JSON.parse(after.at(-1)!.fixed).schemas, { exhibition: 1 }, 'one made since says what it was made under');
  for (const r of after) {
    assert.equal(sha256(canonical(JSON.parse(r.body))), r.content, r.id);
    assert.equal(r.digest, `sha256:${sha256(canonical({ site: SITE, bundle: r.bundle, fixed: JSON.parse(r.fixed) }))}`, r.id);
  }
});
