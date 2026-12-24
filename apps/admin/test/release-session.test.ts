import { test } from 'node:test';
import assert from 'node:assert/strict';
import { served, unfinished } from '../example/fixture.ts';
import { MemoryDrafts } from '../example/memory-drafts.ts';
import { MemoryReleases } from '../example/memory-releases.ts';
import type { RecoveryStore } from '../src/contracts.ts';
import type { ApproveRequest, Candidate, Change, ReleaseGateway, Together } from '../src/release-contracts.ts';
import { ReleaseSession } from '../src/release-session.ts';
import { describeRelease, togetherWords } from '../src/release-status.ts';

const date = (value = '2027-02-12'): Change => ({ recordId: 'tides', fieldId: 'opens', value });
const page = '/exhibitions/tides';
function store(): RecoveryStore & { value: string | null } {
  return { value: null, load() { return this.value; }, store(_, v) { this.value = v; }, clear() { this.value = null; } };
}
async function setup() {
  const drafts = new MemoryDrafts(served);
  let n = 0;
  const edit = async (actor: string, fieldId: string, value: never | unknown) => {
    const d = drafts.current('tides');
    await drafts.as(actor).save({ draftId: 'tides', operationId: `e${++n}`, baseRevision: d.revision, body: { ...d.body, [fieldId]: value as string } });
  };
  for (const u of unfinished) await edit(u.actor, u.fieldId, u.value);
  const site = new MemoryReleases(drafts, served);
  const freeze = async (changes: Change[], by = 'Jo') => {
    const { serving } = (await site.as(by).compare({ recordId: 'tides', destinationId: 'test' }))!;
    const r = await site.as(by).freeze({ operationId: `f${++n}`, destinationId: 'test', expectedGeneration: serving.generation, changes, note: '' });
    assert.equal(r.status, 'frozen');
    return r.status === 'frozen' ? r.candidateId : '';
  };
  const open = async (candidateId: string, as = 'Kit', recovery?: RecoveryStore, gateway: ReleaseGateway = site.as(as)) => {
    const s = new ReleaseSession({ candidateId, gateway, newId: () => `op${++n}`, ...(recovery ? { recovery } : {}) });
    await s.open();
    return s;
  };
  return { drafts, site, edit, freeze, open };
}

test('a date correction goes out alone and the unfinished work stays behind', async () => {
  const { site, edit, freeze, open } = await setup();
  await edit('Jo', 'opens', '2027-02-12');
  const s = await open(await freeze([date()]));
  const c = s.get().candidate!;
  assert.deepEqual(c.included.map(i => [i.fieldId, i.before, i.after]), [['opens', '2027-02-05', '2027-02-12']]);
  assert.deepEqual(c.leftOut.map(l => l.fieldId).sort(), ['cover', 'summary']);
  assert.deepEqual(c.pages.map(p => p.path), ['/', '/exhibitions', page]);
  await s.approve();
  assert.match(site.visit(page)!, /5 February/, 'approving publishes nothing');
  await s.publish();
  assert.match(site.visit(page)!, /12 February/);
  assert.match(site.visit('/exhibitions')!, /12 February/);
  assert.match(site.visit(page)!, /one for each day of a spring/);
  assert.equal(s.get().candidate!.activation!.check.state, 'matched');
});

test('an edit after freezing doesn’t reach the copy', async () => {
  const { site, edit, freeze, open } = await setup();
  await edit('Jo', 'opens', '2027-02-12');
  const s = await open(await freeze([date()]));
  const { digest } = s.get().candidate!;
  await edit('Ana', 'opens', '2027-02-26');
  await s.approve(); await s.publish();
  assert.equal(s.get().candidate!.digest, digest);
  assert.match(site.visit(page)!, /12 February/);
});

test('a lost publish reply is looked up, never sent again', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let sent = 0;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, activate: i => (sent++, gateway.activate(i)) });
  await s.approve();
  site.failNext('lose-reply');
  await s.publish();
  assert.equal(sent, 1);
  assert.equal(s.get().uncertain, null);
  assert.equal(s.get().candidate!.activation!.releaseId, 't-2');
});

