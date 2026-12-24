import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { writeDelivery } from '../../../internal/publishing/delivery.ts';
import { agentAccess, agentDrafts } from '../src/agents.ts';
import { draftsHost } from '../src/database.ts';
import { quarry, type Quarry } from './linked-world.ts';

// Who may see, approve and publish a copy with an artist in it. Sam reviews too, and can’t see every artist.
let w: Quarry, iris = '', oona = '';
const DENIED = { status: 'denied' };
before(async () => {
  w = await quarry('linkedaccess');
  await w.allow('sam', ['approve', 'publish']);
  await w.exhibition('granite', w.fixtures['slow-granite']!); await w.exhibition('rain', w.fixtures['a-ladder-for-rain']!);
  await w.publish(await w.made(await w.freeze([...w.whole('granite', w.fixtures['slow-granite']!), ...w.whole('rain', w.fixtures['a-ladder-for-rain']!)])));
  await w.withArtists();
  iris = await w.person('Iris Calloway'); oona = await w.person('Oona Blyth');
  for (const id of ['granite', 'rain']) await w.edit('jo', id, { artist: iris });
  await w.endAccess('sam', iris);
});
after(async () => { await w?.stop(); });
/** Nothing at all of it, by any way in. Gives what the other reviewer has. */
async function shut(c: Candidate, who = 'sam') {
  const them = w.as(who);
  assert.deepEqual(await them.candidate(c.id), DENIED);
  assert.deepEqual(await them.candidate(c.id), await them.candidate('c-999'), 'as for a copy that isn’t there');
  for (const act of ['approve', 'activate'] as const) assert.deepEqual(await them[act](w.intent(c)), DENIED, act);
  for (const side of ['before', 'after'] as const) assert.equal(await them.page(c.id, side, '/exhibitions/granite'), null);
  assert.ok(!(await them.waiting('test'))!.some(x => x.candidateId === c.id));
  assert.doesNotMatch(JSON.stringify([await them.compare({ recordId: 'granite', destinationId: 'test' }), await them.served(iris), await them.waiting('test')]), new RegExp(`Iris|${iris}`));
}

let shared: string;
test('a reviewer who can’t read the artist can’t open, approve or publish the copy, and one who can sees all of it', async () => {
  const c = await w.made(await w.freeze([w.change('granite', 'artist', iris), w.change('rain', 'artist', iris), w.change(iris, 'name', 'Iris Calloway')]));
  await shut(c);
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });
  await shut(c);
  shared = (await w.publish(await w.copy(c.id))).activation!.releaseId;
});

test('the same when only the name changes, and nobody approves a name they wrote', async () => {
  await w.edit('ana', iris, { name: 'Iris Galloway' });
  await w.allow('ana', ['approve']);
  const c = await w.made(await w.freeze([w.change(iris, 'name', 'Iris Galloway')]));
  await shut(c);
  assert.equal((await w.copy(c.id, 'ana')).may.approve, 'Someone who didn’t work on this change needs to approve it.');
  assert.deepEqual(await w.as('ana').approve(w.intent(c)), DENIED);
  await w.publish(c);
  // Ana had no part in this one: linking to a name that is out already isn’t writing it.
  await w.edit('jo', 'granite', { artist: null });
  await w.publish(await w.made(await w.freeze([w.change('granite', 'artist', null)])));
  await w.edit('jo', 'granite', { artist: iris });
  const link = await w.made(await w.freeze([w.change('granite', 'artist', iris)]));
  assert.equal((await w.copy(link.id, 'ana')).may.approve, true);
  await shut(link);
  await w.publish(link);
});

test('an earlier release where only a name differs lists it, so neither its author nor someone who can’t see it approves it', async () => {
  const c = await w.made(await w.restore(shared));
  assert.deepEqual(c.included.map(i => [i.recordId, i.fieldId, i.before, i.after]), [[iris, 'name', 'Iris Galloway', 'Iris Calloway']]);
  await shut(c);
  assert.deepEqual(await w.as('ana').approve(w.intent(c)), DENIED);
  await w.publish(c);
  // Someone who can’t see it can’t start such a copy either, and isn’t told why.
  await w.allow('sam', ['prepare']);
  const last = (await w.as('kit').releases('test'))![1]!.releaseId;
  assert.deepEqual(await w.restore(last, {}, 'sam'), DENIED);
  assert.equal((await w.restore(last)).status, 'frozen');
});

