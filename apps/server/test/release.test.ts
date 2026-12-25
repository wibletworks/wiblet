import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE, world, type World } from './release-world.ts';

let w: World;
before(async () => { w = await world('release'); });
after(async () => { await w?.stop(); });
const refused = (r: { status: string; message?: string }, words: RegExp) => { assert.equal(r.status, 'changed', JSON.stringify(r)); assert.match(r.message!, words); };

test('an empty destination serves an empty site, and a first release goes out through the ordinary steps', async () => {
  assert.deepEqual([(await w.visit('/exhibitions')).status, (await w.visit('/exhibitions/tides')).status], [200, 404]);
  const c = await w.seed();
  assert.equal(c.base.releaseId, 't-0');
  assert.equal(c.activation!.releaseId, 't-1');
  assert.deepEqual([c.activation!.check.state, c.activation!.by, c.approval!.by, c.preparedBy], ['matched', 'Kit', 'Kit', 'Jo']);
  assert.match((await w.visit('/exhibitions/tides')).text, /5 February.*Alex Lee|Alex Lee.*5 February/s);
});

test('correcting a date sends out only the date, on the page and in the list, and leaves others’ work in the draft', async () => {
  await w.edit('ana', 'tides', { summary: 'Unfinished words nobody has approved.', cover: { asset: 'tide-lines-red', alt: 'Two dark lines above a red sea.' } });
  await w.edit('jo', 'tides', { opens: '2027-02-12' });
  const all = (await w.as('jo').compare({ recordId: 'tides', destinationId: 'test' }))!;
  assert.deepEqual(all.differences.map(d => [d.fieldId, d.changedBy]), [['opens', 'Jo'], ['cover', 'Ana'], ['summary', 'Ana']]);
  assert.deepEqual(all.differences.map(d => [d.mine, d.others]), [[true, undefined], [undefined, ['Ana']], [undefined, ['Ana']]], 'only what is wholly theirs counts as their own');
  const c = await w.frozen([w.change('tides', 'opens', '2027-02-12')], { note: 'New date' });
  assert.deepEqual(c.included.map(i => [i.fieldId, i.before, i.after, i.differsFromDraft]), [['opens', '2027-02-05', '2027-02-12', false]]);
  assert.deepEqual(c.leftOut.map(l => l.fieldId), ['cover', 'summary']);
  assert.deepEqual(c.pages.map(x => x.path).sort(), ['/', '/exhibitions', '/exhibitions/tides'], 'Banks’ own page doesn’t change');
  assert.match((await w.visit('/exhibitions/tides')).text, /5 February/, 'visitors see no change yet');

  const before = new Map(await Promise.all(c.pages.map(async x => [x.path, (await w.visit(x.path)).text] as const)));

  assert.deepEqual((await w.as('kit').waiting('test'))!.map(x => [x.candidateId, x.changes, x.note, x.approved, x.mayApprove]), [[c.id, 1, 'New date', false, true]]);
  assert.deepEqual((await w.as('jo').waiting('test'))!.map(x => x.mayApprove), [false], 'whoever wrote it, however they are called');

  // Everything moves on after the approval: a field, the artist and the picture.
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });
  assert.deepEqual((await w.as('kit').waiting('test'))!.map(x => [x.approved, x.mayApprove]), [[true, false]]);
  await w.edit('jo', 'tides', { title: 'Tides, again', artist: 'sam-ray', opens: '2027-03-01', cover: { asset: 'river-banks', alt: 'Something else.' } });
  const approved = await w.copy(c.id);
  assert.equal(approved.digest, c.digest);
  const out = await w.publish(approved);
  assert.equal(out.activation!.check.state, 'matched');
  assert.deepEqual(await w.as('kit').waiting('test'), []);
  // Byte for byte the pages visitors had, with Tides' new date and nothing else. The list goes by opening date, so Tides moves below Banks.
  const dated = (html: string) => html.replaceAll('>5 February', '>12 February'), cards = (html: string) => html.split(/(?=<li>)|(?<=<\/li>)/);
  for (const path of ['/', '/exhibitions/tides']) assert.equal((await w.visit(path)).text, dated(before.get(path)!), path);
  assert.deepEqual(cards((await w.visit('/exhibitions')).text).sort(), cards(before.get('/exhibitions')!).map(x => x.includes('/exhibitions/tides') ? dated(x) : x).sort());
  assert.equal((await w.draft('tides')).title, 'Tides, again', 'the newer draft is as it was');
});

