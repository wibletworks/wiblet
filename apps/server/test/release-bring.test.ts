import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Between, Brings, FreezeResult } from '../../admin/src/release-contracts.ts';
import { vanishing, type Built } from '../src/releases/design.ts';
import { vanishing as compare, type Loaded } from '../src/releases/drawing.ts';
import { served } from '../../admin/example/fixture.ts';
import { stagesWorld, type StagesWorld } from './stages-world.ts';

let w: StagesWorld, blue: Built;
before(async () => { w = await stagesWorld('bring'); await w.drafts(); blue = await w.coloured('#38586a'); });
after(async () => { await w?.stop(); });
const said = (r: FreezeResult) => (r as { message?: string }).message ?? r.status;
const lines = (b: Between | null) => Object.fromEntries((['goes', 'kept', 'choose'] as const).map(k => [k, b![k].map(l => `${l.recordId}.${l.fieldId ?? '*'}${l.since ? ` ${l.since}` : ''}`)]));
const none = { goes: [], kept: [], choose: [] };

test('what Test serves goes to an empty Production exactly as it was tested', async () => {
  const t = await w.publish(await w.frozen('test', w.everything()));
  const b = await w.between('test', 'production');
  assert.deepEqual([lines(b), b!.base, b!.exact, b!.design, b!.from.releaseId, b!.to.releaseId], [{ ...none, goes: ['banks.*', 'tides.*'] }, [], true, undefined, 't-1', 'p-0']);
  const c = await w.brought('test', 'production', { note: 'As tested' }), brings = c.brings as Brings;
  assert.deepEqual([brings.from.releaseId, brings.exact, brings.kept, brings.base], ['t-1', true, [], []]);
  assert.equal(c.included.length, 12); assert.equal(c.note, 'As tested');
  // Ana wrote it for Test, so on Production she can’t say yes to it either.
  await w.allowed('production', 'ana', ['approve']);
  assert.equal(((await w.as('ana').candidate(c.id)) as { candidate: typeof c }).candidate.may.approve, 'Someone who didn’t work on this change needs to approve it.');
  await w.allowed('production', 'ana', []);
  await w.publish(c);
  assert.equal((await w.live('production')).bundle, (await w.live('test')).bundle);
  assert.equal(await w.page('production'), await w.page('test')); assert.ok(t.activation);
  const same = await w.between('test', 'production');
  assert.deepEqual([lines(same), same!.nothing, same!.base], [none, true, ['t-1']]);
  assert.match(said(await w.bring('test', 'production')), /Production would stay as it is/);
});

