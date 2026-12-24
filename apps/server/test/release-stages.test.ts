import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { readStage } from '../../../internal/publishing/access.ts';
import { serveSite } from '../../site/src/serve.ts';
import { draftsHost, draftsPool } from '../src/database.ts';
import { addDestination } from '../src/releases/setup.ts';
import { loadDesign } from '../src/releases/design.ts';
import { mend, STAGES } from '../src/releases/stages.ts';
import { SITE } from './release-world.ts';
import { ORDER, stagesWorld, type StagesWorld } from './stages-world.ts';

let w: StagesWorld;
before(async () => { w = await stagesWorld('stages'); await w.drafts(); });
after(async () => { await w?.stop(); });
const CLOSED = /This site is private/;

test('three stages serve three builds at once, each under its own names and from its own folder', async () => {
  const [red, blue] = [await w.coloured('#a4472c'), await w.coloured('#38586a')], days = { dev: '2027-02-10', test: '2027-02-11', production: '2027-02-12' };
  for (const [id, design] of [['dev', red], ['test', blue], ['production', undefined]] as const) {
    const by = w.as('jo', { all: design ? { design } : {} });
    const made = await by.freeze({ operationId: w.op(), destinationId: id, expectedGeneration: 0, note: '', ...(design ? { design: design.id } : {}), changes: w.everything().map(c => c.fieldId === 'opens' && c.recordId === 'tides' ? { ...c, value: days[id] } : c) });
    await w.publish(await w.made(made));
  }
  assert.deepEqual(await Promise.all(ORDER.map(async id => (await w.live(id)).releaseId)), ['t-1', 'p-1', 'd-1']);
  const pages = Object.fromEntries(await Promise.all(ORDER.map(async id => [id, await w.page(id)])));
  for (const [id, day, colour] of [['dev', 10, '#a4472c'], ['test', 11, '#38586a'], ['production', 12, '']] as const) {
    assert.match(pages[id], new RegExp(`>${day} February`));
    for (const c of ['#a4472c', '#38586a']) assert.equal(pages[id].includes(`h1{color:${c}}`), c === colour, `${id} ${c}`);
  }
  // Rights, history and what is waiting are asked for one stage at a time.
  const kit = w.as('kit');
  assert.deepEqual((await kit.destinations()).map(d => [d.id, d.label, d.may, d.private]), ORDER.map(id => [id, STAGES[id].label, ['approve', 'publish'], id !== 'production']), 'and which are only for those who take part');
  assert.deepEqual((await kit.served('tides')).map(s => [s.destination.id, s.releaseId, s.body.opens, s.check]), ORDER.map(id => [id, `${STAGES[id].letter}-1`, days[id], 'matched']));
  for (const id of ORDER) assert.deepEqual((await kit.releases(id))!.map(r => [r.releaseId, r.check]), [[`${STAGES[id].letter}-1`, 'matched']]);
  assert.equal(await kit.releases('elsewhere'), null);
  assert.equal(await kit.servedPage('/exhibitions/tides', 'elsewhere'), null);
  assert.match((await kit.servedPage('/exhibitions/tides', 'production'))!, />12 February/);
});

test('a private stage gives a stranger one answer for every address, and Production answers anyone', async () => {
  const known = ['/exhibitions/tides', '/exhibitions'], { manifest } = w.stage('test').delivery, media = (await manifest((await w.live('test')).bundle)).media[0]!.path;
  for (const id of ['dev', 'test'] as const) {
    const said = await Promise.all([...known, media, '/nothing', '/pointer.json', '/stage.json', '/-/enter', '/-/enter?t=x.y', '/-/other'].map(p => w.visit(id, p)));
    for (const r of said) {
      assert.deepEqual([r.status, r.text, r.headers.get('cache-control')], [401, said[0]!.text, 'private, no-store']);
      assert.match(r.text, CLOSED); assert.equal(r.headers.get('x-wiblet-release'), null); assert.equal(r.headers.get('set-cookie'), null);
    }
  }
  const open = await w.visit('production', known[0]!);
  assert.deepEqual([open.status, open.headers.get('x-robots-tag'), open.headers.get('x-wiblet-release'), open.headers.get('cache-control')], [200, null, 'p-1', 'no-cache']);
  const again = await fetch(w.sites.production.origin + known[0], { headers: { 'if-none-match': open.headers.get('etag')! } });
  assert.deepEqual([again.status, again.headers.get('content-length'), await again.text()], [304, null, '']);
});

