import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { BringRequest, Brings, Candidate, Change } from '../../admin/src/release-contracts.ts';
import { writeDelivery } from '../../../internal/publishing/delivery.ts';
import { serveSite } from '../../site/src/serve.ts';
import { draftsHost } from '../src/database.ts';
import { releases, type Publishing } from '../src/releases/gateway.ts';
import { addDestination, allowReleasing } from '../src/releases/setup.ts';
import { letterOf, setTerms, STAGES } from '../src/releases/stages.ts';
import { quarry, type Quarry } from './linked-world.ts';

// Exhibitions that link to artists an owner’s own collection has, on two stages. Each test goes on from the one before.
let w: Quarry, stop: () => Promise<void>, iris = '', tomas = '', folder = '';
type Stage = 'test' | 'production';
before(async () => {
  w = await quarry('bring_linked'); folder = join(w.folder, 'quarry-live');
  const site = await serveSite(folder, 0); stop = site.stop;
  await addDestination(w.database, w.SITE, { id: 'production', label: 'Production', url: site.origin }, folder, w.base.design, STAGES.production.terms);
  await allowReleasing(w.database, w.SITE, 'production', 'jo', ['prepare']); await allowReleasing(w.database, w.SITE, 'production', 'kit', ['approve', 'publish']);
  await setTerms(w.admin, w.SITE, 'test', join(w.folder, 'quarry'), STAGES.test.terms);
  for (const [id, from] of [['granite', 'slow-granite'], ['rain', 'a-ladder-for-rain']] as const) await w.exhibition(id, w.fixtures[from]!);
  await w.withArtists(); iris = await w.person('Iris Calloway'); tomas = await w.person('Tomas Reve');
  for (const id of ['granite', 'rain']) await w.edit('ana', id, { artist: iris });
});
after(async () => { await stop?.(); await w?.stop(); });
const stage = (id: Stage): Publishing => id === 'test' ? { ...w.base, folder: join(w.folder, 'quarry') } : { ...w.base, destination: id, delivery: writeDelivery(folder, undefined, letterOf(id)), folder };
const as = (actor: string) => releases(draftsHost(w.server, async () => {}), { actor, name: actor[0]!.toUpperCase() + actor.slice(1) }, w.SITE, [stage('test'), stage('production')]);
const live = async (id: Stage) => (await stage(id).delivery.live())!;
const copy = async (r: { status: string }) => { assert.equal(r.status, 'frozen', JSON.stringify(r)); const said = await as('kit').candidate((r as unknown as { candidateId: string }).candidateId); assert.equal(said.status, 'ok', JSON.stringify(said)); return (said as { candidate: Candidate }).candidate; };
const freeze = async (id: Stage, changes: Change[]) => copy(await as('jo').freeze({ operationId: w.op(), destinationId: id, expectedGeneration: (await live(id)).generation, changes, note: '' }));
const bring = async (more: Partial<BringRequest> = {}) => as('jo').bring({ operationId: w.op(), from: 'test', to: 'production', releaseId: (await live('test')).releaseId, expectedGeneration: (await live('production')).generation, choices: [], drops: [], removes: [], note: '', ...more });
async function publish(c: Candidate): Promise<void> {
  for (const act of ['approve', 'activate'] as const) assert.deepEqual(await as('kit')[act]({ operationId: w.op(), candidateId: c.id, digest: c.digest, destinationId: c.destination.id, expectedGeneration: c.base.generation, policyVersion: c.policyVersion }), { status: 'applied' });
  await as('kit').check({ candidateId: c.id, generation: c.base.generation + 1 });
}
const by = async (path: string) => /<p class="by">([^<]*)<\/p>/.exec((await as('kit').servedPage(path, 'production'))!)?.[1];
const between = async () => (await as('jo').between({ from: 'test', to: 'production' }))!;

test('an artist goes along with the exhibitions that link there, by name', async () => {
  await publish(await freeze('test', [...w.whole('granite', { ...w.fixtures['slow-granite']!, artist: iris }), ...w.whole('rain', { ...w.fixtures['a-ladder-for-rain']!, artist: iris }), w.change(iris, 'name', 'Iris Calloway')]));
  const b = await between();
  assert.deepEqual([b.goes.map(l => [l.recordId, l.fieldId]), b.exact, b.names!.artist], [[['granite', null], ['rain', null]], true, { [iris]: 'Iris Calloway' }]);
  const c = await copy(await bring());
  assert.deepEqual(c.included.filter(i => i.kind).map(i => [i.kind, i.recordTitle, i.after]), [['Artist', 'Iris Calloway', 'Iris Calloway']]);
  await publish(c);
  assert.equal(await by('/exhibitions/granite'), 'Iris Calloway');
});

