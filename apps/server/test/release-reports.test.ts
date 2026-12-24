import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { forServing } from '../src/database.ts';
import { addRunner, endRunner } from '../src/releases/reports.ts';
import { serve } from '../src/serve.ts';
import { http, type Reply } from './installation-kit.ts';
import { ORDER, stagesWorld, type StagesWorld } from './stages-world.ts';
import { SITE } from './release-world.ts';

// Production waits for a check. The runner only has the server’s address and its token. Each test goes on from the one before.
let w: StagesWorld, server: Awaited<ReturnType<typeof serve>>, token = '';
const CHECK = 'phone-controls', FOUND = [{ path: '/exhibitions/tides', what: '“Book” is cut off on the right' }];
before(async () => {
  w = await stagesWorld('reports'); await w.drafts(); await w.publish(await w.frozen('production', w.everything())); await w.publish(await w.frozen('test', w.everything()));
  const entry = join(mkdtempSync(join(tmpdir(), 'wiblet-reports-')), 'main.ts'); writeFileSync(entry, '');
  server = await serve({ port: 0, secret: w.state.secret, database: forServing(w.database), site: SITE, entry, publishing: ORDER.map(id => w.stage(id)) });
  await w.terms('production', { needs: { [CHECK]: '1' } });
  token = (await addRunner(w.admin, SITE, CHECK))!;
});
after(async () => { await server?.stop(); await w?.stop(); });

const send = (name: string, body: unknown, more: object = {}): Promise<Reply> => http(server.origin, 'POST', `/api/runner/${name}`, { body, origin: null, authorization: `Bearer ${token}`, ...more });
const waiting = async () => { const r = await send('waiting', {}); assert.equal(r.status, 200, r.text); return r.json.copies as any[]; };
/** What the runner sends about a copy, as that copy waits now. */
const about = async (c: Candidate, more: object = {}) => { const { candidateId, digest, terms, version } = (await waiting()).find(x => x.candidateId === c.id); return { candidateId, digest, terms, version, passed: true, found: [] as object[], ...more }; };
const report = async (c: Candidate, more: object = {}) => { const r = await send('report', await about(c, more)); assert.deepEqual([r.status, r.json], [201, { status: 'kept' }]); return w.copy(c.id); };
const state = (c: Candidate) => [c.reports![0]!.state, c.reports![0]!.said.map(r => [r.passed, r.counts]), c.blockers.map(b => b.id)];
const rows = async () => (await w.admin.query('SELECT count(*)::int AS n FROM releases.evidence')).rows[0].n;
const refused = async (act: 'approve' | 'activate', c: Candidate, says: RegExp) => { const r = await w.as('kit')[act](w.intent(c)) as { status: string; message: string }; assert.equal(r.status, 'changed'); assert.match(r.message, says); };

test('a report that hasn’t come holds the copy, and the words don’t blame the site. Once it has passed the copy goes out', async () => {
  const c = await w.correct('production', 'closes', '2027-06-01');
  assert.deepEqual(state(c), ['missing', [], ['report-phone-controls']]);
  assert.equal(c.blockers[0]!.message, 'The report “phone-controls” is missing. It hasn’t come yet. That doesn’t mean that something is wrong with the site.');
  await refused('approve', c, /report “phone-controls” is missing/);
  // Only copies for Production wait, and it hears of no person, note or value.
  const t = await w.correct('test', 'closes', '2027-06-01');
  assert.deepEqual([t.reports, t.blockers], [undefined, []]);
  assert.deepEqual(await waiting(), [{ candidateId: c.id, digest: c.digest, stage: 'production', terms: Number(c.policyVersion.slice(1)), version: '1', failed: false, pages: c.pages.map(p => p.path) }]);
  const passed = await report(c);
  assert.deepEqual(state(passed), ['passed', [[true, true]], []]);
  assert.deepEqual(await waiting(), []);
  assert.equal((await send('file', { candidateId: c.id, path: '/' })).status, 403, 'it has no more to read there');
  await w.publish(passed);
});