test('someone who takes part and sees all of it is let in, for this release and with a link that works once', async () => {
  const url = (await w.as('kit').visit('test'))!, first = await fetch(url, { redirect: 'manual' }), cookie = first.headers.get('set-cookie')!;
  assert.equal(first.status, 303); assert.match(cookie, /^wb-test-[0-9a-f]{8}=[^;]+; Path=\/; Max-Age=(89\d|900); HttpOnly; SameSite=Strict$/);
  const mine = cookie.split(';')[0]!, seen = await w.visit('test', '/exhibitions/tides', `other=1; ${mine}`);
  assert.deepEqual([seen.status, seen.headers.get('cache-control'), seen.headers.get('x-robots-tag'), seen.headers.get('x-wiblet-release'), seen.headers.get('etag')], [200, 'private, no-store', 'noindex, nofollow', 't-1', null]);
  const [, picture] = /src="(\/media\/[^"]+)"/.exec(seen.text)!;
  assert.deepEqual([(await w.visit('test', picture!, mine)).status, (await w.visit('test', picture!, mine)).headers.get('cache-control')], [200, 'private, no-store']);

  assert.equal((await fetch(url, { redirect: 'manual' })).status, 401, 'the same link again');
  const [body, seal] = new URL(url).searchParams.get('t')!.split('.');
  assert.equal((await w.visit('test', '/exhibitions/tides', `${mine.split('=')[0]}=${body}.${seal}`)).status, 401, 'the link isn’t a visit');
  const value = mine.slice(mine.indexOf('=') + 1);
  for (const [id, name] of [['dev', (await readStage(w.folders.dev))!.cookie], ['test', 'wb-test-00000000']] as const) assert.equal((await w.visit(id, '/exhibitions/tides', `${name}=${value}`)).status, 401);
  const altered = `${mine.split('=')[0]}=${Buffer.from(JSON.stringify({ id: 'test', generation: 1, until: Date.now() + 1e9 })).toString('base64url')}.${value.split('.')[1]}`;
  assert.equal((await w.visit('test', '/exhibitions/tides', altered)).status, 401, 'a longer visit of one’s own');
  // A stage that starts again can’t know which links were used, so it takes none from before.
  const before = (await w.as('kit').visit('test'))!, fresh = await serveSite(w.folders.test, 0);
  assert.equal((await fetch(fresh.origin + new URL(before).pathname + new URL(before).search, { redirect: 'manual' })).status, 401);
  assert.equal((await fetch(`${fresh.origin}/exhibitions/tides`, { headers: { cookie: mine } })).status, 200, 'a visit goes on');
  await fresh.stop();

  // Something new is live. Whether this person may see that is a new question.
  await w.publish(await w.correct('test', 'summary', 'Forty drawings.'));
  assert.equal((await w.visit('test', '/exhibitions/tides', mine)).status, 401);
  assert.match(await w.page('test'), /Forty drawings\./);
});

