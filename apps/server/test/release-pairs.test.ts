import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ActResult, Candidate, Intent } from '../../admin/src/release-contracts.ts';
import type { StageId } from '../src/releases/stages.ts';
import { stagesWorld, type StagesWorld } from './stages-world.ts';

// Test and Production begin with the same release. Each test goes on from the one before.
let w: StagesWorld;
before(async () => { w = await stagesWorld('pairs'); await w.drafts(); await w.publish(await w.frozen('test', w.everything())); await w.publish(await w.brought('test', 'production')); });
after(async () => { await w?.stop(); });

const said = (r: ActResult) => (r as { message?: string }).message ?? r.status;
/** The same change for both. */
const two = async (fieldId: string, value: string): Promise<[Candidate, Candidate]> => { const t = await w.correct('test', fieldId, value), p = await w.correct('production', fieldId, value); return [await w.copy(t.id), await w.copy(p.id)]; };
const other = (c: Candidate): Intent => { const t = c.together!; return { operationId: w.op(), candidateId: t.id, digest: t.digest, destinationId: t.destination.id, expectedGeneration: t.base.generation, policyVersion: t.policyVersion }; };
const both = (a: Candidate, b: Candidate, by = w.as('kit')) => by.approve({ ...w.intent(a), also: w.intent(b) });
const approvals = async (...copies: Candidate[]) => Promise.all(copies.map(async c => !!(await w.copy(c.id)).approval));
const go = async (c: Candidate, by = w.as('kit')) => by.activate(w.intent(await w.copy(c.id)));

test('one act approves the same pages for both, each publishes by itself, and one request sent twice counts once', async () => {
  const [t, p] = await two('opens', '2027-02-12');
  assert.deepEqual([t.together!.id, t.together!.destination.id, t.together!.changes, p.together!.id, p.together!.destination.id], [p.id, 'production', 1, t.id, 'test']);
  const request = { ...w.intent(t), also: other(t) };
  const answers = await Promise.all([w.as('kit').approve(request), w.as('kit').approve(request), w.as('kit').approve({ ...request.also, also: w.intent(t, { operationId: request.operationId }) })]);
  assert.deepEqual(answers, [{ status: 'applied' }, { status: 'applied' }, { status: 'applied' }]);
  for (const [i, c] of [[request, t], [request.also, p]] as const) assert.deepEqual(await w.as('kit').operation(i.operationId), { status: 'applied', candidateId: c.id });
  const now = await w.copy(t.id); assert.deepEqual([now.approval?.by, now.together], ['Kit', undefined]);
  assert.deepEqual(await go(t), { status: 'applied' });
  assert.match(await w.page('production'), />5 February/, 'publishing on Test changes nothing on Production');
  assert.deepEqual(await go(p), { status: 'applied' });
  assert.equal((await w.live('test')).bundle, (await w.live('production')).bundle);
  assert.equal((await w.admin.query('SELECT FROM releases.approvals WHERE candidate = ANY ($1)', [[t.id, p.id]])).rowCount, 2);
});

test('both or neither: whatever stops one leaves the other without an approval too', async () => {
  const [t, p] = await two('opens', '2027-02-13'), wrong = async (more: Partial<Intent>, answer: RegExp) => {
    for (const [a, b] of [[w.intent(t), w.intent(p, more)], [w.intent(p, more), w.intent(t)]] as const) assert.match(said(await w.as('kit').approve({ ...a, also: b })), answer);
    assert.deepEqual(await approvals(t, p), [false, false]);
  };
  await wrong({ digest: t.digest }, /isn’t the copy you reviewed/); await wrong({ expectedGeneration: 0 }, /isn’t the copy you reviewed/); await wrong({ policyVersion: 'p99' }, /rules changed/); await wrong({ candidateId: 'c-9999' }, /denied/); await wrong({ destinationId: 'dev' }, /denied/); await wrong({ destinationId: 'elsewhere' }, /denied/);
  assert.match(said(await both(t, t)), /settled|already approved|one at a time/);
  // Someone who may approve on Test alone, and the one who prepared both.
  await w.allowed('production', 'kit', ['publish']);
  assert.equal((await w.copy(t.id)).together, undefined);
  assert.equal(said(await both(t, p)), 'denied'); assert.equal(said(await both(p, t)), 'denied');
  await w.allowed('production', 'kit', ['approve', 'publish']);
  assert.equal(said(await both(t, p, w.as('jo'))), 'denied');
  assert.deepEqual(await approvals(t, p), [false, false]);
  // An operation ID of one request can’t carry the half of another.
  const i = w.intent(t); assert.deepEqual(await w.as('kit').approve(i), { status: 'applied' });
  assert.match(said(await w.as('kit').approve({ ...i, also: w.intent(p) })), /already settled/);
  assert.match(said(await both(t, p)), /already approved/);
  assert.deepEqual(await approvals(t, p), [true, false]);
});

