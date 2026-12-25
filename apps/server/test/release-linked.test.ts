import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { quarry, type Quarry } from './linked-world.ts';

// Exhibitions that link to artists an owner’s own collection has. Each test goes on from the one before.
let w: Quarry, iris = '', artists = '';
before(async () => { w = await quarry('linked'); });
after(async () => { await w?.stop(); });
const refused = (r: { status: string; message?: string }, words: RegExp) => { assert.equal(r.status, 'changed', JSON.stringify(r)); assert.match(r.message!, words); };
const pages = ['/', '/exhibitions/granite', '/exhibitions/rain'];
const shown = async () => Object.fromEntries(await Promise.all(pages.map(async p => [p, [...(await w.visit(p)).text.matchAll(/<p class="by">([^<]*)<\/p>/g)].map(m => m[1])] as const)));
const name = (value: string, more: object = {}) => w.change(iris, 'name', value, more);
const stored = async (id: string) => JSON.parse(await w.one('SELECT c.body FROM releases.candidates x JOIN releases.contents c ON c.hash = x.content WHERE x.id = $1', id) as string) as { linked?: object; records: object };

let first: string;
test('a release from before there could be an artist holds nothing about one', async () => {
  await w.exhibition('granite', w.fixtures['slow-granite']!); await w.exhibition('rain', w.fixtures['a-ladder-for-rain']!);
  const c = await w.publish(await w.made(await w.freeze([...w.whole('granite', w.fixtures['slow-granite']!), ...w.whole('rain', w.fixtures['a-ladder-for-rain']!)])));
  first = c.activation!.releaseId;
  assert.deepEqual(Object.keys(await stored(c.id)).sort(), ['links', 'records']);
  assert.deepEqual(await shown(), { '/': [], '/exhibitions/granite': [], '/exhibitions/rain': [] });
  ({ artists } = await w.withArtists()); // The server goes on running.
  iris = await w.person('Iris Calloway');
  for (const id of ['granite', 'rain']) await w.edit('ana', id, { artist: iris });
});

test('an exhibition can’t take along an artist nobody has published, and the reason names them', async () => {
  const all = await w.compare();
  assert.deepEqual(all.differences.map(d => [d.kind, d.recordTitle, d.fieldId, d.live, d.draft]).sort(), [['Artist', 'Iris Calloway', 'name', null, 'Iris Calloway'], [undefined, 'A ladder for rain', 'artist', null, iris], [undefined, 'Slow granite', 'artist', null, iris]].sort());
  assert.deepEqual([all.names, all.blockers, all.records[iris], all.fields!.map(f => [f.id, f.label, f.type]).sort()], [{ artist: { [iris]: 'Iris Calloway' } }, [], { name: null }, [['artist', 'Artist', 'choice'], ['name', 'Name', 'text']]]);
  assert.deepEqual(await w.freeze([w.change('granite', 'artist', iris)]), { status: 'changed', message: 'Slow granite: Artist is Iris Calloway, which is only in the draft. Include Iris Calloway too, or leave Artist out.' });
  refused(await w.freeze([name('Iris Calloway')]), /^Nothing in this copy links to Iris Calloway\. Leave it out, or include what links to it\.$/);
});

test('an empty name stops a copy, whether it is new or cleared', async () => {
  const nobody = await w.person(null);
  await w.edit('ana', 'rain', { artist: nobody });
  refused(await w.freeze([w.change('rain', 'artist', nobody)]), /^A ladder for rain: what Artist links to has no Name yet\. Fill that in and include it, or leave Artist out\.$/);
  for (const blank of ['', '   ', null]) refused(await w.freeze([w.change('rain', 'artist', nobody), w.change(nobody, 'name', blank)]), /needs Name before it can go out\.$/);
  refused(await w.freeze([w.change('rain', 'artist', nobody), w.change(nobody, 'name', { not: 'text' })]), /Name isn’t text/);
  await w.edit('ana', 'rain', { artist: iris });
  assert.ok(!(await w.compare()).differences.some(d => d.recordId === nobody), 'nothing links to that one now');
});