test('a picture goes out framed as it was approved, on the page and in the list, and framing it again stays in the draft', async () => {
  const cover = (await w.as('jo').served('banks'))[0]!.body.cover as { asset: string; alt: string }, framed = { ...cover, crop: { x: 20, y: 70, zoom: 250 } };
  const own = (await w.draft('banks')).cover, style = 'style="object-position:20% 70%;transform:scale(2.5);transform-origin:20% 70%"';
  assert.doesNotMatch((await w.visit('/exhibitions/banks')).text, /scale\(/);
  await w.edit('jo', 'banks', { cover: framed });
  const c = await w.frozen([w.change('banks', 'cover', framed)]);
  assert.deepEqual(c.included.map(i => [i.fieldId, i.before, i.after]), [['cover', cover, framed]]);
  await w.edit('jo', 'banks', { cover: { ...cover, crop: { x: 0, y: 0, zoom: 400 } } });
  await w.publish(await w.copy(c.id));
  for (const path of ['/exhibitions/banks', '/exhibitions']) assert.equal((await w.visit(path)).text.split(style).length, 2, `once on ${path}`);
  assert.deepEqual((await w.as('jo').served('banks'))[0]!.body.cover, framed);
  assert.deepEqual((await w.as('jo').compare({ recordId: 'banks', destinationId: 'test' }))!.differences.filter(d => d.recordId === 'banks' && d.fieldId === 'cover').map(d => d.draft), [{ ...cover, crop: { x: 0, y: 0, zoom: 400 } }]);
  // A framing no draft could hold doesn’t go out either.
  for (const crop of [{ x: 'a', y: 0, zoom: 9999 }, null]) refused(await w.as('jo').freeze({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), changes: [w.change('banks', 'cover', { ...cover, crop } as never)], note: '' }), /can’t be stored like this/);
  // Taking the framing off again is a change of its own.
  await w.publish(await w.frozen([w.change('banks', 'cover', cover)]));
  assert.doesNotMatch((await w.visit('/exhibitions/banks')).text, /scale\(/);
  await w.edit('jo', 'banks', { cover: own ?? null });
});

test('public pages have the right title, picture and headers, and no trace of the editor', async () => {
  const page = await w.visit('/exhibitions/tides'), src = /<img src="([^"]+)" alt="([^"]+)"/.exec(page.text)!;
  assert.match(page.text, /<title>Tides<\/title>/);
  assert.equal(src[2], 'Two dark lines above a blue sea.');
  const picture = await w.visit(src[1]!);
  assert.deepEqual([picture.status, picture.type], [200, 'image/svg+xml']);
  assert.match(picture.text, /#38586a/);
  for (const path of ['/', '/exhibitions', '/exhibitions/tides', '/exhibitions/banks', '/nothing']) assert.doesNotMatch((await w.visit(path)).text, /data-wb|data-|<script|tide-lines|alex-lee|sam-ray|revision|operation|c-\d/i, path);
});

test('the preview of a copy is the public page itself, with its pictures put inside', async () => {
  const c = await w.frozen([w.change('banks', 'opens', '2027-02-07')]);
  const after = (await w.as('kit').page(c.id, 'after', '/exhibitions/banks'))!, before = (await w.as('kit').page(c.id, 'before', '/exhibitions/banks'))!;
  const bare = (html: string) => html.replace(/src="[^"]*"/, 'src');
  assert.equal(bare(before), bare((await w.visit('/exhibitions/banks')).text));
  assert.match(after, /7 February/); assert.match(after, /src="data:image\/svg\+xml;base64,/);
  await w.publish(c);
  assert.equal(bare(after), bare((await w.visit('/exhibitions/banks')).text));
});

test('a value the draft doesn’t have can go out, and the draft keeps its own', async () => {
  const c = await w.publish(await w.frozen([w.change('banks', 'closes', '2027-03-28')]));
  assert.equal(c.included[0]!.differsFromDraft, true);
  assert.equal((await w.draft('banks')).closes, '2027-03-14');
  // The draft's older value would now undo that. It takes a choice that names what it replaces.
  const d = (await w.as('jo').compare({ recordId: 'banks', destinationId: 'test' }))!.differences.find(x => x.recordId === 'banks' && x.fieldId === 'closes')!;
  assert.deepEqual([d.live, d.draft, d.corrected], ['2027-03-28', '2027-03-14', { releaseId: c.activation!.releaseId }]);
  refused(await w.freeze([w.change('banks', 'closes', '2027-03-14')]), /was corrected in t-\d+/);
  refused(await w.freeze([w.change('banks', 'closes', '2027-03-14', { replaces: 't-1' })]), /was corrected/);
  assert.equal((await w.freeze([w.change('banks', 'closes', '2027-03-14', { replaces: c.activation!.releaseId })])).status, 'frozen');
  // A value written after the correction is newer, so it needs no such choice. Neither does one written while a copy waited to go out.
  const corrected = async () => (await w.as('jo').compare({ recordId: 'banks', destinationId: 'test' }))!.differences.find(x => x.recordId === 'banks' && x.fieldId === 'closes')!.corrected;
  await w.edit('jo', 'banks', { closes: '2027-04-02' });
  assert.equal(await corrected(), undefined);
  const waiting = await w.frozen([w.change('banks', 'closes', '2027-04-02')]);
  await w.edit('jo', 'banks', { closes: '2027-04-09' });
  await w.publish(waiting);
  assert.equal(await corrected(), undefined);
});

test('what is only in the draft stops a copy until it is included or finished', async () => {
  await w.exhibition('low-water');
  await w.edit('jo', 'low-water', { title: 'Low water', opens: '2027-05-01', cover: { asset: 'river-banks', alt: '' } });
  refused(await w.freeze([w.change('low-water', 'title', 'Low water')]), /Low water needs Opens, which is only in the draft.*Low water needs Closes before it can go out/);
  refused(await w.freeze([w.change('low-water', 'title', 'Low water'), w.change('low-water', 'opens', '2027-05-01'), w.change('low-water', 'cover', { asset: 'river-banks', alt: '' })]), /Describe the picture/);
  await w.edit('jo', 'low-water', { closes: '2027-04-01', cover: { asset: 'river-banks', alt: 'Two dark lines above a green bank.' } });
  const all = async () => w.whole('low-water', Object.fromEntries(Object.entries(await w.draft('low-water')).filter(([, v]) => v !== null)));
  refused(await w.freeze(await all()), /Closes would be before Opens/);
  await w.edit('jo', 'low-water', { closes: '2027-06-01' });
  const c = await w.publish(await w.frozen(await all()));
  assert.ok(c.pages.some(p => p.path === '/exhibitions/low-water'));
  assert.equal((await w.visit('/exhibitions/low-water')).status, 200);
  assert.match((await w.visit('/exhibitions')).text, /(?=.*Tides)(?=.*Banks).*Low water/s);
});

test('a text two people wrote together can be approved by neither', async () => {
  await w.allow('jo', ['approve']); await w.allow('ana', ['approve']);
  const live = (await w.as('jo').served('banks'))[0]!.body.summary!;
  await w.edit('ana', 'banks', { summary: `${live} Ana added this.` });
  await w.edit('jo', 'banks', { summary: `Jo began it. ${live} Ana added this.` }); // As the Workbench saves Jo’s words joined with Ana’s.
  const c = await w.frozen([w.change('banks', 'summary', `Jo began it. ${live} Ana added this.`)]);
  for (const person of ['jo', 'ana']) assert.deepEqual(await w.as(person).approve(w.intent(c)), { status: 'denied' }, person);
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });

  // Only for what they had a part in. Splitting a copy leaves whoever worked on the other half free to approve this one.
  const day = w.change('tides', 'closes', '2027-04-28');
  await w.edit('jo', 'tides', { closes: day.value as string });
  await w.frozen([day, w.change('banks', 'summary', `Jo began it. ${live} Ana added this.`)]);
  assert.deepEqual(await w.as('ana').approve(w.intent(await w.frozen([day]))), { status: 'applied' });

  // Not after the draft went back to what is live either: from the draft, from the outdated copy, or a value changed on the way that no draft ever had.
  const joined = `Jo began it. ${live} Ana added this.`, adjusted = `${joined} Jo adjusted it.`, first = await w.frozen([w.change('banks', 'summary', adjusted)]);
  await w.edit('jo', 'banks', { summary: live });
  await w.edit('jo', 'tides', { closes: '2027-04-27' }); await w.publish(await w.frozen([w.change('tides', 'closes', '2027-04-27')]));
  for (const text of [joined, first.included[0]!.after]) assert.deepEqual(await w.as('ana').approve(w.intent(await w.frozen([w.change('banks', 'summary', text)]))), { status: 'denied' });
  await w.edit('ana', 'banks', { summary: `${live} Ana wrote more.` });
  for (const summary of [`Jo too. ${live} Ana wrote more.`, live, `Jo too. ${live} Ana wrote more.`]) await w.edit('jo', 'banks', { summary }); // In no copy before this one.
  const again = await w.frozen([w.change('banks', 'summary', `Jo too. ${live} Ana wrote more.`)]);
  assert.deepEqual(await w.as('ana').approve(w.intent(again)), { status: 'denied' });
  assert.deepEqual(await w.as('kit').approve(w.intent(again)), { status: 'applied' });
  await w.edit('jo', 'banks', { summary: live });

  // Nor once what is live has moved to something the draft held in between.
  await w.edit('ana', 'banks', { summary: 'Ana began.' }); await w.edit('jo', 'banks', { summary: 'Jo’s own.' });
  const own = await w.frozen([w.change('banks', 'summary', 'Jo’s own.')]);
  await w.edit('jo', 'banks', { summary: 'Jo added. Ana began.' });
  assert.deepEqual(await w.as('ana').approve(w.intent(await w.frozen([w.change('banks', 'summary', 'Jo added. Ana began.')]))), { status: 'denied' });
  await w.publish(own);
  assert.deepEqual(await w.as('ana').approve(w.intent(await w.frozen([w.change('banks', 'summary', 'Jo added. Ana began.')]))), { status: 'denied' });
  await w.edit('jo', 'banks', { summary: live }); await w.publish(await w.frozen([w.change('banks', 'summary', live)]));
  await w.admin.query("DELETE FROM releases.grants WHERE actor = 'ana' OR actor = 'jo' AND action <> 'prepare'");
});

test('nobody approves work they had a part in unless the site’s rules say an owner may', async () => {
  await w.allow('jo', ['approve', 'publish']); await w.allow('ana', ['approve']);
  await w.edit('ana', 'banks', { summary: 'Clay and willow.' });
  const c = await w.frozen([w.change('banks', 'summary', 'Clay and willow.')]);
  for (const person of ['jo', 'ana']) {
    assert.match(String((await w.copy(c.id, person)).may.approve), /didn’t work on this/);
    assert.deepEqual(await w.as(person).approve(w.intent(c)), { status: 'denied' });
  }
  assert.deepEqual(await w.as('sam').approve(w.intent(c)), { status: 'denied' });
  refused(await w.as('kit').activate(w.intent(c)), /needs approval first/);
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });

  // Loosening the rules ends that approval, and doesn't by itself let everyone approve their own work.
  await w.policy(false);
  const now = await w.copy(c.id, 'jo');
  assert.equal(now.approval, null); assert.match(now.approvalEnded!, /rules changed/);
  refused(await w.as('kit').activate(w.intent(c)), /rules changed/);
  assert.match(String(now.may.approve), /Only an owner/);
  await w.admin.query('INSERT INTO site_owners VALUES ($1, $2)', [SITE, 'jo']);
  assert.deepEqual(await w.as('jo').approve(w.intent(now)), { status: 'applied' });
  await w.admin.query("DELETE FROM site_owners WHERE actor = 'jo'"); await w.admin.query('INSERT INTO site_owners VALUES ($1, $2)', [SITE, 'jo']);
  assert.match((await w.copy(c.id, 'jo')).approvalEnded!, /may no longer/, 'owning the site again doesn’t bring it back');
  assert.deepEqual(await w.as('jo').approve(w.intent(now)), { status: 'applied' });
  assert.deepEqual(await w.as('jo').activate(w.intent(now)), { status: 'applied' });
  // One act for all three is offered only while the rules, every right and owning the site allow it.
  const alone = async () => [(await w.as('jo').compare({ recordId: 'banks', destinationId: 'test' }))!.alone, (await w.as('jo').destinations())[0]!.alone];
  assert.deepEqual(await alone(), [true, true]);
  assert.equal((await w.as('jo').destinations())[0]!.private, undefined, 'a test site from before stages says nothing of it');
  await w.policy(true); assert.deepEqual(await alone(), [undefined, undefined]); await w.policy(false);
  await w.admin.query("DELETE FROM site_owners WHERE actor = 'jo'"); assert.deepEqual(await alone(), [undefined, undefined]); await w.admin.query('INSERT INTO site_owners VALUES ($1, $2)', [SITE, 'jo']);
  await w.admin.query("DELETE FROM releases.grants WHERE actor = 'jo' AND action = 'approve'"); assert.deepEqual(await alone(), [undefined, undefined]); await w.allow('jo', ['approve']);
  await w.policy(true);

  // Ana's words are hers although she typed on before the copy was made, and when an earlier release brings them back.
  await w.edit('ana', 'banks', { summary: 'Clay, willow and rain.' });
  await w.edit('ana', 'banks', { summary: 'Clay, willow and rain. And' });
  const typed = await w.frozen([w.change('banks', 'summary', 'Clay, willow and rain.')]);
  assert.equal(typed.included[0]!.differsFromDraft, true);
  assert.deepEqual(await w.as('ana').approve(w.intent(typed)), { status: 'denied' });
  await w.publish(typed);
  const old = (await w.as('jo').releases('test'))!.find(r => !r.current && r.note === '' && r.generation === typed.base.generation)!;
  const back = await w.as('jo').restore({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), releaseId: old.releaseId, part: 'all', removes: [], note: '' }) as { candidateId: string };
  assert.equal((await w.copy(back.candidateId)).included[0]!.after, 'Clay and willow.');
  assert.deepEqual(await w.as('ana').approve(w.intent(await w.copy(back.candidateId, 'ana'))), { status: 'denied' });
  await w.edit('jo', 'banks', { summary: 'Clay, willow and rain.' });

  // Nor by way of a draft that went back to what is live and then on: Start again sends the outdated copy's own value.
  await w.edit('ana', 'banks', { summary: 'Ana wrote this.' });
  const first = await w.frozen([w.change('banks', 'summary', 'Ana wrote this.')]);
  await w.publish(await w.frozen([w.change('tides', 'closes', '2027-04-26')]));
  await w.edit('jo', 'banks', { summary: (await w.as('jo').served('banks'))[0]!.body.summary! });
  for (const now of [null, 'Jo wrote this.']) {
    if (now) await w.edit('jo', 'banks', { summary: now });
    const again = await w.frozen(first.included.map(i => w.change(i.recordId, i.fieldId, i.after)));
    assert.deepEqual(await w.as('ana').approve(w.intent(again)), { status: 'denied' });
  }
  await w.edit('jo', 'banks', { summary: (await w.as('jo').served('banks'))[0]!.body.summary! });
  await w.admin.query("DELETE FROM releases.grants WHERE actor = 'ana' OR actor = 'jo' AND action <> 'prepare'");
});