test('someone who can’t see one value on a private stage gets nothing of it, by any way in', async () => {
  // Sam prepares on Test and Production and reads all but one description, which only Test has.
  for (const id of ['tides', 'banks']) await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) SELECT $1, $2, 'sam', a, f FROM unnest('{read,save}'::text[]) a, unnest($3::text[]) f", [SITE, id, w.schema.fields.map(f => f.id).filter(f => f !== 'summary')]);
  await w.admin.query("INSERT INTO link_grants SELECT site, kind, id, 'sam' FROM link_grants WHERE actor = 'kit'");
  await w.allowed('test', 'sam', ['prepare']); await w.allowed('production', 'sam', ['prepare']);
  const sam = w.as('sam'), c = await w.correct('test', 'closes', '2027-04-05');
  const nothing = async () => {
    assert.deepEqual((await sam.destinations()).map(d => d.id), ['production']);
    assert.equal(await sam.visit('test'), null);
    assert.equal(await sam.compare({ recordId: 'tides', destinationId: 'test' }), null);
    assert.equal(await sam.releases('test'), null); assert.equal(await sam.waiting('test'), null);
    assert.equal(await sam.servedPage('/exhibitions/tides', 'test'), null);
    assert.deepEqual((await sam.served('tides')).map(s => s.destination.id), ['production']);
    assert.deepEqual(await sam.candidate(c.id), { status: 'denied' }); assert.equal(await sam.page(c.id, 'after', '/exhibitions'), null);
    assert.deepEqual(await w.freeze('test', [w.change('closes', '2027-04-06')], {}, sam), { status: 'denied' });
    assert.deepEqual(await sam.restore({ operationId: w.op(), destinationId: 'test', expectedGeneration: (await w.live('test')).generation, releaseId: 't-1', part: 'all', removes: [], note: '' }), { status: 'denied' });
  };
  await nothing();
  // On Production they take part, because every visitor has all of it.
  assert.equal((await sam.compare({ recordId: 'tides', destinationId: 'production' }))!.destination.id, 'production');
  // Once Production serves that description too, it’s no secret on Test.
  await w.publish(await w.correct('production', 'summary', 'Forty drawings.'));
  await nothing(); // Not yet: under its other page design nobody can say that visitors see it there.
  const design = (await w.stage('test').delivery.manifest((await w.live('test')).bundle)).design, same = await loadDesign(design, w.builds);
  await w.publish(await w.made(await w.freeze('production', [], { design }, w.as('jo', { all: { design: same } }))));
  assert.ok(await sam.visit('test')); assert.equal((await sam.candidate(c.id)).status, 'ok');
  // Something they can’t see goes live there. A copy they could open before would tell which release it is, so that closes too.
  await w.publish(await w.correct('test', 'summary', 'Fifty drawings.'));
  await nothing();
  assert.deepEqual(await sam.approve(w.intent(await w.copy(c.id))), { status: 'denied' });
  await w.publish(await w.correct('production', 'summary', 'Fifty drawings.'));
  assert.ok(await sam.visit('test'));
  // Seeing everything isn’t enough without a part in it, and neither is a part elsewhere.
  await w.allowed('test', 'sam', []);
  await nothing();
  assert.deepEqual((await w.as('ana').destinations()), []); assert.equal(await w.as('ana').servedPage('/exhibitions/tides', 'test'), null);
  assert.match((await w.as('ana').servedPage('/exhibitions/tides', 'production'))!, /Fifty drawings/);
});

test('an approver who can no longer see a private stage’s pages can’t have approved a copy of them', async () => {
  const c = await w.approve(await w.correct('test', 'closes', '2027-04-07'));
  await w.publish(await w.correct('production', 'title', 'Tides, corrected')); // So the title on Test isn’t public any more.
  await w.admin.query("DELETE FROM draft_grants WHERE actor = 'kit' AND name = 'tides' AND field = 'title'");
  await w.allowed('test', 'ana', ['publish']);
  const { candidate } = await w.as('ana').candidate(c.id) as { candidate: Candidate };
  assert.deepEqual([candidate.approval, candidate.approvalEnded], [null, 'The person who approved this may no longer approve it.']);
  assert.equal((await w.as('ana').activate(w.intent(candidate))).status, 'changed');
  await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) VALUES ($1, 'tides', 'kit', 'read', 'title')", [SITE]);
  await w.allowed('test', 'ana', []);
});

test('a right to see something that ends just before the switch stops it, also for what isn’t in the copy', async () => {
  // Only Test has these words, so its other pages aren’t anyone’s to see.
  await w.publish(await w.correct('test', 'summary', 'Only on Test.', 'banks'));
  for (const who of ['ana', 'kit']) {
    await w.allowed('test', 'ana', ['publish']);
    const c = await w.approve(await w.correct('test', 'closes', who === 'ana' ? '2027-04-20' : '2027-04-21')), before = await w.live('test');
    const take = () => w.admin.query("DELETE FROM draft_grants WHERE actor = $1 AND name = 'banks' AND field = 'summary' AND action = 'read'", [who]);
    // Ana publishes what Kit approved. First the one who publishes loses it, then the one who approved.
    const by = w.as('ana', w.stopping('test', async step => { if (step === 'recorded') await take(); }));
    assert.deepEqual(await by.activate(w.intent(c)), { status: 'denied' }, who);
    assert.deepEqual(await w.live('test'), before);
    await w.admin.query("INSERT INTO draft_grants (site, name, actor, action, field) VALUES ($1, 'banks', $2, 'read', 'summary')", [SITE, who]);
  }
  await w.allowed('test', 'ana', []);
});