let shared: string;
test('one artist goes out with two exhibitions, on every page that shows them, and only by name', async () => {
  await w.structure({ make: 'field', collection: artists, base: 1, label: 'Born in', type: 'text', shared: true });
  await w.structure({ make: 'field', collection: artists, base: 2, label: 'Taught by', type: 'choice', target: artists, shared: true });
  const teacher = await w.person('Hidden Teacher');
  await w.edit('ana', iris, { 'born-in': 'Secret Town', 'taught-by': teacher });
  const changes = [w.change('granite', 'artist', iris), w.change('rain', 'artist', iris), name('Iris Calloway')];
  assert.doesNotMatch(JSON.stringify(await w.compare()), /Secret Town|Hidden Teacher|born-in|taught-by/);
  for (const [field, value] of [['born-in', 'Secret Town'], ['taught-by', teacher]] as const) refused(await w.freeze([...changes, w.change(iris, field, value)]), /^The page design doesn’t show (Born in|Taught by), so this stays in the draft\.$/);

  const c = await w.made(await w.freeze(changes));
  assert.deepEqual(c.included.map(i => [i.kind, i.recordTitle, i.fieldId, i.before, i.after]), [[undefined, 'Slow granite', 'artist', null, iris], [undefined, 'A ladder for rain', 'artist', null, iris], ['Artist', 'Iris Calloway', 'name', null, 'Iris Calloway']]);
  assert.deepEqual([c.leftOut, c.names, c.pages.map(p => p.path).sort()], [[], { artist: { [iris]: 'Iris Calloway' } }, pages]);
  assert.deepEqual([(await stored(c.id)).linked, await w.one('SELECT fixed -> $2 FROM releases.candidates WHERE id = $1', c.id, 'schemas')], [{ [iris]: { name: 'Iris Calloway' } }, { exhibition: 2, [artists]: 3 }]);
  shared = (await w.publish(c)).activation!.releaseId;
  assert.deepEqual(await shown(), { '/': ['Iris Calloway', 'Iris Calloway'], '/exhibitions/granite': ['Iris Calloway'], '/exhibitions/rain': ['Iris Calloway'] });
  assert.doesNotMatch(JSON.stringify([await stored(c.id), await w.copy(c.id), ...await Promise.all(pages.map(w.visit))]), /Secret Town|Hidden Teacher/);
  // What is live of the artist, for whoever may read the name. The other fields aren’t in it, because they never go out.
  assert.deepEqual((await w.as('kit').served(iris)).map(x => x.body), [{ name: 'Iris Calloway' }]);
});

test('a corrected name stays in the draft until it is included, and then changes every page that shows it', async () => {
  await w.edit('jo', iris, { name: 'Iris Galloway' });
  await w.edit('ana', 'granite', { summary: 'Fewer blocks.' });
  const other = await w.publish(await w.made(await w.freeze([w.change('granite', 'summary', 'Fewer blocks.')])));
  assert.deepEqual(other.leftOut, [{ recordId: iris, recordTitle: 'Iris Calloway', kind: 'Artist', fieldId: 'name', changedBy: 'Jo' }]);
  assert.deepEqual([other.pages.map(p => p.path), (await shown())['/']], [['/exhibitions/granite'], ['Iris Calloway', 'Iris Calloway']]);

  const c = await w.made(await w.freeze([name('Iris Galloway')]));
  assert.deepEqual([c.included.map(i => [i.recordTitle, i.kind, i.before, i.after]), c.pages.map(p => p.path).sort()], [[['Iris Calloway', 'Artist', 'Iris Calloway', 'Iris Galloway']], pages]);
  // The name changes again after the approval. What was approved goes out.
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });
  await w.edit('jo', iris, { name: 'Iris G.' });
  assert.equal((await w.copy(c.id)).digest, c.digest);
  await w.publish(await w.copy(c.id));
  assert.deepEqual(await shown(), { '/': ['Iris Galloway', 'Iris Galloway'], '/exhibitions/granite': ['Iris Galloway'], '/exhibitions/rain': ['Iris Galloway'] });
  assert.equal((await w.copy(c.id)).leftOut.length, 0, 'it was the only difference then');
});

test('an earlier release brings its own names, and the drafts, the structure and its receipt stay', async () => {
  const drafts = await w.one('SELECT json_agg(e ORDER BY draft, revision) FROM edits e'), receipt = await w.one('SELECT operation FROM releases.activations WHERE site = $1 AND release = $2', w.SITE, shared) as string;
  const c = await w.made(await w.restore(shared));
  assert.deepEqual(c.included.map(i => [i.kind, i.recordTitle, i.fieldId, i.before, i.after, i.differsFromDraft]), [[undefined, 'Slow granite', 'summary', 'Fewer blocks.', w.fixtures['slow-granite']!.summary, true], ['Artist', 'Iris Galloway', 'name', 'Iris Galloway', 'Iris Calloway', true]]);
  await w.publish(c);
  assert.deepEqual((await shown())['/'], ['Iris Calloway', 'Iris Calloway']);
  assert.deepEqual(await w.one('SELECT json_agg(e ORDER BY draft, revision) FROM edits e'), drafts);
  assert.deepEqual((await w.compare()).differences.filter(d => d.recordId === iris).map(d => [d.live, d.draft]), [['Iris Calloway', 'Iris G.']]);
  assert.equal((await w.as('kit').operation(receipt)).status, 'applied');

  // From before there were artists: the links go, and the name with them.
  const before = await w.made(await w.restore(first));
  assert.deepEqual(before.included.map(i => [i.recordTitle, i.fieldId, i.after]), [['Slow granite', 'artist', null], ['A ladder for rain', 'artist', null]]);
  assert.deepEqual([before.names, 'linked' in await stored(before.id)], [{ artist: { [iris]: 'Iris Calloway' } }, false], 'what a link named is as it was served, not as the draft has it');
  await w.publish(before);
  assert.deepEqual(await shown(), { '/': [], '/exhibitions/granite': [], '/exhibitions/rain': [] });
  await w.publish(await w.made(await w.restore(shared)));
});