test('an approval covers one copy, one base and one set of rules, and ends with the approver’s right', async () => {
  await w.edit('jo', 'banks', { title: 'Banks and beds' });
  const c = await w.frozen([w.change('banks', 'title', 'Banks and beds')]), other = await w.frozen([w.change('banks', 'title', 'Banks and beds')], { note: 'Another' });
  assert.notEqual(c.digest, other.digest);
  refused(await w.as('kit').approve(w.intent(c, { digest: other.digest })), /isn’t the copy you reviewed/);
  refused(await w.as('kit').approve(w.intent(c, { expectedGeneration: 0 })), /isn’t the copy/);
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });
  refused(await w.as('kit').activate(w.intent(other)), /needs approval first/);
  await w.allow('sam', ['publish']);
  await w.admin.query("DELETE FROM releases.grants WHERE actor = 'kit' AND action = 'approve'");
  assert.match((await w.copy(c.id)).approvalEnded!, /may no longer/);
  refused(await w.as('kit').activate(w.intent(c)), /needs approval first/);
  await w.allow('kit', ['approve']);
  refused(await w.as('kit').activate(w.intent(c)), /needs approval first/); // Given back, the right doesn't bring the approval with it.
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });
  await w.allow('kit', ['approve']); // Giving what someone has already changes nothing.
  assert.ok((await w.copy(c.id)).approval);
  await w.admin.query("UPDATE releases.grants SET expires_at = now() - interval '1 second' WHERE actor = 'kit' AND action = 'approve'");
  assert.match((await w.copy(c.id)).approvalEnded!, /may no longer/);
  await w.allow('kit', ['approve']);
  assert.match((await w.copy(c.id)).approvalEnded!, /may no longer/, 'nor when it had run out');
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'applied' });

  // An approver who can no longer see the value, and a publisher who loses the right or the sight of it at the last moment.
  const hide = (who: string) => w.admin.query("DELETE FROM draft_grants WHERE actor = $1 AND name = 'banks' AND field = 'title'", [who]), show = (who: string) => w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) VALUES ($1, 'banks', $2, 'read', 'title')", [SITE, who]);
  await show('sam'); await hide('kit');
  refused(await w.as('sam').activate(w.intent(c)), /needs approval first/);
  await show('kit');
  const last = (then: () => Promise<unknown>) => w.as('sam', w.stopping(async s => { if (s === 'recorded') await then(); })).activate(w.intent(c)), live = await w.generation();
  assert.deepEqual(await last(() => hide('sam')), { status: 'denied' });
  await show('sam');
  // Taking a row away would wait for this switch. Running out doesn't.
  await w.admin.query("UPDATE releases.grants SET expires_at = clock_timestamp() + interval '700 ms' WHERE actor = 'sam' AND action = 'publish'");
  assert.deepEqual(await last(() => new Promise(r => setTimeout(r, 800))), { status: 'denied' });
  await w.allow('sam', ['publish']);
  await w.admin.query("UPDATE releases.grants SET expires_at = clock_timestamp() + interval '700 ms' WHERE actor = 'kit' AND action = 'approve'");
  assert.deepEqual(await last(() => new Promise(r => setTimeout(r, 800))), { status: 'denied' });
  await w.allow('kit', ['approve']);
  assert.equal(await w.generation(), live);
  await w.as('kit').approve(w.intent(c));
  // Something else goes out first, so this one is out of date even though it is approved.
  await w.publish(other);
  refused(await w.as('kit').activate(w.intent(c)), /has moved on/);
  await w.admin.query("DELETE FROM releases.grants WHERE actor = 'sam'");
});