test('someone who can’t see an artist can’t send one, and gets one answer for hidden and absent', async () => {
  for (const id of [iris, 'never-made']) assert.deepEqual(await w.freeze([w.change(id, 'name', 'Iris Galloway')], {}, 'sam'), DENIED);
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, 'granite', 'sam', 'save', 'artist'", [w.SITE]);
  for (const id of [iris, 'never-made']) assert.deepEqual(await w.freeze([w.change('granite', 'artist', id)], {}, 'sam'), DENIED);
  // Kit may read artists and not change them: the draft’s own name can go out, another can’t.
  await w.allow('kit', ['prepare']);
  await w.edit('ana', iris, { name: 'Iris G.' });
  assert.deepEqual(await w.freeze([w.change(iris, 'name', 'Someone else')], {}, 'kit'), DENIED);
  assert.equal((await w.freeze([w.change(iris, 'name', 'Iris G.')], {}, 'kit')).status, 'frozen');
});

test('an approval stops counting while its approver can’t see the artist', async () => {
  const c = await w.made(await w.freeze([w.change(iris, 'name', 'Iris G.')]));
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) VALUES ($1, $2, 'sam', 'read', 'name')", [w.SITE, iris]);
  assert.deepEqual(await w.as('sam').approve(w.intent(c)), { status: 'applied' });
  assert.ok((await w.copy(c.id)).approval);
  await w.endAccess('sam', iris);
  const now = await w.copy(c.id);
  assert.deepEqual([now.approval, now.approvalEnded], [null, 'The person who approved this may no longer approve it.']);
  assert.equal((await w.as('kit').activate(w.intent(c))).status, 'changed');
  assert.deepEqual(await w.as('sam').activate(w.intent(c)), DENIED);
  await w.publish(now);
});

test('a name an agent wrote counts for whoever let it in', async () => {
  const pool = w.server, access = agentAccess(draftsHost(pool, async () => {}), 'jo', w.SITE);
  const made = await access.issue({ client: 'Agent', draftId: oona, fields: ['name'], links: {} }) as { id: string };
  assert.ok(made.id, JSON.stringify(made));
  const { revision } = (await agentDrafts(pool, made.id, w.SITE).read(oona) as any).draft;
  assert.equal((await agentDrafts(pool, made.id, w.SITE).setField({ draftId: oona, operationId: 'rename', baseRevision: revision, field: 'name', value: 'Oona Blythe' })).status, 'saved');
  await w.edit('ana', 'rain', { artist: oona });
  await w.allow('jo', ['approve']); await w.allow('ana', ['prepare']);
  const c = await w.made(await w.freeze([w.change('rain', 'artist', oona), w.change(oona, 'name', 'Oona Blythe')], {}, 'ana'));
  assert.equal((await w.compare()).differences.find(d => d.recordId === oona)!.changedBy, 'Agent, for Jo');
  assert.deepEqual(await w.as('jo').approve(w.intent(c)), DENIED);
  assert.deepEqual(await w.as(made.id).candidate(c.id), DENIED);
  // Under rules for one person an owner may, for a name as for anything else.
  await w.policy(false);
  assert.deepEqual(await w.as('jo').approve(w.intent(await w.copy(c.id))), { status: 'applied' });
  await w.publish(await w.copy(c.id));
  assert.match((await w.visit('/exhibitions/rain')).text, /<p class="by">Oona Blythe<\/p>/);
});

test('access that ends just before the switch stops it', async () => {
  await w.policy(true);
  await w.edit('ana', oona, { name: 'Oona B.' });
  const c = await w.made(await w.freeze([w.change(oona, 'name', 'Oona B.')])), was = await w.generation();
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });
  const delivery = writeDelivery(join(w.folder, 'quarry'), async step => { if (step === 'recorded') await w.endAccess('kit', oona); });
  assert.deepEqual(await w.as('kit', { delivery }).activate(w.intent(c)), DENIED);
  assert.equal(await w.generation(), was);
  assert.match((await w.visit('/exhibitions/rain')).text, /Oona Blythe/);
});