test('a report that failed says what and where, and a later pass on the same copy makes it unstable. Both stay', async () => {
  const c = await w.correct('production', 'closes', '2027-06-02'), failed = await report(c, { passed: false, found: FOUND });
  assert.deepEqual(state(failed), ['failed', [[false, true]], ['report-phone-controls']]);
  assert.equal(failed.blockers[0]!.message, 'The check “phone-controls” failed. /exhibitions/tides: “Book” is cut off on the right.');
  assert.deepEqual(failed.reports![0]!.said[0]!.found, FOUND);
  await refused('approve', c, /failed\. \/exhibitions\/tides: “Book”/);
  assert.equal((await waiting())[0].failed, true, 'it may be looked at again');
  const both = await report(c);
  assert.deepEqual(state(both), ['unstable', [[true, true], [false, true]], ['report-phone-controls']]);
  await refused('approve', c, /failed on this copy and passed another time/);
  await assert.rejects(w.admin.query('DELETE FROM releases.evidence'), /cannot change/); await assert.rejects(w.admin.query('UPDATE releases.evidence SET passed = true'), /cannot change/);
  await assert.rejects(w.admin.query('DELETE FROM releases.runners'), /can only be removed/);
  assert.deepEqual(await waiting(), []);
});

test('the same report twice adds nothing, also at the same moment, and two that differ are both kept', async () => {
  const c = await w.correct('production', 'closes', '2027-06-03'), good = await about(c), bad = { ...good, passed: false, found: FOUND }, before = await rows();
  const said = await Promise.all([good, good, good, good].map(x => send('report', x)));
  assert.ok(said.every(r => r.status < 300 && r.json.status === 'kept'), said.map(r => r.text).join());
  assert.equal(await rows(), before + 1);
  assert.deepEqual((await send('report', good)).status, 200);
  // Another run of the same program was still looking when the first one passed. Its failure isn’t lost.
  assert.equal((await send('report', bad)).status, 201);
  assert.equal((await w.copy(c.id)).reports![0]!.state, 'unstable'); assert.equal(await rows(), before + 2);
  const d = await w.correct('production', 'closes', '2027-06-04'), one = await about(d);
  await Promise.all([one, { ...one, passed: false, found: FOUND }].map(x => send('report', x)));
  assert.equal((await w.copy(d.id)).reports![0]!.state, 'unstable');
});

test('a copy made after a live correction starts without a report, and so does one after the check or the rules changed', async () => {
  const c = await report(await w.correct('production', 'closes', '2027-06-05')), sent = await w.approve(c);
  const correction = await report(await w.correct('production', 'opens', '2027-02-20'));
  await w.publish(correction);
  assert.deepEqual((await waiting()).filter(x => x.candidateId === c.id), [], 'the older copy can’t go out, so it doesn’t wait');
  assert.equal((await send('report', { candidateId: c.id, digest: c.digest, terms: Number(c.policyVersion.slice(1)), version: '1', passed: false, found: FOUND })).status, 403);
  assert.equal((await w.as('kit').activate(w.intent(sent))).status, 'changed');
  const d = await w.correct('production', 'closes', '2027-06-05');
  assert.deepEqual(state(d), ['missing', [], ['report-phone-controls']]);

  // By an older version of the check: kept, and it doesn’t count.
  await report(d, { version: '0.9' });
  assert.deepEqual(state(await w.copy(d.id)), ['missing', [[true, false]], ['report-phone-controls']]);
  assert.match((await w.copy(d.id)).blockers[0]!.message, /There is one, from an older version of the check or from before the rules changed, which doesn’t count/);
  const now = await w.approve(await report(d)), old = await about(await w.correct('production', 'closes', '2027-06-06'));
  // The rules change between the approval and the publish. The approval ends, and what was said under the old ones with it.
  await w.terms('production', { needs: { [CHECK]: '2' } });
  assert.equal((await w.as('kit').activate(w.intent(now))).status, 'changed');
  const after = await w.copy(d.id);
  assert.deepEqual([after.approval, state(after)], [null, ['missing', [[true, false], [true, false]], ['report-phone-controls']]]);
  await refused('activate', after, /is missing/);
  assert.deepEqual([(await send('report', old)).status, (await waiting()).map(x => x.version)], [409, ['2', '2']], 'a report that names the old rules is refused');
  // The same version under newer rules is asked for again too.
  await report(d, { version: '2' }); await w.terms('production', { search: false }); await w.terms('production', { search: true });
  assert.equal((await w.copy(d.id)).reports![0]!.state, 'missing');
  await w.publish(await report(d));
});