test('someone who can’t see a value in a copy can’t open or approve it, and the list doesn’t show it', async () => {
  await w.edit('ana', 'tides', { artist: 'sam-ray' });
  const c = await w.frozen([w.change('tides', 'artist', 'sam-ray')]);
  await w.admin.query("DELETE FROM link_grants WHERE id = 'sam-ray' AND actor = 'kit'");
  assert.deepEqual(await w.as('kit').candidate(c.id), { status: 'denied' });
  assert.deepEqual(await w.as('kit').approve(w.intent(c)), { status: 'denied' });
  assert.equal(await w.as('kit').page(c.id, 'after', '/exhibitions/tides'), null);
  assert.ok(!(await w.as('kit').waiting('test'))!.some(x => x.candidateId === c.id) && (await w.as('jo').waiting('test'))!.some(x => x.candidateId === c.id));
  const list = (await w.as('kit').compare({ recordId: 'tides', destinationId: 'test' }))!;
  assert.doesNotMatch(JSON.stringify(list), /sam-ray|Sam Ray/);
  await w.admin.query("INSERT INTO link_grants VALUES ($1, 'artist', 'sam-ray', 'kit')", [SITE]);
  assert.equal((await w.as('kit').candidate(c.id)).status, 'ok');

  // The same when the hidden one is what visitors have now. It isn't named to them as live either, and it can't be replaced unseen.
  await w.admin.query("DELETE FROM link_grants WHERE id = 'alex-lee' AND actor IN ('jo', 'kit')");
  assert.deepEqual(await w.as('kit').candidate(c.id), { status: 'denied' });
  assert.doesNotMatch(JSON.stringify([await w.as('jo').compare({ recordId: 'tides', destinationId: 'test' }), await w.as('jo').served('tides')]), /alex-lee/);
  assert.deepEqual(await w.freeze([w.change('tides', 'artist', 'sam-ray')]), { status: 'denied' });
  await w.admin.query("INSERT INTO link_grants SELECT $1, 'artist', 'alex-lee', a FROM unnest('{jo,kit}'::text[]) a", [SITE]);

  // Nor does the title of something unpublished show in what a copy leaves out.
  await w.exhibition('secret', { jo: ['read', 'save'], kit: ['read'] });
  await w.edit('jo', 'secret', { title: 'Not announced', summary: 'Soon.' });
  await w.admin.query("DELETE FROM draft_grants WHERE actor = 'kit' AND name = 'secret' AND field = 'title'");
  const beside = await w.frozen([w.change('tides', 'artist', 'sam-ray')]);
  assert.deepEqual(beside.leftOut.filter(l => l.recordId === 'secret').map(l => [l.recordTitle, l.fieldId]), [['secret', 'summary']]);
  assert.doesNotMatch(JSON.stringify(beside), /Not announced/);
  assert.deepEqual(await w.as('kit').candidate('c-9999'), { status: 'denied' }, 'as for one that is there and hidden');
  assert.deepEqual(await w.as('sam').operation('sam-1'), { status: 'unknown' });
  assert.equal((await w.admin.query("SELECT FROM releases.operations WHERE actor = 'sam' AND id = 'sam-1'")).rowCount, 0);

  await w.admin.query("DELETE FROM draft_grants WHERE actor = 'jo' AND name = 'tides' AND field = 'summary'");
  assert.ok(!(await w.as('jo').compare({ recordId: 'tides', destinationId: 'test' }))!.differences.some(d => d.recordId === 'tides' && d.fieldId === 'summary'));
  assert.deepEqual(await w.freeze([w.change('tides', 'summary', 'Guess')]), { status: 'denied' });
  assert.deepEqual(await w.freeze([w.change('nowhere', 'summary', 'Guess')]), { status: 'denied' });
  assert.ok(!(await w.copy(c.id, 'jo')).leftOut.some(l => l.fieldId === 'summary'));
  assert.deepEqual(await w.as('sam').candidate(c.id), { status: 'denied' });
  assert.equal(await w.as('sam').compare({ recordId: 'tides', destinationId: 'test' }), null);
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, 'tides', 'jo', a, 'summary' FROM unnest('{read,save}'::text[]) a", [SITE]);
});