test('different pages are reviewed one by one, and so are stages that say so', async () => {
  const [t, p] = [await w.correct('test', 'opens', '2027-02-14'), await w.correct('production', 'opens', '2027-02-15')];
  assert.equal((await w.copy(t.id)).together, undefined);
  assert.match(said(await both(t, p)), /Test site and Production would get different pages/);
  await w.terms('production', { together: false });
  const [a, b] = await two('opens', '2027-02-16');
  assert.equal(a.together, undefined); assert.match(said(await both(a, b)), /one at a time/);
  await w.terms('production', { together: null, after: 'test' });
  const [c, d] = await two('opens', '2027-02-17');
  assert.equal(c.together, undefined); assert.match(said(await both(c, d)), /Test site has to serve exactly these pages/);
  await w.terms('production', { after: null });
  // Development isn’t the stage before Production.
  await w.publish(await w.brought('production', 'dev'));
  const e = await w.correct('dev', 'opens', '2027-02-18'), f = await w.correct('production', 'opens', '2027-02-18');
  assert.match(said(await both(e, f)), /Development and Production are approved one at a time/);
  assert.deepEqual(await approvals(t, p, a, b, c, d, e, f), Array(8).fill(false));
});

test('Test going out, or its rules changing, leaves Production’s approval. Losing the right to publish there stops it', async () => {
  const [t, p] = await two('opens', '2027-02-19');
  assert.deepEqual(await both(t, p), { status: 'applied' });
  assert.deepEqual(await go(t), { status: 'applied' });
  await w.terms('test', { search: true }); await w.terms('test', { search: false });
  assert.deepEqual(await approvals(p), [true]);
  // Kit may still do everything on Test.
  await w.allowed('production', 'kit', ['approve']);
  assert.equal(said(await go(p)), 'denied');
  await w.publish(await w.correct('test', 'closes', '2027-04-20'));
  assert.match(await w.page('production'), />12 February/);
  // A right given back brings back publishing, because the approval never ended. Losing the right to approve ends it for good.
  await w.allowed('production', 'kit', ['approve', 'publish']);
  assert.deepEqual(await approvals(p), [true]);
  await w.allowed('production', 'kit', ['publish']); await w.allowed('production', 'kit', ['approve', 'publish']);
  assert.match((await w.copy(p.id)).approvalEnded!, /may no longer approve it/);
  assert.match(said(await go(p)), /needs approval first/);
});

test('a right taken away while the switch is on its way there stops it, and Test is as it was', async () => {
  await w.publish(await w.brought('production', 'test', { choices: (await w.between('production', 'test'))!.kept.map(({ recordId, fieldId }) => ({ recordId, fieldId, take: 'source' as const })) }));
  const [t, p] = await two('opens', '2027-02-20'), before = await w.live('production');
  assert.deepEqual(await both(t, p), { status: 'applied' }); assert.deepEqual(await go(t), { status: 'applied' });
  const by = w.as('kit', w.stopping('production', async step => { if (step === 'recorded') await w.admin.query("DELETE FROM draft_grants WHERE actor = 'kit' AND name = 'tides' AND field = 'opens'"); }));
  assert.equal(said(await go(p, by)), 'denied');
  assert.deepEqual(await w.live('production'), before);
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) VALUES ('alder-street', 'tides', 'kit', 'read', 'opens')");
  assert.deepEqual(await go(p), { status: 'applied' });
});

test('once both are live, what was put back on Test since is Test’s change', async () => {
  const [t, p] = await two('summary', 'For both.');
  assert.deepEqual(await both(t, p), { status: 'applied' });
  for (const c of [t, p]) { assert.deepEqual(await go(c), { status: 'applied' }); await w.as('kit').check({ candidateId: c.id, generation: c.base.generation + 1 }); }
  assert.deepEqual((await w.between('test', 'production'))!.base, [(await w.live('production')).releaseId], 'named as Production knows it');
  await w.publish(await w.correct('test', 'summary', served()));
  const b = (await w.between('test', 'production'))!;
  assert.deepEqual([b.goes.map(l => l.fieldId), b.kept, b.choose], [['summary'], [], []]);
  function served() { return String(t.included[0]!.before); }
});