test('the last look before the switch asks for the report again', async () => {
  const c = await w.approve(await report(await w.correct('production', 'closes', '2027-06-07'))), bad = await send('waiting', {}), before = await w.live('production');
  assert.deepEqual(bad.json.copies.filter((x: any) => x.candidateId === c.id), []);
  const late = { candidateId: c.id, digest: c.digest, terms: Number(c.policyVersion.slice(1)), version: '2', passed: false, found: FOUND };
  const cut = w.as('kit', w.stopping('production', async step => { if (step === 'recorded') assert.equal((await send('report', late)).status, 201); }));
  const said = await cut.activate(w.intent(c)) as { status: string; message: string };
  assert.equal(said.status, 'changed'); assert.match(said.message, /failed on this copy and passed another time/);
  assert.deepEqual(await w.live('production'), before);
});

test('a runner reads the pages and pictures of a copy that waits for it, and nothing else at all', async () => {
  const c = await w.correct('production', 'title', 'Tides, not public'), t = await w.correct('test', 'title', 'Only for Test'), file = (candidateId: string, path: string) => send('file', { candidateId, path });
  const page = await file(c.id, '/exhibitions/tides'), html = Buffer.from(page.json.data, 'base64').toString(), [, picture] = /src="(\/media\/[^"]+)"/.exec(html)!;
  assert.match(html, /Tides, not public/); assert.equal(html, (await w.as('kit').page(c.id, 'after', '/exhibitions/tides'))!.replace(/src="data:[^"]+"/, `src="${picture}"`));
  assert.equal((await file(c.id, picture!)).json.type, 'image/svg+xml');
  assert.equal((await file(c.id, '/nothing')).status, 404);
  const live = (await w.live('production')).approved!.candidateId;
  // Another copy, what is live, a stage, a draft, and names nobody has.
  for (const id of [t.id, live, 'production', 'test', 'tides', 'c-999', "c-1' OR '1'='1"]) {
    const [read, said] = [await file(id, '/exhibitions/tides'), await send('report', { ...await about(c), candidateId: id })];
    assert.deepEqual([read.status, read.json, said.status, said.json], [403, { error: 'denied' }, 403, { error: 'denied' }], id);
  }
  const good = await about(c);
  for (const [name, body] of [['report', { ...good, digest: t.digest }], ['report', { ...good, terms: 1 }]] as const) assert.equal((await send(name, body)).status, 409);
  for (const [name, body] of [['report', { ...good, actor: 'kit' }], ['report', { ...good, passed: true, found: FOUND }], ['report', { ...good, passed: false }], ['report', { ...good, passed: false, found: [{ path: '/elsewhere', what: 'x' }] }], ['report', { ...good, passed: false, found: [{ path: '/', what: 'x'.repeat(301) }] }],
    ['report', { ...good, passed: false, found: [{ path: '/', what: 'two\nlines' }] }], ['report', { ...good, passed: false, found: Array(51).fill(FOUND[0]) }], ['report', { ...good, version: ['1'] }], ['report', []], ['waiting', { destinationId: 'test' }], ['file', { candidateId: c.id }]] as const) assert.equal((await send(name, body)).status, 400, JSON.stringify(body).slice(0, 100));
  assert.equal((await send('report', 'x'.repeat(200_001))).status, 413); assert.equal((await send('approve', {})).status, 404);
  // Its token is good for those three addresses. No other takes it, and they take nothing but it.
  for (const path of ['/api/release/candidate', '/api/release/approve', '/api/agent/draft/set-field']) assert.ok([401, 403].includes((await http(server.origin, 'POST', path, { body: { candidateId: c.id }, authorization: `Bearer ${token}`, ...(path.includes('agent') ? { origin: null } : {}) })).status), path);
  for (const path of ['/api/schema', '/api/exhibitions']) assert.equal((await http(server.origin, 'GET', path, { authorization: `Bearer ${token}` })).status, 401);
  for (const more of [{ authorization: null }, { authorization: 'Bearer wiblet_runner_' + 'x'.repeat(43) }, { authorization: `Bearer ${token}x` }, { authorization: null, cookie: `wiblet=${token}` }]) assert.equal((await send('waiting', {}, more)).status, 401);
  for (const more of [{ origin: server.origin }, { 'sec-fetch-site': 'same-origin' }]) assert.equal((await send('waiting', {}, more)).status, 403);
  assert.ok(!JSON.stringify((await w.admin.query('SELECT * FROM releases.runners')).rows).includes(token.slice(20)));
  // A name is one check, so this one can’t speak for another.
  for (const name of ['other', 'constructor']) {
    const more = { authorization: `Bearer ${await addRunner(w.admin, SITE, name)}` };
    assert.deepEqual((await send('waiting', {}, more)).json, { check: name, copies: [] });
    assert.equal((await send('file', { candidateId: c.id, path: '/' }, more)).status, 403);
    assert.equal((await send('report', good, more)).status, 403);
  }
  // Nor what can’t go out as things are: the stage has another address now, or its folder was put back from an earlier day.
  const { rows: [{ url }] } = await w.admin.query("SELECT url FROM releases.destinations WHERE id = 'production'");
  await w.admin.query("UPDATE releases.destinations SET url = 'http://127.0.0.1:9' WHERE id = 'production'");
  assert.deepEqual([await waiting(), (await file(c.id, '/')).status], [[], 403]);
  await w.admin.query("UPDATE releases.destinations SET url = $1 WHERE id = 'production'", [url]);
  const d = await w.correct('production', 'closes', '2027-06-07'); assert.ok((await waiting()).some(x => x.candidateId === d.id));
  const old = `${w.folders.production}-old`, now = `${w.folders.production}-now`; cpSync(w.folders.production, old, { recursive: true });
  await w.publish(await report(c));
  renameSync(w.folders.production, now); renameSync(old, w.folders.production);
  assert.deepEqual(await waiting(), []);
  rmSync(w.folders.production, { recursive: true }); renameSync(now, w.folders.production);
});