test('if nobody can say whether it was published, it waits and offers nothing else', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let answer = false;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, operation: id => (answer ? gateway.operation(id) : Promise.reject(new Error('No connection'))) });
  await s.approve();
  site.failNext('lose-reply');
  await s.publish();
  assert.equal(s.get().uncertain?.what, 'publish');
  assert.equal(s.can().publish, false);
  assert.equal(s.can().approve, false);
  answer = true;
  await s.settle();
  assert.equal(s.get().uncertain, null);
  assert.equal(s.get().candidate!.activation!.releaseId, 't-2');
  assert.equal(s.get().candidate!.activation!.check.state, 'matched', 'a publish found later is checked like any other');
});

test('stopping before the switch leaves the old release and says it didn’t happen', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let sent = 0;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, activate: i => (sent++, gateway.activate(i)) });
  await s.approve();
  site.failNext('stop-before-switch');
  await s.publish();
  assert.equal(sent, 1, 'trying again is left to a person');
  assert.match(site.visit(page)!, /5 February/);
  assert.match(s.get().refusal!, /wasn’t published/);
  assert.equal(s.can().publish, true, 'a person may choose to publish again');
});

test('a reopened, interrupted publish is settled before anything is offered', async () => {
  const { site, freeze, open } = await setup();
  const kept = store();
  const gateway = site.as('Kit');
  const id = await freeze([date()]);
  const first = await open(id, 'Kit', kept, { ...gateway, operation: () => Promise.reject(new Error('Closed')) });
  await first.approve();
  site.failNext('lose-reply');
  await first.publish();
  assert.ok(kept.value);
  const again = await open(id, 'Kit', kept);
  assert.equal(again.get().candidate!.activation!.releaseId, 't-2');
  assert.equal(again.get().uncertain, null);
  assert.equal(kept.value, null);
});

test('a reopened, interrupted publish stays unknown while the copy can’t be read', async () => {
  const { site, freeze, open } = await setup();
  const kept = store();
  const gateway = site.as('Kit');
  const id = await freeze([date()]);
  const first = await open(id, 'Kit', kept, { ...gateway, operation: () => Promise.reject(new Error('Closed')) });
  await first.approve(); site.failNext('lose-reply'); await first.publish();
  assert.match(site.visit(page)!, /12 February/);

  let up = false;
  const again = await open(id, 'Kit', kept, { ...gateway, candidate: c => (up ? gateway.candidate(c) : Promise.reject(new Error('No connection'))) });
  assert.equal(again.get().phase, 'unavailable');
  assert.equal(again.get().uncertain?.what, 'publish');
  assert.match(describeRelease(again.get()).detail, /may or may not/);
  up = true;
  await again.refresh();
  assert.deepEqual(again.can(), { approve: false, publish: false, check: false, rebuild: false });
  await again.open();
  assert.equal(again.get().uncertain, null);
  assert.equal(again.get().candidate!.activation!.releaseId, 't-2');
});

test('an old error reopened after a newer correction offers neither retry nor restore', async () => {
  const { site, freeze, open } = await setup();
  const kept = store();
  const gateway = site.as('Kit');
  const old = await freeze([date('2027-02-12')]);
  const first = await open(old, 'Kit', kept, { ...gateway, operation: () => Promise.reject(new Error('Closed')) });
  await first.approve(); site.failNext('lose-reply'); await first.publish();
  const newer = await open(await freeze([date('2027-02-13')]));
  await newer.approve(); await newer.publish();

  const again = await open(old, 'Kit', kept);
  assert.deepEqual(again.can(), { approve: false, publish: false, check: false, rebuild: false });
  assert.match(site.visit(page)!, /13 February/);
  await again.publish(); await again.check();
  assert.match(site.visit(page)!, /13 February/);
});

test('a copy built on an older release can’t be approved or published, only rebuilt', async () => {
  const { site, freeze, open } = await setup();
  const [a, b] = [await freeze([date('2027-02-12')]), await freeze([date('2027-02-13')])];
  const second = await open(b); await second.approve();
  const first = await open(a); await first.approve(); await first.publish();
  await second.publish();
  assert.match(site.visit(page)!, /12 February/);
  await second.refresh();
  assert.deepEqual(second.can(), { approve: false, publish: false, check: false, rebuild: true });
});