test('an agent counts with the person behind it, and can’t take part in publishing', async () => {
  const agent = (await w.admin.query("INSERT INTO delegations (site, sponsor, client, expires_at) VALUES ($1, 'ana', 'Example agent', now() + interval '1 hour') RETURNING actor", [SITE])).rows[0].actor as string;
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, 'banks', $2, a, 'summary' FROM unnest('{read,save}'::text[]) a", [SITE, agent]);
  const now = await w.editor(agent).read('banks');
  assert.equal((await w.editor(agent).setField({ draftId: 'banks', operationId: 'agent-1', baseRevision: now.status === 'ok' ? now.draft.revision : -1, field: 'summary', value: 'Written by a program.' })).status, 'saved');
  await w.allow(agent, ['prepare', 'approve', 'publish']); await w.allow('ana', ['approve']);
  const d = (await w.as('jo').compare({ recordId: 'banks', destinationId: 'test' }))!.differences.find(x => x.recordId === 'banks' && x.fieldId === 'summary')!;
  assert.equal(d.changedBy, 'Example agent, an agent for Ana');
  const c = await w.frozen([w.change('banks', 'summary', 'Written by a program.')]);
  assert.match(String((await w.copy(c.id, 'ana')).may.approve), /didn’t work on this/);
  assert.equal(await w.as(agent).compare({ recordId: 'banks', destinationId: 'test' }), null);
  assert.deepEqual([await w.as(agent).approve(w.intent(c)), await w.freeze([w.change('banks', 'summary', 'x')], {}, agent)], [{ status: 'denied' }, { status: 'denied' }]);
  await w.admin.query("DELETE FROM releases.grants WHERE actor = 'ana'");
});