test('taking a right away ends every visit there at once, and a right that ends by itself ends the visit with it', async () => {
  const kit = await w.enter('test'), dev = await w.enter('dev');
  await w.allowed('test', 'kit', ['approve', 'publish']);
  assert.equal((await w.visit('test', '/exhibitions', kit)).status, 200, 'the same rights again change nothing');
  await w.allowed('test', 'kit', ['approve']);
  assert.equal((await w.visit('test', '/exhibitions', kit)).status, 401);
  assert.equal((await w.visit('dev', '/exhibitions', dev)).status, 200, 'another stage is another matter');
  await w.allowed('test', 'kit', ['approve', 'publish']);

  await w.admin.query("UPDATE releases.grants SET expires_at = now() + interval '1500 milliseconds' WHERE actor = 'kit' AND destination = 'dev' AND action = 'publish'");
  const short = await w.enter('dev');
  assert.equal((await w.visit('dev', '/exhibitions', short)).status, 200);
  await new Promise(r => setTimeout(r, 1600));
  assert.equal((await w.visit('dev', '/exhibitions', short)).status, 401);
  await w.allowed('dev', 'kit', ['approve', 'publish']);
});

test('changing what a stage is set to ends approvals there and nowhere else', async () => {
  const [t, p] = [await w.approve(await w.correct('test', 'closes', '2027-04-08')), await w.approve(await w.correct('production', 'closes', '2027-04-08'))];
  assert.equal(await w.terms('production', { search: true }), false, 'nothing new');
  assert.ok((await w.copy(p.id)).approval);
  assert.equal(await w.terms('production', { search: false }), true);
  assert.equal((await w.visit('production', '/exhibitions')).headers.get('x-robots-tag'), 'noindex, nofollow');
  await w.terms('dev', { search: true });
  assert.equal((await w.visit('dev', '/exhibitions', await w.enter('dev'))).headers.get('x-robots-tag'), 'noindex, nofollow', 'not while it is private');
  await w.terms('dev', { access: 'open' });
  assert.deepEqual(((r: Awaited<ReturnType<typeof w.visit>>) => [r.status, r.headers.get('x-robots-tag')])(await w.visit('dev', '/exhibitions')), [200, null]);
  await w.terms('dev', STAGES.dev.terms);
  assert.deepEqual(((c: Candidate) => [c.approval, c.approvalEnded])(await w.copy(p.id)), [null, 'The review rules changed after this was approved.']);
  assert.ok((await w.copy(t.id)).approval);
  await w.terms('production', { search: true });
  await w.publish(await w.copy(p.id));

  // An address is part of what was approved.
  const q = await w.approve(await w.correct('production', 'closes', '2027-04-09')), was = w.sites.production.origin;
  await w.admin.query("UPDATE releases.destinations SET url = 'http://127.0.0.1:1' WHERE id = 'production'");
  const r = await w.as('kit').activate(w.intent(q));
  assert.equal(r.status, 'changed'); assert.match((r as { message: string }).message, /another address since this copy was made/);
  await w.admin.query("UPDATE releases.destinations SET url = $1 WHERE id = 'production'", [was]);
});