test('a failed check keeps the publish and offers only to check again', async () => {
  const { site, freeze, open } = await setup();
  const s = await open(await freeze([date()]));
  await s.approve();
  site.stuck = '/exhibitions';
  await s.publish();
  const { activation } = s.get().candidate!;
  assert.equal(activation!.check.state, 'failed');
  assert.deepEqual(activation!.check.pages.filter(p => p.result !== 'matched').map(p => p.path), ['/exhibitions']);
  assert.equal(s.can().publish, false);
  site.stuck = null;
  await s.check();
  assert.equal(s.get().candidate!.activation!.check.state, 'matched');
});

test('an interrupted check is neither a failed publish nor a success', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let up = false;
  const copy = await freeze([date()]);
  const s = await open(copy, 'Kit', undefined, { ...gateway, check: r => (up ? gateway.check(r) : Promise.reject(new Error('Stopped'))) });
  await s.approve(); await s.publish();
  assert.match(site.visit(page)!, /12 February/);
  assert.equal(describeRelease(s.get()).short, 'Published, not checked yet');
  assert.match(s.get().refusal!, /check didn’t finish.*still published/);
  assert.deepEqual(s.can(), { approve: false, publish: false, check: true, rebuild: false });
  const later = await open(copy);
  assert.equal(describeRelease(later.get()).short, 'Published, not checked yet', 'and so it stays for the next person');
  up = true;
  await s.check();
  assert.equal(describeRelease(s.get()).short, 'Published and checked');
});

test('a publish found by looking it up is checked once', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let checks = 0;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, check: () => { checks++; return Promise.reject(new Error('Stopped')); } });
  await s.approve(); site.failNext('lose-reply'); await s.publish();
  assert.equal(s.get().candidate!.activation!.check.state, 'not-checked');
  assert.equal(checks, 1);
});

test('only a blocker on what is included stops it', async () => {
  const { site, freeze, open } = await setup();
  site.threads = [{ id: 'q1', recordId: 'tides', fieldId: 'cover', message: 'Kit asked about the cover.' }];
  const s = await open(await freeze([date()]));
  assert.equal(s.can().approve, true);
  await s.approve();
  site.threads.push({ id: 'q2', recordId: 'tides', fieldId: 'opens', message: 'Is the 12th a private view?' });
  await s.publish();
  assert.match(site.visit(page)!, /5 February/);
  assert.match(s.get().refusal!, /private view/);
  assert.equal(s.can().publish, false);
});

test('a contributor can’t approve their own work when the site asks for someone else', async () => {
  const { site, freeze, open } = await setup();
  site.reviewers.add('Jo');
  const id = await freeze([date()]);
  assert.equal((await open(id, 'Jo')).can().approve, false);
  site.independent = false;
  assert.equal((await open(id, 'Jo')).can().approve, true);
});

test('one act approves and publishes the exact copy, for someone who may do both', async () => {
  const { site, edit, freeze, open } = await setup();
  site.independent = false;
  const gateway = site.as('Kit'), sent: string[] = [];
  const s = await open(await freeze([date()], 'Kit'), 'Kit', undefined, { ...gateway, approve: i => (sent.push(`approve ${i.digest}`), gateway.approve(i)), activate: i => (sent.push(`publish ${i.digest}`), gateway.activate(i)) });
  const { digest } = s.get().candidate!;
  await edit('Ana', 'opens', '2027-02-26');
  await Promise.all([s.publishNow(), s.publishNow()]);
  assert.deepEqual(sent, [`approve ${digest}`, `publish ${digest}`], 'each once, for the copy they saw made');
  const c = s.get().candidate!;
  assert.equal(c.approval!.by, 'Kit', 'the approval is a record of its own');
  assert.equal(c.activation!.check.state, 'matched');
  assert.match(site.visit(page)!, /12 February/);
});

test('one act stops where the person’s rights do', async () => {
  const { site, freeze, open } = await setup();
  const id = await freeze([date()], 'Kit');
  const own = await open(id); // Kit made it, and the site asks for someone else.
  await own.publishNow();
  assert.equal(own.get().candidate!.approval, null);
  const jo = await open(id, 'Jo');
  await jo.publishNow();
  assert.equal(jo.get().candidate!.approval, null);
  assert.match(site.visit(page)!, /5 February/);
});