test('a runner that is removed can do nothing, what it said stops counting, and a new one starts afresh', async () => {
  const c = await w.approve(await report(await w.correct('production', 'closes', '2027-06-08'))), one = { candidateId: c.id, digest: c.digest, terms: Number(c.policyVersion.slice(1)), version: '2', passed: true, found: [] };
  assert.equal(await addRunner(w.admin, SITE, CHECK), null, 'one at a time');
  assert.equal(await endRunner(w.admin, SITE, CHECK), true); assert.equal(await endRunner(w.admin, SITE, CHECK), false);
  for (const [name, body] of [['waiting', {}], ['file', { candidateId: c.id, path: '/' }], ['report', one]] as const) assert.equal((await send(name, body)).status, 401, name);
  await refused('activate', c, /report “phone-controls” is missing/);
  token = (await addRunner(w.admin, SITE, CHECK))!;
  assert.ok((await waiting()).some(x => x.candidateId === c.id));
  await report(c);
  await w.publish(await w.copy(c.id));
  await w.terms('production', { needs: null });
  assert.equal((await w.correct('production', 'closes', '2027-06-09')).reports, undefined);
});

test('it can’t fill the record or keep the server busy', async () => {
  await w.terms('production', { needs: { [CHECK]: '2' } });
  const c = await w.correct('production', 'closes', '2027-06-10'), bad = await about(c, { passed: false });
  const said = []; for (let n = 0; n < 21; n++) said.push((await send('report', { ...bad, found: [{ path: '/', what: `fault ${n}` }] })).status);
  assert.deepEqual([said.slice(0, 20).every(s => s === 201), said[20]], [true, 409]);
  let last = 0; for (let n = 0; n < 40 && last !== 429; n++) last = (await Promise.all(Array.from({ length: 60 }, () => send('waiting', { no: 1 })))).at(-1)!.status;
  assert.equal(last, 429);
});