test('nothing goes out on a private stage that shows itself to strangers, and a folder that disagrees is put right', async () => {
  const c = await w.approve(await w.correct('test', 'closes', '2027-04-10')), before = await w.live('test');
  // A site program from before there were stages doesn’t know the file that says so.
  const old = createServer((_, res) => { res.end('<h1>Tides</h1>'); }); await new Promise<void>(ok => old.listen(0, '127.0.0.1', ok));
  const reach = `http://127.0.0.1:${(old.address() as { port: number }).port}`;
  const said = await w.as('kit', { test: { reach } }).activate(w.intent(c));
  assert.equal(said.status, 'changed'); assert.match((said as { message: string }).message, /shows its pages to anyone.*restart Test site/);
  assert.deepEqual(await w.live('test'), before);
  old.close();

  // One that was started for another address isn’t open, and isn’t this stage either.
  const elsewhere = await serveSite(w.folders.test, 0);
  const wrong = await w.as('kit', { test: { reach: elsewhere.origin } }).activate(w.intent(c)); // It gets the name people use, which this one doesn’t know.
  assert.match((wrong as { message: string }).message, /started for another one.*start Test site again with the same port/);
  await elsewhere.stop();

  // The file is lost. The stage shows nothing to anyone, and publishing there waits.
  for (const id of ['test', 'dev', 'production'] as const) rmSync(join(w.folders[id], 'stage.json'));
  for (const id of ['test', 'dev', 'production'] as const) assert.equal((await w.visit(id, '/exhibitions')).status, 500);
  const lost = await w.as('kit').activate(w.intent(c));
  assert.match((lost as { message: string }).message, /Nobody can tell who may look at Test site/);
  await mend(w.folders.production, 'production', STAGES.production.terms); assert.equal((await w.visit('production', '/exhibitions')).status, 200);
  for (const id of ['test', 'dev'] as const) { await mend(w.folders[id], id, STAGES[id].terms); assert.equal((await w.visit(id, '/exhibitions')).status, 401); }
  writeFileSync(join(w.folders.test, 'stage.json'), '{"format":1');
  assert.equal((await w.visit('test', '/exhibitions')).status, 500, 'damaged is not open');
  await mend(w.folders.test, 'test', STAGES.test.terms);
  assert.deepEqual(await w.as('kit').activate(w.intent(c)), { status: 'applied' });
});

test('two commands at once leave the folder as the record has it, and repeating one puts a wrong folder right', async () => {
  const record = async () => (await w.admin.query("SELECT body ->> 'access' AS a FROM releases.terms WHERE destination = 'test' ORDER BY version DESC LIMIT 1")).rows[0].a;
  for (let round = 0; round < 25; round++) {
    await Promise.all([w.terms('test', { access: 'open' }), new Promise(r => setTimeout(r, round % 5)).then(() => w.terms('test', { access: 'private' }))]);
    assert.equal((await readStage(w.folders.test))!.access, await record(), `round ${round}`);
  }
  await w.terms('test', { access: 'private' });
  assert.match((await readStage(w.folders.test))!.cookie, /^wb-test-/);
  writeFileSync(join(w.folders.test, 'stage.json'), readFileSync(join(w.folders.production, 'stage.json')));
  assert.equal(await w.terms('test', { access: 'private' }), false);
  assert.equal((await w.visit('test', '/exhibitions')).status, 401);
  assert.match((await readStage(w.folders.test))!.cookie, /^wb-test-/, 'not the name of the one the file came from');
});

test('a stage that can’t be read takes nothing from the others, and tells nobody else of itself', async () => {
  const [from, to] = [join(w.folders.dev, 'pointer.json'), join(w.folders.dev, 'pointer.aside')], all = async (who: string) => (await w.as(who).served('tides')).map(s => s.destination.id);
  assert.deepEqual(await all('kit'), ORDER);
  renameSync(from, to);
  assert.deepEqual(await all('kit'), ['test', 'production']); assert.deepEqual((await w.as('kit').destinations()).map(d => d.id), ORDER, 'they have a part in it'); assert.deepEqual(await w.as('ana').destinations(), []);
  assert.deepEqual(await all('ana'), ['production']);
  await assert.rejects(w.as('kit').compare({ destinationId: 'dev' }));
  renameSync(to, from);
  assert.deepEqual(await all('kit'), ORDER);
});

test('asking what became of a request looks at every stage, also at one that never recorded it', async () => {
  const c = await w.approve(await w.correct('production', 'closes', '2027-04-11')), i = w.intent(c);
  const cut = w.as('kit', w.stopping('production', step => { if (step === 'switched') throw new Error('stopped after the switch'); }));
  await assert.rejects(cut.activate(i));
  assert.deepEqual(await w.as('kit').operation(i.operationId), { status: 'applied', candidateId: c.id });
  // One still under way somewhere isn’t answered with “it can’t happen any more”.
  const d = await w.approve(await w.correct('production', 'closes', '2027-04-12')), j = w.intent(d);
  let go = () => {}; const held = new Promise<void>(ok => { go = ok; }), reached = new Promise<void>(there => {
    void w.as('kit', w.stopping('production', async step => { if (step === 'checked') { there(); await held; } })).activate(j).catch(() => {});
  });
  await reached;
  assert.deepEqual(await w.as('kit').operation(j.operationId), { status: 'unknown' });
  assert.equal((await w.as('kit').destinations().then(d => d.length)), 3, 'the others go on meanwhile');
  go(); await new Promise(r => setTimeout(r, 200));
  assert.deepEqual(await w.as('kit').operation(j.operationId), { status: 'applied', candidateId: d.id });
});