test('one act that is refused at the approval doesn’t go on to publish', async () => {
  const { site, freeze, open } = await setup();
  site.independent = false;
  const gateway = site.as('Kit');
  let published = 0;
  const s = await open(await freeze([date()], 'Kit'), 'Kit', undefined, { ...gateway, activate: i => (published++, gateway.activate(i)) });
  site.policyVersion = 'p2';
  await s.publishNow();
  assert.equal(published, 0);
  assert.ok(s.get().refusal);
  assert.match(site.visit(page)!, /5 February/);
});

test('one act survives a lost answer to either half, and sends neither again', async () => {
  for (const lost of ['approve', 'publish']) {
    const { site, freeze, open } = await setup();
    site.independent = false;
    const gateway = site.as('Kit'), sent: string[] = [];
    const s = await open(await freeze([date()], 'Kit'), 'Kit', undefined, { ...gateway,
      approve: i => { sent.push('approve'); if (lost === 'approve') site.failNext('lose-reply'); return gateway.approve(i); },
      activate: i => { sent.push('publish'); if (lost === 'publish') site.failNext('lose-reply'); return gateway.activate(i); } });
    await s.publishNow();
    assert.deepEqual(sent, ['approve', 'publish'], lost);
    assert.equal(s.get().candidate!.activation!.releaseId, 't-2', lost);
  }
});

test('one act waits when nobody can say whether the approval was recorded', async () => {
  const { site, freeze, open } = await setup();
  site.independent = false;
  const gateway = site.as('Kit');
  let published = 0;
  const s = await open(await freeze([date()], 'Kit'), 'Kit', undefined, { ...gateway, operation: () => Promise.reject(new Error('No connection')), activate: i => (published++, gateway.activate(i)) });
  site.failNext('lose-reply');
  await s.publishNow();
  assert.equal(s.get().uncertain?.what, 'approve');
  assert.equal(published, 0);
});

test('changed review rules end an earlier approval', async () => {
  const { site, freeze, open } = await setup();
  const s = await open(await freeze([date()]));
  await s.approve();
  site.policyVersion = 'p2';
  await s.publish();
  assert.match(site.visit(page)!, /5 February/);
  assert.equal(s.get().candidate!.approval, null);
  assert.equal(s.can().publish, false);
});

test('pressing publish twice publishes once', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let sent = 0;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, activate: i => (sent++, gateway.activate(i)) });
  await s.approve();
  await Promise.all([s.publish(), s.publish()]);
  assert.equal(sent, 1, 'the server is not what stops the second one');
  assert.equal(s.get().candidate!.activation!.generation, 2);
});

test('losing access removes the copy from the screen', async () => {
  const { site, freeze, open } = await setup();
  const s = await open(await freeze([date()]));
  site.access = false;
  await s.refresh();
  assert.equal(s.get().phase, 'denied');
  assert.equal(s.get().candidate, null);
});

test('a correction that differs from the draft leaves the draft alone and is flagged later', async () => {
  const { drafts, site, edit, freeze, open } = await setup();
  await edit('Ana', 'opens', '2027-02-19');
  const s = await open(await freeze([date('2027-02-12')]));
  assert.equal(s.get().candidate!.included[0]!.differsFromDraft, true);
  await s.approve(); await s.publish();
  assert.equal(drafts.current('tides').body.opens, '2027-02-19');
  const later = (await site.as('Jo').compare({ recordId: 'tides', destinationId: 'test' }))!;
  const opens = later.differences.find(d => d.fieldId === 'opens')!;
  assert.deepEqual([opens.live, opens.draft, opens.corrected], ['2027-02-12', '2027-02-19', { releaseId: 't-2' }]);
});