test('a name that was corrected live stays, though Test’s exhibitions go', async () => {
  await w.edit('ana', iris, { name: 'Iris Calloway-Reve' });
  await publish(await freeze('production', [w.change(iris, 'name', 'Iris Calloway-Reve')]));
  await publish(await freeze('test', [w.change('granite', 'closes', '2027-12-01')]));
  const b = await between();
  assert.deepEqual([b.goes.map(l => l.fieldId), b.kept.map(l => [l.kind, l.fieldId, l.source, l.target, l.since])], [['closes'], [['Artist', 'name', 'Iris Calloway', 'Iris Calloway-Reve', 'p-2']]]);
  const c = await copy(await bring());
  assert.deepEqual((c.brings as Brings).kept.map(l => l.kind), ['Artist']);
  await publish(c);
  assert.equal(await by('/exhibitions/granite'), 'Iris Calloway-Reve');
});

test('two new names need a choice, and an artist only Test links to comes along', async () => {
  await publish(await freeze('test', [w.change(iris, 'name', 'I. Calloway'), w.change('rain', 'artist', tomas), w.change(tomas, 'name', 'Tomas Reve')]));
  const b = await between();
  assert.deepEqual([b.choose.map(l => [l.recordId, l.source, l.target]), b.goes.map(l => [l.recordId, l.fieldId])], [[[iris, 'I. Calloway', 'Iris Calloway-Reve']], [['rain', 'artist']]]);
  const refused = await bring();
  assert.match((refused as { message: string }).message, /both changed Name in Iris Calloway-Reve/);
  const c = await copy(await bring({ choices: [{ recordId: iris, fieldId: 'name', take: 'target' }] }));
  assert.deepEqual(c.included.map(i => [i.recordTitle, i.after]), [['A ladder for rain', tomas], ['Tomas Reve', 'Tomas Reve']]);
  await publish(c);
  assert.deepEqual([await by('/exhibitions/granite'), await by('/exhibitions/rain')], ['Iris Calloway-Reve', 'Tomas Reve']);
});

test('what an owner put away goes along as Test has it, and each stage says that it still has it', async () => {
  for (const artist of [tomas, iris]) await w.edit('ana', 'rain', { artist });
  await publish(await freeze('test', [w.change('rain', 'artist', iris)]));
  const artists = await w.one('SELECT target FROM collection_fields WHERE site = $1 AND id = $2', w.SITE, 'artist') as string, base = async () => Number(await w.one('SELECT revision FROM newest($1, $2)', w.SITE, artists));
  await w.structure({ make: 'away', collection: artists, base: await base(), links: ['artist'] });
  assert.deepEqual((await between()).goes.map(l => [l.recordId, l.fieldId, l.source]), [['rain', 'artist', iris]]);
  await publish(await copy(await bring({ choices: [{ recordId: iris, fieldId: 'name', take: 'target' }] })));
  assert.equal(await by('/exhibitions/rain'), 'Iris Calloway-Reve');
  assert.deepEqual((await as('jo').still({ collection: artists }))!.map(s => [s.destination.id, s.count]), [['test', 2], ['production', 2]]);
  for (const destinationId of ['test', 'production']) assert.deepEqual((await as('jo').compare({ destinationId }))!.differences.filter(d => d.away).map(d => [d.recordId, d.draft]), [['granite', null], ['rain', null]], destinationId);
  // Taken off on one, the other still has it.
  await publish(await freeze('test', [w.change('rain', 'artist', null)])); assert.deepEqual((await as('jo').still({ collection: artists }))!.map(s => s.count), [1, 2]);
  // Taking it off goes from stage to stage too, and nothing needs a choice once it is back.
  await publish(await copy(await bring({ choices: [{ recordId: iris, fieldId: 'name', take: 'target' }] }))); assert.deepEqual((await as('jo').still({ collection: artists }))!.map(s => s.count), [1, 1]);
  await w.structure({ make: 'back', collection: artists, base: await base() });
  for (const destinationId of ['test', 'production'] as const) { assert.deepEqual((await as('jo').compare({ destinationId }))!.differences.filter(d => d.fieldId === 'artist').map(d => [d.recordId, d.draft, d.corrected]), [['rain', iris, undefined]], destinationId); await publish(await freeze(destinationId, [w.change('rain', 'artist', iris)])); }
});

test('someone who can’t see an artist gets nothing of either side', async () => {
  await w.admin.query("DELETE FROM draft_grants WHERE actor = 'jo' AND name = $1 AND action = 'read'", [iris]);
  await w.admin.query("DELETE FROM site_owners WHERE actor = 'jo'");
  assert.equal(await as('jo').between({ from: 'test', to: 'production' }), null);
  assert.deepEqual(await bring(), { status: 'denied' });
});