test('a copy that was approved again with another one counts as one with that', async () => {
  await w.publish(await w.brought('test', 'production'));
  const [t, p] = await two('summary', 'Once more.');
  assert.deepEqual(await both(t, p), { status: 'applied' });
  // Test’s rules change, so its approval ends. Production goes out and on.
  await w.terms('test', { search: true }); await w.terms('test', { search: false });
  assert.deepEqual(await go(p), { status: 'applied' });
  await w.publish(await w.correct('production', 'summary', 'Corrected live.'));
  const again = await w.correct('production', 'summary', 'Once more.'), now = await w.copy(t.id);
  assert.equal(now.together!.id, again.id);
  assert.deepEqual(await both(now, await w.copy(again.id)), { status: 'applied' });
  assert.deepEqual(await go(t), { status: 'applied' });
  // Not the release that went out before the second approval, so nothing in between is skipped.
  assert.ok(!(await w.between('test', 'production'))!.base.includes(`p-${p.base.generation + 1}`));
  assert.deepEqual(await go(again), { status: 'applied' });
  assert.deepEqual((await w.between('test', 'production'))!.base, [(await w.live('production')).releaseId]);
});

test('the other copy is named with its page design, and only to someone who may approve that one', async () => {
  const blue = await w.coloured('#38586a'), by = w.as('jo', { all: { design: blue } });
  await w.publish(await w.made(await w.freeze('test', [], { design: blue.id }, by)));
  const t = await w.correct('test', 'closes', '2027-05-20'), closes = [w.change('closes', '2027-05-20')];
  const p = await w.made(await w.freeze('production', closes, { design: blue.id, note: 'With the new look' }, by));
  const seen = (await w.copy(t.id)).together!;
  assert.deepEqual([seen.id, seen.design!.after, seen.design!.before === p.design!.before, seen.note, t.design!.before === t.design!.after], [p.id, blue.id, true, 'With the new look', true]);
  // Kit made this one for Production, so someone else has to approve it there.
  await w.allowed('production', 'kit', ['prepare', 'approve', 'publish']);
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) VALUES ('alder-street', 'tides', 'kit', 'save', 'closes')");
  const own = await w.made(await w.freeze('production', closes, { design: blue.id }, w.as('kit', { all: { design: blue } })));
  assert.equal((await w.copy(t.id)).together, undefined); assert.equal(said(await both(t, own)), 'denied');
  await w.allowed('production', 'kit', ['approve', 'publish']);
  assert.deepEqual(await approvals(t, own), [false, false]);
  await w.publish(await w.copy(p.id)); await w.publish(await w.copy(t.id));
  // One that goes back a release says that too.
  for (const c of await two('closes', '2027-05-21')) await w.publish(c);
  const from = await w.live('production');
  for (const c of await two('closes', '2027-05-22')) await w.publish(c);
  await w.made(await w.as('jo').restore({ operationId: w.op(), destinationId: 'production', expectedGeneration: from.generation + 1, releaseId: from.releaseId, part: 'all', removes: [], note: '' }));
  const same = await w.correct('test', 'closes', '2027-05-21');
  assert.deepEqual((await w.copy(same.id)).together!.restores, { releaseId: from.releaseId, part: 'all' });
});

test('approvals of both and publishes on each, all at once, leave whole releases only', async () => {
  const stages: StageId[] = ['test', 'production'];
  for (let round = 0; round < 4; round++) {
    const [t, p] = await two('closes', `2027-05-0${round + 1}`);
    const answers = await Promise.all([both(t, p), both(p, t), w.as('kit').approve(w.intent(t)), w.as('kit').approve(w.intent(p)), go(t), go(p)]);
    assert.ok(answers.every(a => ['applied', 'changed'].includes(a.status)), JSON.stringify(answers));
    assert.deepEqual(await approvals(t, p), [true, true]);
    for (const c of [t, p]) if (!(await w.copy(c.id)).activation) assert.deepEqual(await go(c), { status: 'applied' });
    const [a, b] = await Promise.all(stages.map(s => w.live(s))); assert.equal(a!.bundle, b!.bundle);
  }
});