test('nothing is offered from a copy that is old, unplaceable or not theirs to publish', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  const none = { approve: false, publish: false, check: false, rebuild: false };
  let change: (c: Candidate) => Candidate | null = c => c;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, candidate: async id => {
    const r = await gateway.candidate(id);
    if (r.status !== 'ok') return r;
    const candidate = change(r.candidate);
    if (!candidate) throw new Error('No connection');
    return { ...r, candidate };
  } });
  await s.approve();
  assert.deepEqual(s.can(), { ...none, publish: true });
  change = () => null; await s.refresh();
  assert.equal(s.get().fresh, false); assert.deepEqual(s.can(), none, 'the last read failed');
  change = c => ({ ...c, serving: null }); await s.refresh();
  assert.deepEqual(s.can(), none, 'the destination can’t be read');
  change = c => ({ ...c, may: { ...c.may, publish: 'A publisher needs to do this.' } }); await s.refresh();
  assert.deepEqual(s.can(), none, 'someone else publishes');
});

test('a finished check with no page to read isn’t offered again, but an unfinished or failed one is', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let checks = 0, state: 'matched' | 'failed' | 'not-checked' = 'matched', pages: Candidate['pages'] = [];
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, check: r => (checks++, gateway.check(r)), candidate: async id => {
    const r = await gateway.candidate(id);
    if (r.status !== 'ok' || !r.candidate.activation || !checks) return r;
    return { ...r, candidate: { ...r.candidate, pages, activation: { ...r.candidate.activation, check: { state, pages: [] } } } };
  } });
  await s.approve(); await s.publish();
  assert.equal(checks, 1);
  assert.equal(s.can().check, false);
  await s.check();
  assert.equal(checks, 1);
  for (const next of ['failed', 'not-checked'] as const) { state = next; await s.refresh(); assert.equal(s.can().check, true, next); }
  state = 'matched'; pages = [{ path: page, label: 'Tides' }]; await s.refresh();
  assert.equal(s.can().check, true, 'a changed page that nobody read');
});

test('an older read that arrives after access ended brings nothing back', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let hold: Promise<void> | null = null;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, candidate: async id => { const r = await gateway.candidate(id), wait = hold; hold = null; await wait; return r; } });
  let go = () => {};
  hold = new Promise<void>(done => { go = done; });
  const slow = s.refresh();
  await Promise.resolve();
  site.access = false;
  await s.refresh();
  assert.equal(s.get().phase, 'denied');
  go(); await slow;
  assert.equal(s.get().phase, 'denied');
  assert.equal(s.get().candidate, null);
  assert.deepEqual(s.can(), { approve: false, publish: false, check: false, rebuild: false });
});

test('a refusal that arrives as access ends shows none of the server’s reason', async () => {
  const { site, freeze, open } = await setup();
  const s = await open(await freeze([date()]));
  site.threads.push({ id: 'q', recordId: 'tides', fieldId: 'opens', message: 'Is the 12th a private view?' });
  const gateway = site.as('Kit');
  const late = await open(s.get().candidate!.id, 'Kit', undefined, { ...gateway, approve: async i => { const r = await gateway.approve(i); site.access = false; return r; }, candidate: async id => { const r = await gateway.candidate(id); return r.status === 'ok' ? { ...r, candidate: { ...r.candidate, blockers: [] } } : r; } });
  await late.approve();
  assert.equal(late.get().phase, 'denied');
  assert.doesNotMatch(late.get().refusal ?? '', /private view/);
  assert.match(late.get().refusal ?? '', /approval wasn’t recorded/i);
});

test('a denial still counts when a later read got no answer', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let hold: Promise<void> | null = null, down = false;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, candidate: async id => {
    if (down) throw new Error('offline');
    const r = await gateway.candidate(id), wait = hold; hold = null; await wait; return r;
  } });
  let go = () => {};
  hold = new Promise<void>(done => { go = done; });
  site.access = false;
  const slow = s.refresh();
  down = true;
  await s.refresh();
  assert.equal(s.get().phase, 'ready', 'no answer takes nothing away');
  go(); await slow;
  assert.equal(s.get().phase, 'denied');
  assert.equal(s.get().candidate, null);
});

test('denied stays denied when a later read gets no answer, until a fresh one is allowed', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  let down = false;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, candidate: async id => { if (down) throw new Error('offline'); return gateway.candidate(id); } });
  site.access = false;
  await s.refresh();
  down = true;
  await s.refresh();
  assert.equal(s.get().phase, 'denied');
  assert.equal(s.get().candidate, null);
  down = false; site.access = true;
  await s.refresh();
  assert.equal(s.get().phase, 'ready');
});