test('a copy holds exactly the artists its exhibitions link to', async () => {
  const oona = await w.person('Oona Blyth');
  await w.edit('ana', 'rain', { artist: oona });
  const both = await w.publish(await w.made(await w.freeze([w.change('rain', 'artist', oona), w.change(oona, 'name', 'Oona Blyth')])));
  assert.deepEqual((await stored(both.id)).linked, { [iris]: { name: 'Iris Calloway' }, [oona]: { name: 'Oona Blyth' } });
  await w.edit('ana', 'granite', { artist: null });
  const without = await w.publish(await w.made(await w.freeze([w.change('granite', 'artist', null)])));
  assert.deepEqual([(await stored(without.id)).linked, without.names], [{ [oona]: { name: 'Oona Blyth' } }, { artist: { [iris]: 'Iris Calloway' } }]);
  // One that went can’t slip back in without its name.
  await w.edit('ana', 'granite', { artist: iris });
  refused(await w.freeze([w.change('granite', 'artist', iris)]), /Artist is Iris G\., which is only in the draft/);
  // The release that brought the older name back was made after this one was written, so sending it is a choice, as for any field.
  const { corrected } = (await w.compare()).differences.find(d => d.recordId === iris)!;
  refused(await w.freeze([w.change('granite', 'artist', iris), name('Iris G.')]), /was corrected in t-\d+, after the draft’s Name was written/);
  await w.publish(await w.made(await w.freeze([w.change('granite', 'artist', iris), name('Iris G.', { replaces: corrected!.releaseId })])));
  assert.deepEqual((await shown())['/'], ['Iris G.', 'Oona Blyth']);
});

test('an exhibition that links to another names it by its own title in the same copy', async () => {
  const { field } = await w.structure({ make: 'field', collection: 'exhibition', base: 2, label: 'Next door', type: 'choice', target: 'exhibition', shared: true });
  assert.equal(field, 'next-door');
  await w.edit('ana', 'granite', { [field]: 'rain' });
  refused(await w.freeze([w.change('granite', field, 'rain')]), /doesn’t show Next door/);
  // A design with a place for it, as the site’s developer could write.
  const { code, design: { contract } } = w.base.design, design = { id: '1'.repeat(64), design: { contract: { id: 'quarry-steps', fields: { ...contract.fields, [field]: { type: 'choice' } } } },
    code: `${code.replace(/(\S+) as default/, '$1 as before')}
      const now = { ...${/(\S+) as default/.exec(code)![1]}, render(path, records, look) { const html = super.render(path, records, look), next = records[path.split('/')[2]]?.${JSON.stringify(field).replace(/.*/, '[$&]')}; return html && next ? html.replace('</main>', \`<p>Next door: \${look(${JSON.stringify(field)}, next).label}</p></main>\`) : html; } };
      Object.setPrototypeOf(now, ${/(\S+) as default/.exec(code)![1]}); export default now;` };
  const as = (who: string) => w.as(who, { design });
  const send = async (changes: object[]) => as('jo').freeze({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), changes: changes as never, note: '', design: design.id });
  const r = await send([w.change('granite', field, 'rain')]);
  assert.equal(r.status, 'frozen', JSON.stringify(r));
  const { candidate: c } = await as('kit').candidate((r as { candidateId: string }).candidateId) as { candidate: any };
  assert.deepEqual([c.names, c.included.map((i: any) => i.kind)], [{ [field]: { rain: 'A ladder for rain' } }, [undefined]]);
  assert.match((await as('kit').page(c.id, 'after', '/exhibitions/granite'))!, /Next door: A ladder for rain/);
  await w.edit('ana', 'rain', { title: 'A ladder for more rain' });
  const renamed = await send([w.change('granite', field, 'rain'), w.change('rain', 'title', 'A ladder for more rain')]) as { candidateId: string };
  assert.match((await as('kit').page(renamed.candidateId, 'after', '/exhibitions/granite'))!, /Next door: A ladder for more rain/);
  // One that isn’t out yet has to come along, and be fit to.
  await w.exhibition('third', { ...w.fixtures['slow-granite']!, title: 'Third' });
  await w.edit('ana', 'granite', { [field]: 'third' });
  refused(await send([w.change('granite', field, 'third')]) as never, /^Slow granite: Next door is Third, which is only in the draft\./);
});

test('content and copies from before are read as they were stored, to the byte', async () => {
  const rows = (await w.admin.query('SELECT x.id, x.digest, x.bundle, x.fixed, c.hash, c.body FROM releases.candidates x JOIN releases.contents c ON c.hash = x.content ORDER BY x.n')).rows;
  assert.ok(rows.length > 8);
  for (const r of rows) {
    assert.equal(sha256(canonical(JSON.parse(r.body))), r.hash, r.id);
    assert.equal(r.digest, `sha256:${sha256(canonical({ site: w.SITE, bundle: r.bundle, fixed: r.fixed }))}`, r.id);
  }
});
