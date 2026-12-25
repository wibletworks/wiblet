import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Broken } from '../src/project.ts';
import { ask, asServer, bring, coded, collection, field, fixtures, freeze, make, on, out, publish, revision, save, SITE, stages, structure, update, visit } from './entry-pages-kit.ts';

// What becomes of an owner’s collection when the site’s code asks for something else of it: docs/architecture/01d-pages-for-any-collection.md.
const CODE = ({ about = true, people = true, extra = '' } = {}) => `const works = collection('portfolio', { label: 'Portfolio item', plural: 'Portfolio' }), makers = collection('maker', { label: 'Maker' });
export const work = works.pages('/work', html\`<h1>\${title}</h1>${extra}<p>\${works.text('client')}</p><b>\${works.choice('made-by', 'maker')}</b><i>\${works.choice('shown-in', 'exhibition')}</i>\`);
${people ? `export const people = makers.pages('/makers', html\`<h1>\${title}</h1>${about ? "<p>\${makers.longText('about')}</p>" : ''}\`);` : ''}`;
const code = (more: Parameters<typeof CODE>[0] = {}) => coded(CODE(more), more.people === false ? 'work' : 'work, people');
const content = async () => (await on.admin.query("SELECT c.body::text AS b FROM releases.activations a JOIN releases.bundles b ON b.hash = a.bundle JOIN releases.contents c ON c.hash = b.manifest::json ->> 'content' WHERE a.destination = 'test' ORDER BY a.generation DESC LIMIT 1")).rows[0].b as string;
const lines = (c: any) => c.included.map((i: any) => [i.recordTitle, i.fieldId, i.before, i.after]);
/** What a copy with the site’s newest design has, once the pages it takes away are agreed to. */
async function copy(changes: Parameters<typeof freeze>[0] = []) { let r = await freeze(changes); if (r.removes) r = await freeze(changes, { removes: r.removes.map((p: any) => p.path) }); assert.equal(r.status, 'frozen', JSON.stringify(r)); return (await ask('candidate', { candidateId: r.candidateId })).candidate; }

let works = { id: '', name: '' }, makers = { id: '', name: '' }, iris = '', table = '', rain = '', s: Awaited<ReturnType<typeof stages>> | undefined; after(() => s?.stop());
test('what the code stops asking for leaves the site as a change that somebody reads, and never comes back by itself', { timeout: 60_000 }, async () => {
  makers = await collection('Maker', 'Makers'); await field('maker', 'About', { type: 'long-text' }); works = await collection('Portfolio', 'Portfolio pieces'); await field('portfolio', 'Client'); await field('portfolio', 'Made by', { type: 'choice', target: 'maker' }); await field('portfolio', 'Shown in', { type: 'choice', target: 'exhibition' });
  revision.set('exhibition', 1); await field('exhibition', 'Artist', { type: 'choice', target: 'maker', ready: 'artist' });
  iris = await make('maker', { [makers.name]: 'Iris Calloway', about: 'Cuts lamps out of paper.' }); table = await make('portfolio', { [works.name]: 'The Long Table', client: 'Ninefold Yard', 'made-by': iris });
  await bring(code()); await publish(); assert.equal(await visit('/makers/iris-calloway'), '<h1>Iris Calloway</h1><p>Cuts lamps out of paper.</p>');

  await bring(code({ about: false })); const less = await copy(); assert.deepEqual(lines(less), [['Iris Calloway', 'about', 'Cuts lamps out of paper.', null]], 'whoever reviews it is told');
  await out(less.id, 'test'); assert.equal(await visit('/makers/iris-calloway'), '<h1>Iris Calloway</h1>'); assert.doesNotMatch(await content(), /Cuts lamps/, 'and nothing of it stays behind');
  await save(iris, { about: 'Not for anyone yet.' }); await bring(code());
  const { differences } = await ask('compare', { destinationId: 'test' }); assert.deepEqual(differences.map((d: any) => [d.recordTitle, d.fieldId, d.live, d.draft]), [['Iris Calloway', 'about', null, 'Not for anyone yet.']], 'it is asked about like any other');
  const without = await copy(); assert.deepEqual(lines(without), []); await out(without.id, 'test'); assert.equal(await visit('/makers/iris-calloway'), '<h1>Iris Calloway</h1><p></p>');
  await publish(); assert.equal(await visit('/makers/iris-calloway'), '<h1>Iris Calloway</h1><p>Not for anyone yet.</p>');
  // Nobody touches the draft meanwhile, so nobody corrected anything.
  await bring(code({ about: false })); await out((await copy()).id, 'test'); await bring(code()); await out((await copy()).id, 'test');
  const again = (await ask('compare', { destinationId: 'test' })).differences; assert.deepEqual(again.map((d: any) => [d.fieldId, d.live, d.corrected]), [['about', null, undefined]]); await publish([[iris, 'about', 'Not for anyone yet.']]);
});

test('an earlier design that comes back takes along only what it shows', async () => {
  const releases = (await on.admin.query('SELECT release FROM releases.activations ORDER BY generation')).rows.map(r => r.release as string);
  const back = await ask('restore', { operationId: randomUUID(), destinationId: 'test', releaseId: releases[2], part: 'design', expectedGeneration: releases.length - 1, note: '', removes: [] }); assert.equal(back.status, 'frozen', JSON.stringify(back));
  const { candidate } = await ask('candidate', { candidateId: back.candidateId }); assert.deepEqual(lines(candidate), [['Iris Calloway', 'about', 'Not for anyone yet.', null]]); await out(candidate.id, 'test'); assert.equal(await visit('/makers/iris-calloway'), '<h1>Iris Calloway</h1>');
});

test('an entry whose pages go is a name again, and a correction of that shows', async () => {
  rain = await make('exhibition', { ...fixtures['a-ladder-for-rain'], artist: iris }); await publish();
  await bring(code({ people: false })); const c = await copy(); assert.deepEqual(c.removes.map((p: any) => p.path), ['/makers/iris-calloway']); assert.deepEqual(lines(c), [['Iris Calloway', 'about', 'Not for anyone yet.', null]]); await out(c.id, 'test');
  assert.deepEqual(JSON.parse(await content()).linked, { [iris]: { [makers.name]: 'Iris Calloway' } }); assert.match(String(await visit('/work/the-long-table')), /<b>Iris Calloway<\/b>/);
  await save(iris, { [makers.name]: 'Iris Callow' }); await publish(); assert.match(String(await visit('/work/the-long-table')), /<b>Iris Callow<\/b>/); assert.match(String(await visit(`/exhibitions/${rain}`)), /Iris Callow</);
});

test('an update is tried with what entries really hold and link to', async () => {
  await save(table, { 'shown-in': rain }); assert.match(await bring(code({ extra: '<i>one</i>' })), /Different, with the same content: .*\/work\/the-long-table/);
  const other = await make('portfolio', { [works.name]: 'the long table' }), r = await update(code({ extra: '<i>two</i>' })); assert.ok('plan' in r); await save(other, { [works.name]: 'Bench' });
  const { planned } = await import('../src/update.ts'); assert.match(planned(r.plan), /Two pages have the address \/work\/the-long-table: The Long Table and the long table\. Give one of them another\. Until then only one of them can go out\./, 'a draft of somebody’s doesn’t stop it');
  const refused = async (project: string) => { try { await update(project); } catch (error) { if (error instanceof Broken) return error.problems.map(p => p.says); throw error; } return []; };
  assert.deepEqual(await refused(coded(CODE().replace("choice('made-by', 'maker')", "choice('made-by', 'portfolio')"), 'work, people')), ['The code says that made-by of Portfolio pieces leads to portfolio, and on this site it leads to maker.']);
  assert.deepEqual(await refused(coded("const journal = collection('journal', { label: 'Journal' });\nexport const day = journal.pages('/journal', html`<h1>${title}</h1><p>${journal.text('client')}</p>`);", 'day')), ['The code asks for client of Journals, and on this site that is a field of something else.'], 'nobody could ever add it there');
});

test('what an owner puts away stays on the site until somebody takes it off, one page at a time', { timeout: 60_000 }, async () => {
  await bring(code()); await publish(); const put = (what: object) => structure({ ...what, base: revision.get((what as { collection: string }).collection) }), rows = async () => (await ask('compare', { destinationId: 'test' })).differences.map((d: any) => [d.recordTitle, d.fieldId, d.live, d.draft, d.away]);
  await put({ make: 'away', collection: 'portfolio', field: 'client' }); assert.deepEqual(await rows(), [['The Long Table', 'client', 'Ninefold Yard', null, true]]); assert.match(String(await visit('/work/the-long-table')), /Ninefold Yard/);
  assert.deepEqual((await ask('still', { collection: 'portfolio', field: 'client' })).stages.map((x: any) => [x.count, x.titles]), [[1, ['The Long Table']]]);
  await out((await copy([[table, 'client', null]])).id, 'test'); assert.doesNotMatch(await content(), /Ninefold Yard/); assert.match(String(await visit('/work/the-long-table')), /<p><\/p>/);
  assert.match(await bring(code({ extra: '<i>three</i>' })), /client of Portfolio pieces was put away here, so nothing new shows in its place\. An owner can bring it back\./); await publish([]);
  await put({ make: 'back', collection: 'portfolio', field: 'client' }); assert.deepEqual(await rows(), [['The Long Table', 'client', null, 'Ninefold Yard', undefined]]); await publish();

  // With a whole collection go the fields that link to it. Each page is still somebody’s to take off.
  revision.set('exhibition', Number(await asServer('SELECT revision::text FROM newest($1, $2)', SITE, 'exhibition'))); await put({ make: 'away', collection: 'maker', links: ['artist', 'made-by'] });
  assert.deepEqual((await rows()).map((r: any) => [r[0], r[1], r[4]]).sort(), [['Iris Callow', makers.name, true], [fixtures['a-ladder-for-rain'].title, 'artist', true], ['The Long Table', 'made-by', true]].sort());
  assert.deepEqual((await ask('still', { collection: 'maker' })).stages.map((x: any) => x.count), [3]); assert.match(String(await visit('/makers/iris-callow')), /Not for anyone yet/);
  const no = await freeze([[iris, makers.name, 'Iris Callow']]); assert.equal(no.status, 'changed'); assert.match(no.message, /was put away, so it can only be taken off/);
  const one = await copy([[iris, makers.name, null]]); assert.deepEqual(one.removes.map((p: any) => p.path), ['/makers/iris-callow']); assert.deepEqual(one.included.map((i: any) => [i.fieldId, i.before, i.after, i.stays]), [[makers.name, 'Iris Callow', null, true], ['about', 'Not for anyone yet.', null, undefined]], 'the name stays where something links to it, and the copy says so');
  await out(one.id, 'test'); assert.equal(await visit('/makers/iris-callow'), 404); assert.match(String(await visit('/work/the-long-table')), /<b>Iris Callow<\/b>/, 'what links to it says its name until that goes too');
  assert.deepEqual((await rows()).map((r: any) => r[1]).sort(), ['artist', 'made-by']); const unrelated = await copy([[rain, 'summary', 'Another line.']]); assert.deepEqual(unrelated.pages.map((p: any) => p.path), [`/exhibitions/${rain}`]); await out(unrelated.id, 'test'); assert.equal(await visit('/makers/iris-callow'), 404, 'nothing new of it goes out, whatever else does');
  assert.match(await bring(code({ extra: '<i>four</i>' })), /Makers were put away here, so nothing new of it goes out\. An owner can bring it back\./); await publish(); assert.doesNotMatch(await content(), /Iris/); assert.deepEqual(await rows(), []);
  revision.set('maker', Number(await asServer('SELECT revision::text FROM newest($1, $2)', SITE, 'maker'))); await put({ make: 'back', collection: 'maker' }); await publish(); assert.match(String(await visit('/makers/iris-callow')), /Not for anyone yet/); assert.match(String(await visit('/work/the-long-table')), /<b>Iris Callow<\/b>/);
});

test('it is brought to Production beside what that keeps, and what has no place there any more is agreed to', { timeout: 60_000 }, async () => {
  await bring(code()); await publish('all'); s = await stages();
  await s.across(); assert.match(String(await s.there('/work/the-long-table')), new RegExp(`<b>Iris Callow</b><i>${fixtures['a-ladder-for-rain'].title}</i>`));
  const kept = await freeze([[rain, 'summary', 'Corrected in Production.']], {}, undefined, 'production'); assert.equal(kept.status, 'frozen', JSON.stringify(kept)); await out(kept.candidateId, 'production');
  await save(table, { client: 'Someone new' }); await publish([[table, 'client', 'Someone new']]); const b = await s.across(); assert.deepEqual([b.exact, b.wrong], [false, []]); assert.match(String(await s.there('/work/the-long-table')), /Someone new/);

  // Production has words of its own there. The design that comes has no place for them.
  const own = await freeze([[iris, 'about', 'Said only in Production.']], {}, undefined, 'production'); assert.equal(own.status, 'frozen', JSON.stringify(own)); await out(own.candidateId, 'production');
  await bring(code({ about: false })); await publish([]); const asked = await s.between({ choices: [{ recordId: iris, fieldId: 'about', take: 'target' }] });
  assert.deepEqual(asked.drops.map((d: any) => [d.recordTitle, d.fieldId]), [['Iris Callow', 'about']]);
  await s.across({ choices: [{ recordId: iris, fieldId: 'about', take: 'target' }] }); assert.equal(await s.there('/makers/iris-callow'), '<h1>Iris Callow</h1>');
});

test('a stage that kept its own design gets the pages with the one that has them', { timeout: 180_000 }, async () => {
  s ??= await stages(); const noor = await make('maker', { [makers.name]: 'Noor Hale', about: 'Glass.' }), releases = async () => (await on.admin.query("SELECT release FROM releases.activations WHERE destination = 'production' ORDER BY generation")).rows.map(r => r.release as string);
  await bring(code({ people: false })); await out((await copy()).id, 'test'); await s.across(); assert.equal(await s.there('/makers/iris-callow'), 404); assert.ok((await releases()).length);
  await bring(code()); await publish(); assert.match(await content(), /Glass\./);
  await save(table, { client: 'Kept design' }); await publish(); await s.across({ design: 'target' }); assert.equal(await s.there('/makers/noor-hale'), 404); assert.match(String(await s.there('/work/the-long-table')), /Kept design/);
  const b = await s.between({ design: 'source' }); assert.deepEqual([b.kept, b.choose].map(l => l.map((x: any) => x.fieldId)), [['summary'], []], 'only what was corrected there stays, and Production took nothing away'); await s.across({ design: 'source' }); assert.equal(await s.there('/makers/noor-hale'), '<h1>Noor Hale</h1><p>Glass.</p>');

  // And the other way round: Test shows no makers any more, and Production still does.
  await bring(code({ people: false })); await save(table, { client: 'Only this' }); await publish('all', { removes: ['/makers/iris-callow', '/makers/noor-hale'] }); const kept = await s.across({ design: 'target' });
  assert.deepEqual([kept.goes.map((x: any) => x.fieldId), kept.removes, kept.drops], [['client'], [], []]); assert.equal(await s.there('/makers/noor-hale'), '<h1>Noor Hale</h1><p>Glass.</p>'); assert.match(String(await s.there('/work/the-long-table')), /Only this/);
  await bring(code()); await save(table, { client: 'Both again' }); await publish(); await s.across();

  // Put away and taken off Test, while something still links there. It goes from Production whole too, and not emptied.
  revision.set('maker', Number(await asServer('SELECT revision::text FROM newest($1, $2)', SITE, 'maker'))); await structure({ make: 'away', collection: 'maker', base: revision.get('maker'), links: ['artist', 'made-by'] });
  await publish([[iris, makers.name, null], [noor, makers.name, null]], { removes: ['/makers/iris-callow', '/makers/noor-hale'] }); const gone = await s.between(); assert.deepEqual([gone.exact, gone.removes.map((p: any) => p.path).sort()], [false, ['/makers/iris-callow', '/makers/noor-hale']]);
  await s.across(); assert.equal(await s.there('/makers/iris-callow'), 404); assert.match(String(await s.there('/work/the-long-table')), /<b>Iris Callow<\/b>/); assert.equal((await freeze([])).status, 'changed', 'and there is nothing left to send');
  // Back on Test, and nobody touched Production, so there is nothing to choose. One with only a name comes and goes like the others.
  await structure({ make: 'back', collection: 'maker', base: revision.get('maker') }); await save(noor, { about: null }); await save(table, { 'made-by': noor }); await publish(); const again = await s.between(); assert.deepEqual([again.choose, again.kept.map((x: any) => x.fieldId)], [[], ['summary']]); await s.across(); assert.equal(await s.there('/makers/noor-hale'), '<h1>Noor Hale</h1><p></p>');
  await structure({ make: 'away', collection: 'maker', base: revision.get('maker'), links: ['artist', 'made-by'] }); await publish([[noor, makers.name, null]], { removes: ['/makers/noor-hale'] });
  await s.across(); assert.equal(await s.there('/makers/noor-hale'), 404); assert.match(String(await s.there('/work/the-long-table')), /<b>Noor Hale<\/b>/); assert.equal((await s.between()).nothing, true); await structure({ make: 'back', collection: 'maker', base: revision.get('maker') }); await publish();
});

test('a link that no page shows offers nothing, and an owner’s own field of another kind stops nothing', async () => {
  revision.set('portfolio', Number(await asServer('SELECT revision::text FROM newest($1, $2)', SITE, 'portfolio'))); await field('portfolio', 'Lent by', { type: 'choice', target: 'maker', shared: false }); await field('portfolio', 'Helped by', { type: 'choice', target: 'maker' }); await field('portfolio', 'Year', { type: 'date', shared: false });
  await bring(code({ people: false })); await out((await copy()).id, 'test'); const kim = await make('maker', { [makers.name]: 'Kim Vale' }); await save(table, { 'lent-by': kim, 'helped-by': kim });
  assert.deepEqual((await ask('compare', { destinationId: 'test' })).differences.map((d: any) => d.recordTitle), []);
});