test('not found, asked for before a denial, doesn’t replace it', async () => {
  const { site, freeze, open } = await setup();
  const gateway = site.as('Kit');
  const replies: ((r: Awaited<ReturnType<ReleaseGateway['candidate']>>) => void)[] = [];
  let by = false;
  const s = await open(await freeze([date()]), 'Kit', undefined, { ...gateway, candidate: id => by ? new Promise(done => { replies.push(done); }) : gateway.candidate(id) });
  by = true;
  const first = s.refresh(), second = s.refresh();
  replies[0]!({ status: 'denied' }); await first;
  replies[1]!({ status: 'missing' });
  await new Promise(done => setImmediate(done));
  assert.equal(s.get().phase, 'denied');
  assert.equal(replies.length, 3, 'asked for afresh');
  replies[2]!({ status: 'missing' }); await second;
  assert.equal(s.get().phase, 'missing');
});

test('pressing Look again twice while a lost reply is being looked up still ends with its answer', async () => {
  const { site, freeze, open } = await setup();
  const id = await freeze([date()]), kept = store();
  kept.value = JSON.stringify({ what: 'approve', operationId: 'lost' });
  const real = site.as('Kit'), answers: ((r: { status: 'not-applied' }) => void)[] = [];
  let slow = false;
  const s = await open(id, 'Kit', kept, { ...real, operation: () => slow ? new Promise(go => { answers.push(go); }) : Promise.resolve({ status: 'unknown' }) });
  slow = true;
  const first = s.open();
  while (!answers.length) await new Promise(r => setImmediate(r));
  const second = s.open();
  await new Promise(r => setTimeout(r, 5));
  for (const go of answers) go({ status: 'not-applied' });
  await Promise.all([first, second]);
  assert.deepEqual([s.get().doing, s.get().uncertain], [null, null]);
  assert.equal(s.can().approve, true);
});

test('two answers to one lost reply, one overtaken by a new action, leave that action alone', async () => {
  const { site, freeze, open } = await setup();
  const id = await freeze([date()]);
  await (await open(id)).approve();
  const real = site.as('Kit'), waits: (() => void)[] = [], kept = store();
  kept.value = JSON.stringify({ what: 'approve', operationId: 'lost' });
  let hold = false, sent = 0;
  const s = await open(id, 'Kit', kept, { ...real,
    operation: async () => hold ? { status: 'applied', candidateId: id } : { status: 'unknown' },
    candidate: async c => { const said = await real.candidate(c); if (hold) await new Promise<void>(go => { waits.push(go); }); return said; },
    activate: () => { sent++; return new Promise(() => {}); } });
  assert.ok(s.get().uncertain);
  hold = true;
  const quiet = s.settle(true), pressed = s.settle();
  while (waits.length < 2) await new Promise(r => setImmediate(r));
  waits[1]!(); await pressed;
  assert.equal(s.get().uncertain, null);
  void s.publish();
  waits[0]!(); await quiet;
  assert.equal(s.get().doing, 'publish');
  await s.publish();
  assert.equal(sent, 1);
});

const twin: Together = { id: 'c-9', digest: 'sha256:9', destination: { id: 'production', label: 'Production', url: '' }, base: { releaseId: 'p-11', generation: 11 }, policyVersion: 'p3', changes: 1, note: '' };
/** A copy with a twin for Production, as the server gives both until one is approved. */
async function paired(answer: ReleaseGateway['approve'], operation: ReleaseGateway['operation'] = async () => ({ status: 'unknown' }), kept = store()) {
  const { site, freeze } = await setup(), id = await freeze([date()]), real = site.as('Kit'), sent: ApproveRequest[] = [];
  let approved = false, n = 0;
  const said = async (): Promise<{ status: 'ok'; candidate: Candidate }> => { const c = await real.candidate(id); assert.equal(c.status, 'ok'); const candidate = (c as { candidate: Candidate }).candidate; return { status: 'ok', candidate: approved ? { ...candidate, approval: { by: 'Kit', at: '2026-12-24T11:00:00Z' } } : { ...candidate, together: twin } }; };
  const s = new ReleaseSession({ candidateId: id, recovery: kept, newId: () => `op${++n}`, gateway: { ...real, candidate: said, operation, approve: async r => { sent.push(structuredClone(r)); return answer(r); } } });
  return { s, id, sent, kept, now: (yes: boolean) => { approved = yes; } };
}