test('a stage is made whole or not at all, and a program from before stages can’t act on them', async () => {
  const folder = join(w.folder, 'half');
  // It stops after the folder has begun, before anything is committed.
  await w.admin.query("CREATE FUNCTION releases.stop() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.destination = 'half' THEN RAISE EXCEPTION 'stopped'; END IF; RETURN NEW; END $$; CREATE TRIGGER stop BEFORE INSERT ON releases.activations FOR EACH ROW EXECUTE FUNCTION releases.stop()");
  const add = () => addDestination(w.database, SITE, { id: 'half', label: 'Half', url: 'http://127.0.0.1:2' }, folder, w.design, STAGES.dev.terms);
  await assert.rejects(add(), /stopped/);
  assert.equal((await w.admin.query("SELECT FROM releases.destinations WHERE id = 'half'")).rowCount, 0);
  assert.equal((await readStage(folder))!.access, 'private');
  await w.admin.query('DROP TRIGGER stop ON releases.activations');
  await add();
  assert.deepEqual((await w.admin.query("SELECT body FROM releases.terms WHERE destination = 'half'")).rows, [{ body: STAGES.dev.terms }]);

  const pool = draftsPool(w.database), old = draftsHost(pool, async () => {});
  const c = await w.correct('production', 'closes', '2027-04-13');
  await assert.rejects(old.transact(value => value("INSERT INTO releases.approvals (candidate, digest, policy, actor, name) VALUES ($1, $2, 1, 'kit', 'Kit')", [c.id, c.digest])), /doesn’t know/);
  await assert.rejects(old.transact(value => value('INSERT INTO releases.candidates (site, destination, base_generation, digest, bundle, content, fixed, contributors, heads) SELECT site, destination, base_generation, digest, bundle, content, fixed, contributors, heads FROM releases.candidates WHERE id = $1', [c.id])), /doesn’t know/);
  await assert.rejects(old.transact(value => value("INSERT INTO releases.terms VALUES ($1, 'test', 1, '{\"access\":\"open\",\"search\":true}')", [SITE])), /permission denied/);
  // The first version that knew stages said ‘1’. It doesn’t ask about ‘after’, so it may act only where nothing says that.
  const first = () => old.transact(async value => { await value("SELECT set_config('wiblet.terms', '1', true)", []); return value("INSERT INTO releases.approvals (candidate, digest, policy, actor, name) VALUES ($1, $2, 1, 'kit', 'Kit')", [c.id, c.digest]); });
  await w.terms('production', { after: 'test' });
  await assert.rejects(first(), /doesn’t know/);
  // Started again on this database, that version puts its own guard back, which lets itself through.
  await w.admin.query(`CREATE OR REPLACE FUNCTION releases.know_terms() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF current_setting('wiblet.terms', true) = '1' THEN RETURN NEW; END IF; RAISE EXCEPTION 'older'; END $$;
    CREATE OR REPLACE TRIGGER know_terms BEFORE INSERT ON releases.candidates FOR EACH ROW EXECUTE FUNCTION releases.know_terms(); CREATE OR REPLACE TRIGGER know_terms BEFORE INSERT ON releases.approvals FOR EACH ROW EXECUTE FUNCTION releases.know_terms()`);
  await assert.rejects(first(), /set to something that this version of Wiblet doesn’t know/);
  await w.terms('production', { after: null });
  await first();
  await pool.end();
  await assert.rejects(w.admin.query("UPDATE releases.terms SET body = '{\"access\":\"open\",\"search\":true}'"), /cannot change/);
  assert.ok(!readFileSync(join(w.folders.production, 'stage.json'), 'utf8').includes('kit'));
});
