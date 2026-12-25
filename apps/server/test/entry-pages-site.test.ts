import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { Broken } from '../src/project.ts';
import { ask, asServer, bring, coded, field, fixtures, freeze, goes, kit, make, me, on, out, owner, publish, revision, save, SITE, site, stages, state, structure, update, visit, WORKS } from './entry-pages-kit.ts';

// Pages for a collection that an owner makes in the admin: docs/architecture/01d-pages-for-any-collection.md. Quarry Steps, with artists that it links to first, and projects of its own that were never on it.
let artists = '', named = '', iris = '', rain = '', name = '', table = '', bench = '', at = '';
test('a site whose artists were only names gets a page for each, once its code asks for them', { timeout: 60_000 }, async () => {
  ({ collection: artists } = await structure({ make: 'collection', label: 'Artist', plural: 'Artists', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' }));
  named = JSON.parse(await asServer('SELECT read_schema($1, $2)', SITE, me)).collections.find((c: any) => c.id === artists).nameField;
  await field(artists, 'About', { type: 'long-text' }); revision.set('exhibition', 1); await field('exhibition', 'Artist', { type: 'choice', target: artists, ready: 'artist' });
  iris = await make(artists, { [named]: 'Iris Calloway', about: 'Cuts lamps out of paper.' }); rain = await make('exhibition', { ...fixtures['a-ladder-for-rain'], artist: iris });
  await publish(); assert.match(String(await visit(`/exhibitions/${rain}`)), /Iris Calloway/); assert.equal(await visit('/artists/iris-calloway'), 404);

  const text = await bring(at = coded(WORKS(artists), 'work, all, people'));
  assert.match(text, /New: a page for each of Artists, at \/artists\/…\./); assert.match(text, /New: a page for each of Portfolio, at \/work\/…\./); assert.match(text, /There is no collection with the ID portfolio here, so nothing of it shows yet\./);
  const { draws } = (await on.http('GET', '/api/installation', { cookie: owner })).json.site; assert.deepEqual(Object.fromEntries(draws.map((d: any) => [d.id, [d.path, ...d.fields.map((f: any) => f.id)]])), { [artists]: ['/artists', 'about'], portfolio: ['/work', 'client', 'story', 'fee', 'made-by'] }, 'the admin draws the same');
  assert.equal(await visit('/artists/iris-calloway'), 404, 'nothing is out before someone publishes it');
  const c = await publish(); assert.deepEqual(c.pages.map((p: any) => p.path).filter((p: string) => /artists|work/.test(p)).sort(), ['/artists/iris-calloway', '/work']);
  assert.equal(await visit('/artists/iris-calloway'), '<h1>Iris Calloway</h1><div>Cuts lamps out of paper.</div>'); assert.equal(await visit('/work'), '<ul><li>Soon</li></ul>'); assert.match(String(await visit(`/exhibitions/${rain}`)), /Iris Calloway/);
});

test('a collection that the code asked for before it was made has its pages without a restart', async () => {
  const made = await structure({ make: 'collection', label: 'Portfolio', plural: 'Portfolio pieces', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' }); assert.equal(made.collection, 'portfolio');
  name = JSON.parse(await asServer('SELECT read_schema($1, $2)', SITE, me)).collections.find((c: any) => c.id === 'portfolio').nameField;
  assert.equal(await field('portfolio', 'Client'), 'client'); assert.equal(await field('portfolio', 'Story', { type: 'long-text' }), 'story'); assert.equal(await field('portfolio', 'Fee', { shared: false }), 'fee'); assert.equal(await field('portfolio', 'Made by', { type: 'choice', target: artists }), 'made-by'); await field('portfolio', 'Notes');
  table = await make('portfolio', { [name]: 'The Long Table', client: 'Ninefold Yard', story: 'Oak & <iron>.', fee: '£900', notes: 'Ring Kit.', 'made-by': iris }); bench = await make('portfolio', { [name]: 'Café bench' });

  const { differences } = await ask('compare', { destinationId: 'test' }), mine = differences.filter((d: any) => d.recordId === table).map((d: any) => d.fieldId).sort();
  assert.deepEqual(mine, ['client', 'made-by', name, 'story'].sort(), 'neither what no page uses, nor what only owners see');
  for (const secret of ['fee', 'notes']) { const no = await freeze([[table, name, 'The Long Table'], [table, secret, secret === 'fee' ? '£900' : 'Ring Kit.']]); assert.equal(no.status, 'changed'); assert.match(no.message, secret === 'fee' ? /Only owners can see Fee, so it never goes out\./ : /doesn’t show Notes/); }
  const nameless = await freeze([[table, 'client', 'Ninefold Yard']]); assert.match(nameless.message, /The Long Table needs Name, which is only in the draft\. Include it, or leave The Long Table out of Test site\./);
  const c = await publish(); assert.deepEqual(c.pages.map((p: any) => p.path).sort(), ['/work', '/work/cafe-bench', '/work/the-long-table']);
  assert.equal(await visit('/work/the-long-table'), '<article><h1>The Long Table</h1><p>Ninefold Yard</p><div>Oak &amp; &lt;iron&gt;.</div><span></span><b>Iris Calloway</b></article>');
  assert.equal(await visit('/work'), '<ul><li><a href="/work/cafe-bench">Café bench</a></li><li><a href="/work/the-long-table">The Long Table</a></li></ul>');
  const kept = (await on.admin.query('SELECT body::text FROM releases.contents')).rows.map(r => r.body).join(); assert.doesNotMatch(kept, /£900|Ring Kit/, 'and nothing of them is kept with a release');
});

test('another name is another address: the review says which goes, and two with one address are refused', async () => {
  await save(table, { [name]: 'The Longest Table' });
  const no = await freeze('all'); assert.equal(no.status, 'changed'); assert.deepEqual(no.removes.map((p: any) => p.path), ['/work/the-long-table']);
  await publish('all', { removes: ['/work/the-long-table'] }); assert.match(String(await visit('/work/the-longest-table')), /The Longest Table/); assert.equal(await visit('/work/the-long-table'), 404);
  await save(bench, { [name]: 'the longest table!' }); const twice = await freeze('all', { removes: ['/work/cafe-bench'] });
  assert.equal(twice.status, 'changed'); assert.match(twice.message, /Two pages have the address \/work\/the-longest-table: The Longest Table and the longest table!\. Give one of them another\./); await save(bench, { [name]: 'Café bench' });
});

test('an earlier release brings the pages it had, and a shared name is corrected once for all', async () => {
  await save(iris, { [named]: 'Iris Callow' }); const c = await publish('all', { removes: ['/artists/iris-calloway'] });
  assert.deepEqual(c.pages.map((p: any) => p.path).sort(), ['/artists/iris-callow', '/work/the-longest-table', `/exhibitions/${rain}`, '/'].sort(), 'every page that shows the name'); assert.match(String(await visit('/work/the-longest-table')), /<b>Iris Callow<\/b>/);
  const releases = (await on.admin.query('SELECT release FROM releases.activations ORDER BY generation')).rows.map(r => r.release);
  const back = await ask('restore', { operationId: randomUUID(), destinationId: 'test', releaseId: releases[2], part: 'all', expectedGeneration: releases.length - 1, note: '', removes: ['/artists/iris-callow', '/work/cafe-bench', '/work/the-longest-table'] });
  assert.equal(back.status, 'frozen', JSON.stringify(back)); await goes(back.candidateId); assert.equal(await visit('/work'), '<ul><li>Soon</li></ul>'); assert.match(String(await visit('/artists/iris-calloway')), /Iris Calloway/); assert.equal(await visit('/work/the-longest-table'), 404);
  await publish('all', { removes: ['/artists/iris-calloway'] }); assert.match(String(await visit('/work/the-longest-table')), /Iris Callow</);
});

test('who may not read a collection can’t open or approve a copy with it, and hears nothing of it', async () => {
  const accounts = identityPool(state.database); const other = await addPerson(accounts, state.secret, kit); await accounts.end();
  await on.admin.query("INSERT INTO releases.grants (site, destination, actor, action) SELECT $1, 'test', $2, a FROM unnest('{prepare,approve,publish}'::text[]) a", [SITE, other]).catch((e: Error) => { throw new Error(`grants: ${e.message}`); });
  const theirs = await on.signIn(kit); await save(table, { client: 'Someone else' }); const made = await freeze('all'); assert.equal(made.status, 'frozen');
  const seen = await on.http('POST', '/api/release/candidate', { cookie: theirs, body: { candidateId: made.candidateId } }); assert.doesNotMatch(seen.text, /Someone else|Longest/); assert.notEqual(seen.json?.status, 'ready');
});

test('what the code asks for that means something else here is refused with its line', async () => {
  const refused = async (project: string) => { try { await update(project); } catch (error) { if (error instanceof Broken) return error.problems.map(p => p.says); throw error; } return []; };
  assert.match((await refused(coded(WORKS(artists).replace("works.text('client')", "works.date('client')"), 'work, all, people')))[0]!, /asks for client of Portfolio pieces as a date, and on this site it is one line of text/);
  assert.match((await refused(coded(WORKS(artists).replace("works.text('client')", "works.longText('about')").replace("artists.longText('about').unlessEmpty(s => html`<div>${s}</div>`)", "'x'"), 'work, all, people')))[0]!, /asks for about of Portfolio pieces, and on this site that is a field of something else/);
  const said = await bring(coded(WORKS(artists).replace(/export const (work|people) = .*\n?/g, '').replace('<a href="${address}">${title}</a>', () => '${title}'), 'all'));
  assert.match(said, /Portfolio pieces have no pages of their own any more\./); assert.match(said, /The pages no longer show Artists, and those have no pages of their own any more\. Everything in it stays\./);
  const { serving, design } = await ask('compare', { destinationId: 'test' }); const no = await ask('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', design: design.next, changes: [] });
  assert.equal(no.status, 'changed'); assert.ok(no.removes.some((p: any) => p.path === '/work/the-longest-table'), 'taking the pages away is asked about like any other');
});

test('a collection that only owners can see has no pages, whatever the code asks for', async () => {
  const { collection } = await structure({ make: 'collection', label: 'Lender', plural: 'Lenders', nameLabel: 'Name', seenBy: 'owners', keptBy: 'owners' }), about = await field(collection, 'Address');
  const lender = JSON.parse(await asServer('SELECT read_schema($1, $2)', SITE, me)).collections.find((c: any) => c.id === collection).nameField, id = await make(collection, { [lender]: 'Quiet Loans', [about]: '1 Hidden Lane' });
  const text = await bring(coded(`const lenders = collection('${collection}', { label: 'Lender' });\nexport const all = page('works', '/work', 'Work', html\`<ul>\${lenders.each(html\`<li>\${title} \${lenders.text('${about}')}</li>\`, { none: html\`<li>Nobody</li>\` })}</ul>\`);`, 'all'));
  assert.match(text, /Only owners can see Lenders, so they have no pages and are in no list\. A name still shows where something links to it\./);
  assert.ok(!(await ask('compare', { destinationId: 'test' })).differences.some((d: any) => d.recordId === id)); const no = await freeze([[id, lender, 'Quiet Loans']]); assert.equal(no.status, 'changed'); assert.match(no.message, /The page design doesn’t show Lenders/);
  const { serving, design } = await ask('compare', { destinationId: 'test' }), at = (await fetch(new URL('/work', site.origin))).status; assert.equal(at, 200);
  const gone = await ask('freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', design: design.next, changes: [] }); await publish([], { removes: gone.removes.map((p: any) => p.path) });
  assert.equal(await visit('/work'), '<ul><li>Nobody</li></ul>');
});

test('it goes from Test to Production with its design, and a name that was corrected there stays', { timeout: 60_000 }, async () => {
  let stop = async () => {};
  try {
    assert.match(await bring(at), /New: a page for each of Artists/); const look = await ask('compare', { destinationId: 'test' }); assert.ok(look.design.next); await publish('all');
    const { across, there, stop: end } = await stages(); stop = end;
    await across(); assert.equal(await there('/artists/iris-callow'), '<h1>Iris Callow</h1><div>Cuts lamps out of paper.</div>'); assert.match(String(await there('/work')), /The Longest Table/);

    const now = await ask('compare', { destinationId: 'production' }), fixed = await ask('freeze', { operationId: randomUUID(), destinationId: 'production', expectedGeneration: now.serving.generation, note: '', removes: ['/artists/iris-callow'], changes: [{ recordId: iris, fieldId: named, value: 'Iris C.' }] }); assert.equal(fixed.status, 'frozen', JSON.stringify(fixed)); await out(fixed.candidateId, 'production');
    await save(iris, { about: 'Cuts lamps.' }); await goes((await freeze([[iris, 'about', 'Cuts lamps.']])).candidateId);
    const b = await across(); assert.deepEqual([b.goes, b.kept, b.choose].map((l: any[]) => l.map(x => x.fieldId)), [['about'], [named], []]); assert.equal(await there('/artists/iris-c'), '<h1>Iris C.</h1><div>Cuts lamps.</div>');
  } finally { await stop(); }
});