test('one approval for two copies names both as they were seen, and afterwards says which the other was', async () => {
  const p = await paired(async () => { p.now(true); return { status: 'applied' }; });
  await p.s.open(); const c = p.s.get().candidate!;
  await p.s.approve(c.together);
  assert.deepEqual(p.sent, [{ operationId: 'op1', candidateId: p.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion,
    also: { operationId: 'op2', candidateId: 'c-9', digest: 'sha256:9', destinationId: 'production', expectedGeneration: 11, policyVersion: 'p3' } }]);
  assert.deepEqual([p.s.get().also, p.s.get().refusal, p.s.get().candidate!.together], [{ id: 'c-9', label: 'Production' }, null, undefined]);
});

test('without the tick, only this copy is approved, and one act for all of it never takes another along', async () => {
  const p = await paired(async () => { p.now(true); return { status: 'applied' }; });
  await p.s.open(); await p.s.publishNow();
  assert.equal(p.sent.length, 1); assert.equal('also' in p.sent[0]!, false); assert.equal(p.s.get().also, null);
});

test('a lost reply about two copies is one question, also after a reload, and a refusal says that neither was approved', async () => {
  let settled = false;
  const lost = async () => { throw new Error('lost'); }, p = await paired(lost, async id => { assert.equal(id, 'op1'); return settled ? { status: 'applied', candidateId: 'c-7' } : { status: 'unknown' }; });
  await p.s.open(); await p.s.approve(p.s.get().candidate!.together);
  assert.deepEqual(JSON.parse(p.kept.value!), { what: 'approve', operationId: 'op1', also: { id: 'c-9', label: 'Production' } });
  assert.equal(p.s.can().approve, false); assert.equal(p.s.get().also, null, 'nobody knows yet');
  settled = true; p.now(true); await p.s.settle();
  assert.deepEqual(p.s.get().also, { id: 'c-9', label: 'Production' }); assert.equal(p.kept.value, null); assert.equal(p.sent.length, 1);

  const kept = store(); kept.value = JSON.stringify({ what: 'approve', operationId: 'op1', also: { id: 'c-9', label: 'Production' } });
  const later = await paired(lost, async () => ({ status: 'not-applied' }), kept);
  await later.s.open(); assert.equal(later.s.get().refusal, 'Neither approval was recorded.'); assert.equal(later.s.get().also, null); assert.equal(later.sent.length, 0);
  const odd = store(); odd.value = JSON.stringify({ what: 'approve', operationId: 'op1', also: 'c-9' });
  const other = await paired(lost, undefined, odd); await other.s.open(); assert.equal(other.s.get().uncertain, null, 'not something this wrote');
});

test('what differs where the other copy goes is all named', () => {
  const words = (more: Partial<Together>) => togetherWords({ ...twin, ...more }, id => id === 'room' ? 'Room' : id);
  assert.equal(words({}), 'There it replaces p-11, with 1 change.');
  assert.equal(words({ changes: 0, design: { before: 'a', after: 'b' }, note: 'After the redesign' }), 'There it replaces p-11, with no field changes and another page design. “After the redesign”');
  assert.equal(words({ changes: 3, removes: [{ path: '/a', label: 'A' }], drops: ['room'], restores: { releaseId: 'p-9', part: 'all' } }), 'There it replaces p-11, with 3 changes. It brings back p-9. A page goes: /a. Room stops showing.');
  assert.match(words({ removes: ['/a', '/b', '/c', '/d', '/e'].map(path => ({ path, label: path })), drops: ['room', 'floor'], restores: { releaseId: 'p-9', part: 'design' } }), /page design of p-9\. 5 pages go: \/a, \/b, \/c and 2 more\. Room and floor stop showing\.$/);
  assert.equal(words({ design: { before: 'a', after: 'a' } }), words({}));
});