test('a redesign that was tested goes, and a date corrected live in the meantime stays', async () => {
  const by = w.as('jo', { all: { design: blue } });
  await w.publish(await w.made(await w.freeze('test', [], { design: blue.id }, by)));
  const early = await w.brought('test', 'production');
  await w.publish(await w.correct('production', 'opens', '2027-02-16'));

  const b = await w.between('test', 'production');
  assert.deepEqual([lines(b), b!.base, b!.exact], [{ ...none, kept: ['tides.opens p-2'] }, ['t-1'], false]);
  assert.deepEqual([b!.design!.verdict, b!.design!.source, b!.design!.take], ['goes', blue.id, 'source']);
  assert.deepEqual([b!.kept[0]!.source, b!.kept[0]!.target], ['2027-02-05', '2027-02-16']);
  // The copy from before the correction can’t undo it.
  assert.match((await w.as('kit').approve(w.intent(early)) as { message: string }).message, /Production has moved on to p-2/);

  const c = await w.brought('test', 'production');
  assert.deepEqual([c.included, (c.brings as Brings).kept.map(l => `${l.fieldId} ${l.since}`), c.design!.after], [[], ['opens p-2'], blue.id]);
  await w.publish(c);
  const [live, test] = [await w.page('production'), await w.page('test')];
  assert.match(live, />16 February/); assert.match(live, /h1\{color:#38586a\}/); assert.match(test, />5 February/); assert.match(test, /h1\{color:#38586a\}/);
  // Both came from there now, so what was kept is only Production’s own from here on.
  const next = await w.between('test', 'production');
  assert.deepEqual([lines(next), next!.base, next!.nothing], [{ ...none, kept: ['tides.opens p-2'] }, ['t-2'], true]);
});

test('two different values need a choice, and any line can be turned round', async () => {
  await w.publish(await w.correct('test', 'opens', '2027-02-18')); await w.publish(await w.correct('test', 'summary', 'Fifty drawings.', 'banks'));
  await w.publish(await w.correct('production', 'title', 'Tides, corrected'));
  const b = await w.between('test', 'production');
  assert.deepEqual(lines(b), { goes: ['banks.summary'], kept: ['tides.title p-4'], choose: ['tides.opens p-2'] });
  assert.match(said(await w.bring('test', 'production')), /Test site and Production both changed Opens in Tides, corrected\. Choose which one goes out/);
  const opens = { recordId: 'tides', fieldId: 'opens' } as const;
  const kept = await w.brought('test', 'production', { choices: [{ ...opens, take: 'target' }] });
  assert.deepEqual(kept.included.map(i => i.fieldId), ['summary']); assert.deepEqual((kept.brings as Brings).kept.map(l => l.fieldId), ['opens', 'title']);
  const all = await w.brought('test', 'production', { choices: [{ ...opens, take: 'source' }, { recordId: 'tides', fieldId: 'title', take: 'source' }] });
  assert.equal((all.brings as Brings).exact, true); assert.deepEqual(all.included.map(i => i.after), ['Fifty drawings.', 'Tides', '2027-02-18']);
  assert.match(said(await w.bring('test', 'production', { choices: [{ ...opens, take: 'target' }, { recordId: 'tides', fieldId: 'closes', take: 'source' }] })), /doesn’t differ any more/);
  assert.match(said(await w.bring('test', 'production', { choices: [{ ...opens, take: 'source' }, { ...opens, take: 'target' }] })), /doesn’t differ any more/, 'the same line twice');
  assert.match(said(await w.bring('test', 'production', { releaseId: 't-2' })), /Test site now serves t-4/);
  assert.match(said(await w.bring('test', 'production', { expectedGeneration: 3 })), /Production now serves p-4/);
  await w.publish(kept);
  assert.match(await w.page('production'), />16 February[\s\S]*Forty drawings/); assert.match(await w.page('production', '/exhibitions/banks'), /Fifty drawings\./);
});

test('someone who went on in the draft after Test had it isn’t told that Production corrected it', async () => {
  await w.edit('ana', 'banks', { title: 'Banks of clay' });
  await w.publish(await w.made(await w.freeze('test', [w.change('title', 'Banks of clay', 'banks')])));
  await w.edit('ana', 'banks', { title: 'Banks of clay and willow' });
  const c = await w.brought('test', 'production', { choices: [] });
  assert.deepEqual(c.included.map(i => [i.recordId, i.fieldId, i.differsFromDraft]), [['banks', 'title', true]]);
  await w.publish(c);
  const newer = (await w.as('jo').compare({ destinationId: 'production' }))!.differences.find(d => d.recordId === 'banks' && d.fieldId === 'title')!;
  assert.deepEqual([newer.live, newer.draft, newer.corrected], ['Banks of clay', 'Banks of clay and willow', undefined]);
  await w.publish(await w.made(await w.freeze('production', [w.change('title', 'Banks of clay and willow', 'banks')])));
});

test('work goes the other way too, so Test can start from what is live', async () => {
  const b = await w.between('production', 'test');
  assert.deepEqual(lines(b), { goes: ['banks.title', 'tides.opens', 'tides.title'], kept: [], choose: [] }, 'also the date that Production kept when it could have had Test’s');
  await w.publish(await w.brought('production', 'test'));
  assert.equal((await w.between('production', 'test'))!.nothing, true);
  const back = await w.between('test', 'production');
  assert.deepEqual([lines(back), back!.base], [none, ['p-7']]);
});

test('a field that the new design has no place for isn’t lost unseen', async () => {
  const plain = await w.redesign(code => code.replace("'public', look).html;", "'public', look).html.replace(/<p class=\"text\"[^]*?<\\/p>/, '');"));
  await w.publish(await w.made(await w.freeze('test', [], { design: plain.id }, w.as('jo', { all: { design: plain } }))));
  await w.publish(await w.correct('production', 'summary', 'Forty-one drawings.'));
  const b = await w.between('test', 'production');
  assert.deepEqual([lines(b).kept, b!.drops.map(d => d.fieldId)], [['tides.summary p-8'], ['summary']]);
  assert.match(said(await w.bring('test', 'production', { drops: [] })), /no place for Description, which Production shows now/);
  // With the old design kept, nothing is lost.
  assert.deepEqual((await w.between('test', 'production', { design: 'target' }))!.drops, []);
  assert.match(said(await w.bring('test', 'production', { design: 'target', drops: ['summary'] })), /No field would stop showing now|would stay as it is/);
  const c = await w.brought('test', 'production');
  assert.deepEqual((c.brings as Brings).drops, ['summary']);
  assert.deepEqual([b!.fields!.some(f => f.id === 'summary'), c.fields!.some(f => f.id === 'summary')], [true, true]);
  // Whoever approves it hears that too, also with no part in Test.
  await w.allowed('production', 'sam', ['approve']);
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT 'alder-street', n, 'sam', 'read', f FROM unnest($1::text[]) n, unnest($2::text[]) f", [['tides', 'banks'], w.schema.fields.map(f => f.id)]);
  await w.admin.query("INSERT INTO link_grants SELECT site, kind, id, 'sam' FROM link_grants WHERE actor = 'kit' ON CONFLICT DO NOTHING");
  assert.deepEqual((await w.as('sam').candidate(c.id) as { candidate: typeof c }).candidate.brings, { elsewhere: true, drops: ['summary'] });
  await w.allowed('production', 'sam', []);
});

test('a page design that shows a field only here and there is still found out', async () => {
  const only = (where: string) => w.redesign(code => code.replace("'public', look).html;", `'public', look).html.replace(/<p class="text"[^]*?<\\/p>/, x => ${where} ? x : '');`));
  const [some, never] = [await only("path === '/exhibitions/zz'"), await only('false')], body = (n: string) => ({ ...served.tides!, title: n, summary: 'Some words.' });
  const content = { links: {}, records: Object.fromEntries(['a', 'b', 'c', 'd', 'zz'].map(n => [n, { ...body(n), cover: null, artist: null }])) };
  assert.deepEqual(await vanishing(some, never, content, ['summary']), [{ fieldId: 'summary', recordId: 'zz' }]);
  const stuck = await w.redesign(code => `${code.replace("'public', look).html;", "'public', look).html + (records.zz ? '' : stop());")}\nfunction stop(): never { throw new Error('stopped'); }\n`);
  const rest = await only("path !== '/exhibitions/zz'");
  assert.deepEqual(await vanishing(stuck, rest, content, ['summary']), [{ fieldId: 'summary', recordId: 'zz' }], 'an entry that the old design can’t draw isn’t one that shows it');
  assert.deepEqual(await vanishing(never, some, content, ['summary']), []); assert.deepEqual(await vanishing(some, some, content, ['summary']), []);
});

test('what a page shows on itself is found without drawing the whole site for it', () => {
  let drawn = 0; const names = Array.from({ length: 60 }, (_, n) => `p${n}`);
  const built = (shows: boolean): Loaded => ({ id: String(shows), design: { missing: () => '', lost: () => [], pages: (_, parts) => Object.values(parts!).map(b => ({ path: String(b.page_path), label: '' })), render: (path, _, __, parts) => { drawn++; return Object.values(parts!).filter(b => b.page_path === path).map(b => shows ? String(b.lead) : '').join(); } } satisfies Partial<Loaded['design']> as unknown as Loaded['design'] });
  const content = { links: {}, records: {}, parts: Object.fromEntries(names.map(n => [n, { page_path: `/${n}`, lead: n }])) };
  assert.deepEqual(compare(built(true), built(true), content, ['lead']), []); assert.ok(drawn <= 12, String(drawn));
  assert.deepEqual(compare(built(true), built(false), content, ['lead']), [{ fieldId: 'lead', recordId: 'p0' }]);
});

test('an entry taken away on Test goes from Production once its page is agreed to', async () => {
  const back = await w.as('jo').restore({ operationId: w.op(), destinationId: 'dev', expectedGeneration: 0, releaseId: 'd-0', part: 'all', removes: [], note: '' });
  assert.equal(back.status, 'changed'); // Nothing to go back to there, and nothing was made.
  await w.publish(await w.brought('test', 'dev'));
  // Both have what Development has now, and which release that is stays there, for someone with no part in it.
  await w.allowed('dev', 'jo', []);
  assert.ok(!JSON.stringify(await w.between('test', 'production')).includes('d-'));
  await w.allowed('dev', 'jo', ['prepare']);
  const now = await w.live('test');
  // Test goes back to before it had anything of its own that Production doesn’t: an exhibition only Test has.
  await w.exhibition('cliffs'); await w.edit('ana', 'cliffs', { title: 'Cliffs', opens: '2027-05-01', closes: '2027-06-01' });
  await w.publish(await w.made(await w.freeze('test', [w.change('title', 'Cliffs', 'cliffs'), w.change('opens', '2027-05-01', 'cliffs'), w.change('closes', '2027-06-01', 'cliffs')])));
  await w.publish(await w.brought('test', 'production'));
  await w.publish(await w.made(await w.as('jo').restore({ operationId: w.op(), destinationId: 'test', expectedGeneration: now.generation + 1, releaseId: now.releaseId, part: 'all', removes: ['/exhibitions/cliffs'], note: '' })));
  const b = await w.between('test', 'production');
  assert.deepEqual([lines(b).goes, b!.goes[0]!.has, b!.removes.map(r => r.path)], [['cliffs.*'], 'target', ['/exhibitions/cliffs']]);
  assert.match(said(await w.bring('test', 'production', { removes: [] })), /takes \/exhibitions\/cliffs off Production/);
  await w.publish(await w.brought('test', 'production'));
  assert.equal((await w.visit('production', '/exhibitions/cliffs')).status, 404);
});

test('someone who can’t see all of Test hears nothing of it, also from a copy that came from there', async () => {
  await w.publish(await w.correct('test', 'summary', 'Only on Test.')); await w.publish(await w.correct('test', 'closes', '2027-04-06'));
  const c = await w.brought('test', 'production', { choices: [{ recordId: 'tides', fieldId: 'summary', take: 'target' }] });
  assert.deepEqual((c.brings as Brings).kept.map(l => [l.fieldId, l.source]), [['summary', 'Only on Test.']]);
  await w.allowed('production', 'sam', ['prepare', 'approve']);
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT 'alder-street', 'cliffs', 'sam', 'read', f FROM unnest($1::text[]) f", [w.schema.fields.map(f => f.id)]);
  await w.admin.query("INSERT INTO link_grants SELECT site, kind, id, 'sam' FROM link_grants WHERE actor = 'kit' ON CONFLICT DO NOTHING");
  const sam = w.as('sam');
  assert.equal(await sam.between({ from: 'test', to: 'production' }), null, 'no part in Test');
  assert.deepEqual(await w.bring('test', 'production', {}, sam), { status: 'denied' });
  const seen = await sam.candidate(c.id) as { candidate: typeof c };
  assert.deepEqual(seen.candidate.brings, { elsewhere: true, drops: [] }); assert.ok(!JSON.stringify(seen).includes('Only on Test'));
  await w.allowed('test', 'sam', ['prepare']);
  assert.ok(await sam.between({ from: 'test', to: 'production' }));
  await w.admin.query("DELETE FROM draft_grants WHERE actor = 'sam' AND field = 'summary'");
  assert.equal(await sam.between({ from: 'test', to: 'production' }), null, 'one value out of sight');
  // Once Test serves nothing more that they can’t see, the copy still remembers what it served then.
  await w.publish(await w.correct('test', 'summary', (await w.between('test', 'production'))!.choose[0]!.target));
  assert.ok(await sam.between({ from: 'test', to: 'production' }));
  const later = await sam.candidate(c.id) as { candidate: typeof c };
  assert.deepEqual(later.candidate.brings, { elsewhere: true, drops: [] }); assert.ok(!JSON.stringify(later).includes('Only on Test'));
  await w.publish(await w.correct('test', 'summary', 'Only on Test.'));
  await w.allowed('test', 'sam', []); await w.allowed('production', 'sam', []);
  // From a stage that isn’t there, or itself.
  for (const from of ['elsewhere', 'production']) assert.equal(await w.as('jo').between({ from, to: 'production' }), null);
});

test('a request that is sent again makes one copy, and one that lost its answer is found', async () => {
  await w.publish(await w.correct('test', 'closes', '2027-04-09'));
  const choices = (await w.between('test', 'production'))!.choose.map(({ recordId, fieldId }) => ({ recordId, fieldId, take: 'target' as const }));
  const operationId = w.op(), [one, two] = await Promise.all([1, 2].map(() => w.bring('test', 'production', { operationId, choices })));
  assert.equal(one!.status, 'frozen'); assert.deepEqual(one, two);
  assert.deepEqual(await w.as('jo').operation(operationId), { status: 'applied', candidateId: (one as { candidateId: string }).candidateId });
});

test('Production can insist that Test serves the very same pages first, and that they were checked', async () => {
  const c = await w.brought('test', 'production', { choices: [{ recordId: 'tides', fieldId: 'summary', take: 'target' }] }); // Not what Test has.
  await w.terms('production', { after: 'test' });
  const now = await w.copy(c.id);
  assert.match(now.blockers[0]!.message, /Test site has to serve exactly these pages, checked, before they can go to Production/);
  assert.match((await w.as('kit').approve(w.intent(now)) as { message: string }).message, /Test site has to serve exactly these pages/);
  const exact = await w.brought('test', 'production', { choices: [{ recordId: 'tides', fieldId: 'summary', take: 'source' }] });
  assert.deepEqual([(exact.brings as Brings).exact, exact.blockers], [true, []]);
  const ready = await w.approve(exact);
  // Test moves on before it goes out.
  await w.publish(await w.correct('test', 'closes', '2027-04-07'));
  assert.match((await w.as('kit').activate(w.intent(ready)) as { message: string }).message, /Test site has to serve exactly these pages/);
  await w.publish(await w.brought('test', 'production', { choices: [{ recordId: 'tides', fieldId: 'summary', take: 'source' }] }));
  // Live and not checked isn’t enough.
  const next = await w.approve(await w.correct('test', 'closes', '2027-04-08'));
  assert.deepEqual(await w.as('kit').activate(w.intent(next)), { status: 'applied' });
  const waits = await w.brought('test', 'production');
  assert.match(waits.blockers[0]!.message, /nobody has checked them there/);
  await w.as('kit').check({ candidateId: next.id, generation: next.base.generation + 1 });
  await w.publish(await w.copy(waits.id));
  assert.equal(await w.terms('production', { after: null }), true); assert.equal(await w.terms('production', { after: null }), false);
});

test('an entry that Test made under a design without a field gets it, if only empty, where Production’s design asks for it', async () => {
  const less = await w.redesign(code => code.replace(", summary: { type: 'long-text' }", '')), mine = { title: 'Shoals', opens: '2027-07-01', closes: '2027-08-01' };
  const picky = await w.redesign(code => code.replace("'public', look).html;", "'public', look).html + (Object.values(records).some(r => r.summary === undefined) ? 'a field is missing' : '');"));
  await w.publish(await w.made(await w.freeze('test', [], { design: less.id }, w.as('jo', { all: { design: less } }))));
  await w.publish(await w.made(await w.freeze('production', [], { design: picky.id }, w.as('jo', { all: { design: picky } }))));
  await w.exhibition('shoals'); await w.edit('ana', 'shoals', mine);
  await w.publish(await w.made(await w.freeze('test', Object.entries(mine).map(([f, v]) => w.change(f, v, 'shoals')))));
  const choices = (await w.between('test', 'production', { design: 'target' }))!.choose.map(({ recordId, fieldId }) => ({ recordId, fieldId, take: 'target' as const }));
  await w.publish(await w.brought('test', 'production', { design: 'target', choices }));
  const page = await w.page('production', '/exhibitions/shoals');
  assert.match(page, /Shoals/); assert.doesNotMatch(page, /a field is missing/);
  // The other way, words go to a stage whose design has no place for them, and the line says so.
  await w.publish(await w.correct('production', 'summary', 'No place there.', 'shoals'));
  const summary = { recordId: 'shoals', fieldId: 'summary' }, line = async (take: 'source' | 'target') => { const b = (await w.between('production', 'test', { design: 'target', choices: [{ ...summary, take }] }))!; return [...b.goes, ...b.kept, ...b.choose].find(l => l.recordId === 'shoals' && l.fieldId === 'summary')!; };
  assert.deepEqual([(await line('source')).unseen, (await line('target')).unseen], [true, undefined]);
});

test('a page design that stops at what Production has is said so, without its own words', async () => {
  const picky = await w.redesign(code => code.replace('PageLink[] => [', "PageLink[] => String(records.tides?.title).includes('Stop') ? (() => { throw new Error('private words'); })() : ["));
  await w.publish(await w.made(await w.freeze('test', [], { design: picky.id }, w.as('jo', { all: { design: picky } }))));
  await w.publish(await w.correct('production', 'title', 'Stop here'));
  const some = { design: 'source' as const, choices: [{ recordId: 'tides', fieldId: 'title', take: 'target' as const }] }, first = (await w.between('test', 'production', some))!;
  const more = { ...some, choices: [...some.choices, ...first.choose.filter(l => l.fieldId !== 'title').map(({ recordId, fieldId }) => ({ recordId, fieldId, take: 'source' as const }))] };
  const b = (await w.between('test', 'production', more))!;
  assert.deepEqual([b.wrong, b.drops, b.removes], [['The page design stopped while listing its pages. Its developer has to correct that.'], [], []]);
  assert.match(said(await w.bring('test', 'production', more)), /^The page design stopped while listing its pages\./);
});

test('a page design that never ends is stopped while the rest goes on, and nothing of the copy stays', async () => {
  const endless = await w.redesign(code => code.replace('PageLink[] => [', "PageLink[] => { for (;;); } ; const unused = () => [")), before = await w.live('test'), asked = w.freeze('test', [], { design: endless.id }, w.as('jo', { all: { design: endless } })), from = Date.now();
  assert.ok(await w.between('test', 'production')); assert.ok(Date.now() - from < 3000, 'someone else isn’t held up');
  assert.match(said(await asked), /couldn’t be drawn: it took more than 6\.5 seconds/);
  assert.deepEqual(await w.live('test'), before);
});

test('which release a third stage had is told only to who takes part there', async () => {
  await w.publish(await w.correct('dev', 'closes', '2027-04-20'));
  const all = async (to: 'test' | 'production') => w.between('dev', to).then(async b => w.publish(await w.brought('dev', to, { ...(b!.design ? { design: 'source' as const } : {}), choices: [...b!.kept, ...b!.choose].map(({ recordId, fieldId }) => ({ recordId, fieldId, take: 'source' as const })) })));
  await all('test'); await all('production'); await w.publish(await w.correct('test', 'closes', '2027-04-21'));
  const { releaseId } = await w.live('dev'), c = await w.brought('test', 'production', { choices: [{ recordId: 'tides', fieldId: 'closes', take: 'source' }] });
  const shown = async () => [(await w.between('test', 'production'))!.base, ((await w.copy(c.id, 'jo')).brings as Brings).base];
  const [mine] = await shown(); assert.ok(mine!.includes(releaseId) && mine!.length === 2, String(mine)); // They also have an earlier one of Test’s in common.
  assert.deepEqual(await shown(), [mine, mine]);
  await w.allowed('dev', 'jo', []);
  const less = mine!.map(b => b === releaseId ? null : b);
  assert.deepEqual(await shown(), [less, less]);
  await w.allowed('dev', 'jo', ['prepare']);
});

test('two stages that both stopped after their switch are recorded without waiting for each other', async () => {
  for (let round = 0; round < 6; round++) {
    const cut = async (id: 'test' | 'production') => { const c = await w.approve(await w.correct(id, 'closes', `2027-05-${10 + round + (id === 'test' ? 0 : 10)}`)); await assert.rejects(w.as('kit', w.stopping(id, step => { if (step === 'switched') throw new Error('stopped'); })).activate(w.intent(c))); return c; };
    const [a, b] = [await cut('test'), await cut('production')], both = [['test', 'production'], ['production', 'test']] as const;
    const seen = await Promise.all([...both, ...both].map(([from, to]) => w.between(from, to)));
    assert.ok(seen.every(Boolean));
    for (const c of [a, b]) assert.ok((await w.copy(c.id)).activation);
  }
});