test('a change is someone’s own only if nobody else had a part in that value', async () => {
  const live = (await w.as('jo').served('banks'))[0]!.body;
  const whose = async (field: string, who = 'jo') => { const d = (await w.as(who).compare({ recordId: 'banks', destinationId: 'test' }))!.differences.find(x => x.recordId === 'banks' && x.fieldId === field)!; return [d.changedBy, d.mine, d.others]; };
  // Typing over someone’s work doesn’t make it one person’s own, and neither does having lent an agent the right.
  await w.edit('jo', 'banks', { summary: 'Written by a program, and read by Jo.' });
  assert.deepEqual(await whose('summary'), ['Jo', undefined, ['Example agent, an agent for Ana']]);
  await w.allow('ana', ['prepare']);
  assert.deepEqual(await whose('summary', 'ana'), ['Jo', undefined, ['Jo', 'Example agent, an agent for Ana']]);
  await w.admin.query("DELETE FROM releases.grants WHERE actor = 'ana'");
  // Nor does putting back what visitors have and then undoing that, which brings the other person’s words back.
  await w.edit('jo', 'banks', { summary: live.summary! }); await w.edit('jo', 'banks', { summary: 'Written by a program.' });
  assert.deepEqual(await whose('summary'), ['Jo', undefined, ['Example agent, an agent for Ana']]);
  await w.edit('ana', 'banks', { title: 'Banks and beds, half do' }); await w.edit('jo', 'banks', { title: live.title! }); await w.edit('jo', 'banks', { title: 'Banks and beds, half do' });
  assert.deepEqual(await whose('title'), ['Jo', undefined, ['Ana']]);
  // Nor does cutting it short, having that go out, and then bringing the rest back.
  await w.edit('ana', 'banks', { title: 'Banks. More to come' }); await w.edit('jo', 'banks', { title: 'Banks.' });
  await w.publish(await w.frozen([w.change('banks', 'title', 'Banks.')]));
  await w.edit('jo', 'banks', { title: 'Banks. More to come' });
  assert.deepEqual(await whose('title'), ['Jo', undefined, ['Ana']]);
  await w.edit('jo', 'banks', { title: 'Banks, in Jo’s own words' });
  assert.deepEqual(await whose('title'), ['Jo', true, undefined]);
});

test('the record of releases can’t be rewritten by the server’s login or by accident', async () => {
  for (const table of ['policies', 'ended', 'files', 'contents', 'bundles', 'candidates', 'approvals', 'operations', 'activations']) await assert.rejects(w.admin.query(`DELETE FROM releases.${table}`), /cannot change/, table);
  const { rows } = await w.admin.query("SELECT table_name, privilege_type FROM information_schema.role_table_grants WHERE grantee = 'wiblet_drafts' AND table_schema = 'releases' AND privilege_type NOT IN ('SELECT', 'INSERT')");
  assert.deepEqual(rows, []);
  const writes = (await w.admin.query("SELECT table_name FROM information_schema.role_table_grants WHERE grantee = 'wiblet_drafts' AND table_schema = 'releases' AND privilege_type = 'INSERT'")).rows.map(r => r.table_name);
  assert.ok(!writes.includes('grants') && !writes.includes('policies') && !writes.includes('destinations'));
});
