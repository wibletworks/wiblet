import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Candidate, Change, Intent } from '../../admin/src/release-contracts.ts';
import type { RecordSchema } from '../../admin/src/contracts.ts';
import { NotSwitched } from '../../../internal/publishing/delivery.ts';
import { serveSite } from '../../site/src/serve.ts';
import { buildDesign } from '../src/releases/design.ts';
import { localPublishing } from '../src/releases/local.ts';
import { GALLERY, SITE, world, type World } from './release-world.ts';

let w: World;
before(async () => { w = await world('recovery'); await w.seed(); });
after(async () => { await w?.stop(); });
const refused = (r: { status: string; message?: string }, words: RegExp) => { assert.equal(r.status, 'changed', JSON.stringify(r)); assert.match(r.message!, words); };
const kit = () => w.as('kit');
/** A new date for Tides, approved and ready to publish. */
let day = 10;
async function approved(): Promise<{ c: Candidate; date: string; words: RegExp }> {
  const at = new Date(Date.UTC(2027, 1, ++day)), date = at.toISOString().slice(0, 10);
  await w.edit('jo', 'tides', { opens: date });
  const c = await w.frozen([w.change('tides', 'opens', date)]);
  assert.deepEqual(await kit().approve(w.intent(c)), { status: 'applied' });
  return { c: await w.copy(c.id), date, words: new RegExp(`>${at.getUTCDate()} ${at.getUTCMonth() === 1 ? 'February' : 'March'}`) };
}
/** Agrees to replace a newer correction, if there is one. */
const replacing = async (recordId: string, fieldId: string) => { const d = (await w.as('jo').compare({ recordId, destinationId: 'test' }))!.differences.find(x => x.recordId === recordId && x.fieldId === fieldId); return d?.corrected ? { replaces: d.corrected.releaseId } : {}; };
const page = async () => (await w.visit('/exhibitions/tides')).text;
const history = async () => (await w.admin.query('SELECT generation::int, operation FROM releases.activations ORDER BY generation')).rows;
async function crash(intent: Intent, step: string) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./release-crash.ts', import.meta.url))], { stdio: 'inherit',
    env: { ...process.env, CRASH: JSON.stringify({ database: w.database, delivery: w.delivery, builds: w.builds, design: w.design.id, site: SITE, intents: [intent], step }) } });
  assert.deepEqual(await once(child, 'exit'), [null, 'SIGKILL']);
}

test('a server killed after the switch and before recording it: visitors have the new page, the record catches up once, and an older approval can’t land', async () => {
  const old = await approved(), { c, words } = await approved(), i = w.intent(c), before = await w.generation();
  await crash(i, 'switched');
  assert.match(await page(), words);
  assert.equal((await history()).some(h => h.operation === i.operationId), false, 'the database never heard');
  refused(await kit().activate(w.intent(old.c)), /has moved on/);
  assert.deepEqual(await kit().operation(i.operationId), { status: 'applied', candidateId: c.id });
  assert.deepEqual(await kit().activate(i), { status: 'applied' }, 'the same request again is the same answer');
  assert.equal(await w.generation(), before + 1);
  assert.equal((await history()).filter(h => h.operation === i.operationId).length, 1);
  assert.equal((await w.copy(c.id)).activation!.check.state, 'not-checked', 'nobody claims it was checked');
});

test('a server killed before the switch: visitors keep the old page, and asking about it means it can never land', async () => {
  for (const step of ['staged', 'recorded']) {
    const { c, words } = await approved(), i = w.intent(c), was = await page();
    await crash(i, step);
    assert.equal(await page(), was);
    assert.deepEqual(await kit().operation(i.operationId), { status: 'not-applied' });
    refused(await kit().activate(i), /already settled/); // The first request, arriving late.
    assert.equal(await page(), was);
    assert.deepEqual(await kit().activate(w.intent(c)), { status: 'applied' });
    assert.match(await page(), words);
  }
});

test('an old error screen, opened after a newer correction, learns its release did go out and puts nothing back', async () => {
  const first = await approved(), i = w.intent(first.c);
  await crash(i, 'switched'); // The person sees an error and leaves it open.
  const second = await approved();
  await w.publish(second.c);
  const live = await w.generation();
  assert.deepEqual(await kit().operation(i.operationId), { status: 'applied', candidateId: first.c.id });
  assert.deepEqual(await kit().activate(i), { status: 'applied' });
  const seen = await w.copy(first.c.id);
  assert.deepEqual([seen.activation!.generation, seen.serving!.generation], [live - 1, live]);
  assert.equal(await w.generation(), live);
  assert.match(await page(), second.words);
  await kit().check({ candidateId: first.c.id, generation: live - 1 });
  assert.equal((await w.copy(first.c.id)).activation!.check.state, 'not-checked', 'what is served now says nothing about it');
});

test('asking while the publish is still under way waits, or says it isn’t known yet', async () => {
  const { c, words } = await approved(), i = w.intent(c);
  let go = () => {}; const held = new Promise<void>(ok => { go = ok; });
  let there = () => {}; const reached = new Promise<void>(ok => { there = ok; });
  const publishing = w.as('kit', w.stopping(async s => { if (s === 'recorded') { there(); await held; } })).activate(i);
  await reached;
  assert.deepEqual(await kit().operation(i.operationId), { status: 'unknown' });
  // Taking the approver's right away has to wait for it too, so it can't be ignored by a switch that comes later.
  const revoked = w.admin.query("DELETE FROM releases.grants WHERE actor = 'kit' AND action = 'approve'");
  await new Promise(r => setTimeout(r, 200));
  go();
  assert.deepEqual(await publishing, { status: 'applied' });
  await revoked; await w.allow('kit', ['approve']);
  assert.match(await page(), words);
  assert.deepEqual(await kit().operation(i.operationId), { status: 'applied', candidateId: c.id });
});

test('if the database lets go just after the last check, nobody is told it can’t happen while it still may', async () => {
  const { c, words } = await approved(), i = w.intent(c), was = await page();
  let go = () => {}; const held = new Promise<void>(ok => { go = ok; });
  let there = () => {}; const reached = new Promise<void>(ok => { there = ok; });
  const publishing = w.as('kit', w.stopping(async s => { if (s === 'checked') { there(); await held; } })).activate(i).catch(() => 'no answer');
  await reached;
  await w.admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND usename = 'wiblet_drafts' AND state = 'idle in transaction'");
  assert.deepEqual(await kit().operation(i.operationId), { status: 'unknown' });
  await assert.rejects(kit().activate(i), 'nor is a repeat told that nothing was done');
  assert.equal(await page(), was);
  go();
  assert.equal(await publishing, 'no answer');
  assert.match(await page(), words);
  assert.deepEqual(await kit().operation(i.operationId), { status: 'applied', candidateId: c.id });
  // Someone who has since lost every right still learns what became of their own request.
  const rights = (await w.admin.query("DELETE FROM releases.grants WHERE actor = 'kit' RETURNING action")).rows.map(r => r.action);
  assert.deepEqual(await kit().operation(i.operationId), { status: 'applied', candidateId: c.id });
  assert.deepEqual(await kit().operation(w.op()), { status: 'unknown' });
  await w.allow('kit', rights);
  // Even a wrong record of that request can't keep the destination from being read or used.
  const next = await approved(), n = w.intent(next.c);
  await crash(n, 'switched');
  await w.admin.query("INSERT INTO releases.operations (site, actor, id, request, outcome) VALUES ($1, 'kit', $2, '', 'refused')", [SITE, n.operationId]);
  assert.deepEqual(await kit().operation(n.operationId), { status: 'applied', candidateId: next.c.id });
  assert.equal((await w.copy(next.c.id)).serving!.generation, await w.generation());
});

test('a repeat that is refused because the first one just landed isn’t told that nothing was done', async () => {
  const { c, words } = await approved(), i = w.intent(c), folder = w.base.delivery;
  const landed: typeof folder.activate = async (...all) => { await folder.activate(...all); throw new NotSwitched('the destination has moved on'); };
  await assert.rejects(w.as('kit', { delivery: { ...folder, activate: landed } }).activate(i), NotSwitched);
  assert.match(await page(), words);
  assert.deepEqual(await kit().operation(i.operationId), { status: 'applied', candidateId: c.id });
});

test('two people publishing at once: one lands, and the other is told', async () => {
  const [a, b] = [await approved(), await approved()];
  const said = await Promise.all([kit().activate(w.intent(a.c)), kit().activate(w.intent(b.c))]);
  assert.deepEqual(said.map(s => s.status).sort(), ['applied', 'changed']);
  assert.match(await page(), said[0]!.status === 'applied' ? a.words : b.words);
});

test('a page that stays old, or a site that doesn’t answer, is reported without calling the switch a failure', async () => {
  const stale = (await w.visit('/exhibitions')).text, { c } = await approved();
  assert.deepEqual(await kit().activate(w.intent(c)), { status: 'applied' });
  const generation = await w.generation(), check = async () => { await kit().check({ candidateId: c.id, generation }); return (await w.copy(c.id)).activation!; };
  // A stand-in for a cache in front of the site, which keeps an old list.
  const cache = createServer(async (req, res) => { const r = req.url === '/exhibitions' ? null : await w.visit(req.url!); res.writeHead(r?.status ?? 200, { 'content-type': r?.type ?? 'text/html' }).end(r?.text ?? stale); });
  await new Promise<void>(ok => cache.listen(0, '127.0.0.1', ok));
  const point = (url: string) => w.admin.query('UPDATE releases.destinations SET url = $1', [url]);
  await point(`http://127.0.0.1:${(cache.address() as { port: number }).port}`);
  let a = await check();
  assert.equal(a.check.state, 'failed');
  assert.deepEqual(a.check.pages.filter(x => x.result !== 'matched'), [{ path: '/exhibitions', result: 'different' }]);
  assert.equal(a.generation, generation, 'it did go live');
  cache.close(); cache.closeAllConnections();
  a = await check();
  assert.ok(a.check.pages.length > 3 && a.check.pages.every(x => x.result === 'unreachable'));
  await point(w.site.origin);
  assert.equal((await check()).check.state, 'matched');
});

test('a check that a newer release overtakes says nothing about either', async () => {
  const { c } = await approved(), next = await approved();
  await kit().activate(w.intent(c));
  // The site as it is, except that the first visit waits while a newer release goes live.
  let newer: Promise<unknown> | undefined;
  const slow = createServer(async (req, res) => {
    const was = await fetch(w.site.origin + req.url), body = Buffer.from(await was.arrayBuffer());
    newer ??= (async () => { const n = await w.frozen([w.change('tides', 'opens', next.date)]); await kit().approve(w.intent(n)); assert.deepEqual(await kit().activate(w.intent(n)), { status: 'applied' }); })();
    await newer;
    res.writeHead(was.status).end(body);
  }).listen(0, '127.0.0.1');
  await once(slow, 'listening');
  await w.admin.query('UPDATE releases.destinations SET url = $1', [`http://127.0.0.1:${(slow.address() as { port: number }).port}`]);
  await kit().check({ candidateId: c.id, generation: c.base.generation + 1 });
  await w.admin.query('UPDATE releases.destinations SET url = $1', [w.site.origin]);
  slow.close();
  assert.equal((await w.copy(c.id)).activation!.check.state, 'not-checked');
  assert.match(await page(), next.words);
});

test('with every connection to the database cut, a site started fresh serves a page nobody asked for before', async () => {
  const { c, words } = await approved();
  await w.publish(c);
  // A new process would share nothing with this one either: the site has no memory and no other source.
  const cold = await serveSite(w.delivery, 0);
  await w.admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND usename = 'wiblet_drafts'");
  const got = await fetch(`${cold.origin}/exhibitions/tides`);
  assert.equal(got.status, 200); assert.match(await got.text(), words);
  await cold.stop();
});

test('bringing back an earlier release is a new copy with its own approval, and the newer draft stays', async () => {
  const first = await approved(); const one = await w.publish(first.c);
  const second = await approved(); await w.publish(second.c);
  await w.edit('ana', 'tides', { summary: 'Newer words, still in the draft.' });
  const draft = await w.draft('tides'), live = await w.generation(), releaseId = one.activation!.releaseId;
  const list = (await kit().releases('test'))!;
  assert.deepEqual(list.slice(0, 2).map(r => [r.current, r.removes]), [[true, []], [false, []]]);
  const ask = { operationId: w.op(), destinationId: 'test', expectedGeneration: live, releaseId, part: 'all' as const, removes: [], note: 'Wrong date' };
  assert.deepEqual(await kit().restore(ask), { status: 'denied' }, 'publishing doesn’t include preparing');
  const made = await w.as('jo').restore(ask);
  assert.equal(made.status, 'frozen', JSON.stringify(made));
  const c = await w.copy((made as { candidateId: string }).candidateId);
  assert.deepEqual(c.restores, { releaseId, part: 'all' });
  assert.deepEqual(c.included.map(i => [i.fieldId, i.before, i.after]), [['opens', second.date, first.date]]);
  assert.match(await page(), second.words, 'nothing changes yet');
  refused(await kit().activate(w.intent(c)), /needs approval first/);
  const out = await w.publish(c);
  assert.equal(out.activation!.check.state, 'matched');
  assert.equal(out.activation!.generation, live + 1, 'history goes on; it isn’t rewound');
  assert.match(await page(), first.words);
  assert.deepEqual(await w.draft('tides'), draft);
  // Sending the withdrawn date again must be meant.
  refused(await w.freeze([w.change('tides', 'opens', second.date)]), new RegExp(`was corrected in ${out.activation!.releaseId}`));
  refused(await w.as('jo').restore({ ...ask, operationId: w.op(), expectedGeneration: live + 1 }), /Nothing here differs/);
});

test('bringing back a release that lacks a page says so, and takes agreement to exactly that', async () => {
  const before = (await kit().releases('test'))![0]!;
  await w.exhibition('low-water');
  await w.edit('jo', 'low-water', { title: 'Low water', opens: '2027-05-01', closes: '2027-06-01' });
  await w.publish(await w.frozen(w.whole('low-water', { title: 'Low water', opens: '2027-05-01', closes: '2027-06-01' })));
  const listed = (await kit().releases('test'))!.find(r => r.releaseId === before.releaseId)!;
  assert.deepEqual(listed.removes, [{ path: '/exhibitions/low-water', label: 'Low water' }]);
  const ask = async (removes: string[]) => w.as('jo').restore({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), releaseId: before.releaseId, part: 'all', removes, note: '' });
  refused(await ask([]), /takes \/exhibitions\/low-water off Test site/);
  refused(await ask(['/exhibitions/low-water', '/exhibitions/banks']), /takes/);
  const made = await ask(['/exhibitions/low-water']);
  const out = await w.publish(await w.copy((made as { candidateId: string }).candidateId));
  assert.deepEqual([out.activation!.check.state, out.activation!.check.pages.find(p => p.path === '/exhibitions/low-water')!.result], ['matched', 'matched']);
  assert.equal((await w.visit('/exhibitions/low-water')).status, 404);
  assert.equal((await w.draft('low-water')).title, 'Low water');
});

/** The gallery with a visible difference, as a developer might ship it. */
async function redesign(name: string, change: (code: string) => string) {
  const file = join(fileURLToPath(new URL('../src/releases/', import.meta.url)), `.test-${name}.ts`);
  writeFileSync(file, change(readFileSync(GALLERY, 'utf8')));
  try { return await buildDesign(file, w.builds); } finally { renameSync(file, join(w.folder, `${name}.ts`)); }
}

test('a new page design goes out only when chosen, and going back to the old one keeps the content', async () => {
  const design = await redesign('red', code => code.replace("'public', look).html;", "'public', look).html.replace('</style>', 'h1{color:#a4472c}</style>');"));
  assert.notEqual(design.id, w.design.id);
  const jo = w.as('jo', { design }), them = w.as('kit', { design });
  assert.deepEqual((await jo.compare({ recordId: 'tides', destinationId: 'test' }))!.design, { live: w.design.id, next: design.id });

  const { c, words } = await approved(); // An ordinary correction, while the new design is waiting.
  assert.deepEqual(c.design, { before: w.design.id, after: w.design.id });
  await w.publish(c);
  assert.match(await page(), words); assert.doesNotMatch(await page(), /#a4472c/);

  const made = await jo.freeze({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), changes: [], note: '', design: design.id });
  const id = (made as { candidateId: string }).candidateId, seen = await them.candidate(id);
  const red = (seen as { candidate: Candidate }).candidate;
  assert.deepEqual([red.included, red.design], [[], { before: w.design.id, after: design.id }]);
  await them.approve(w.intent(red)); assert.deepEqual(await them.activate(w.intent(red)), { status: 'applied' });
  assert.match(await page(), /#a4472c/);
  const content = async () => (await w.base.delivery.manifest((await w.base.delivery.live())!.bundle)).content, kept = await content();

  const newer = await approved(); // The content moves on under the new design.
  await w.publish(newer.c);
  const old = (await them.releases('test'))!.find(r => r.otherDesign)!, now = await content();
  assert.notEqual(now, kept);
  const back = await jo.restore({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), releaseId: old.releaseId, part: 'design', removes: [], note: '' });
  await w.publish(await w.copy((back as { candidateId: string }).candidateId));
  assert.equal(await content(), now, 'the same content, by its ID');
  assert.match(await page(), newer.words); assert.doesNotMatch(await page(), /#a4472c/);
});

test('a page design that needs more stops at every page without it, and so do spaces and a picture nobody can show', async () => {
  const live = (await w.as('jo').served('banks'))[0]!.body.summary as string;
  await w.publish(await w.frozen([w.change('banks', 'summary', null, await replacing('banks', 'summary'))]));
  const strict = await redesign('strict', code => code.replace("summary: { type: 'long-text' }", "summary: { type: 'long-text', required: true }"));
  const ask = async (changes: Change[]) => w.as('jo', { design: strict }).freeze({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), changes, note: '', design: strict.id });
  refused(await ask([]), /Banks needs Description/);
  refused(await ask([w.change('banks', 'summary', ' \n ', await replacing('banks', 'summary'))]), /Banks needs Description/);
  assert.equal((await ask([w.change('banks', 'summary', live, await replacing('banks', 'summary'))])).status, 'frozen');
  refused(await w.freeze([w.change('banks', 'title', '   ', await replacing('banks', 'title'))]), /needs Title/);
  await w.admin.query("INSERT INTO link_targets VALUES ($1, 'asset', 'odd', 'odd.avif', 'data:image/avif;base64,AAAA')", [SITE]); await w.admin.query("INSERT INTO link_grants VALUES ($1, 'asset', 'odd', 'jo')", [SITE]);
  refused(await w.freeze([w.change('banks', 'cover', { asset: 'odd', alt: 'Odd' }, await replacing('banks', 'cover'))]), /kind that can’t be published/);
});

test('fields that no longer fit the page design stop a copy, and stop one already approved', async () => {
  const schema = (change: (f: RecordSchema['fields']) => unknown[]): RecordSchema => ({ ...w.schema, fields: change(w.schema.fields) as RecordSchema['fields'] });
  const { c } = await approved(), was = await page();
  const gone = schema(f => f.filter(x => x.id !== 'summary')), retyped = schema(f => f.map(x => x.id === 'opens' ? { ...x, type: 'text' } : x));
  for (const [fields, words] of [[gone, /“alder-street-gallery” needs a field “summary”/], [retyped, /needs “opens” to be date, but on this site it is text/]] as const) {
    refused(await w.as('jo', { schema: fields }).freeze({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), changes: [w.change('tides', 'title', 'Tides again')], note: '' }), words);
    const seen = await w.as('kit', { schema: fields }).candidate(c.id);
    assert.match((seen as { candidate: Candidate }).candidate.blockers[0]!.message, words);
    refused(await w.as('kit', { schema: fields }).activate(w.intent(c)), words);
  }
  assert.equal(await page(), was);
  assert.deepEqual(await kit().activate(w.intent(c)), { status: 'applied' });
});

test('a page design that leaves editing marks in, or was changed after it was built, is refused', async () => {
  const marked = await redesign('marked', code => code.replace("'public', look)", "'preview', look)"));
  refused(await w.as('jo', { design: marked }).freeze({ operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), changes: [], note: '', design: marked.id }), /editing marks/);
  assert.equal((await w.frozen([w.change('tides', 'summary', 'Written about <b data-wb-field="x"> and data-wb-part.'), w.change('tides', 'cover', { asset: 'tide-lines', alt: 'A label that says data-wb-field.' })])).included.length, 2, 'the same letters as words are only words');
  const { c } = await approved(), file = join(w.builds, `${c.design!.after}.mjs`), code = readFileSync(file);
  const other = await redesign('other', x => `${x}\n// a comment is dropped, so say it in code\nexport const other = 1;`);
  writeFileSync(file, `${code}\nglobalThis.changed = true;`);
  await assert.rejects(w.as('kit', { design: other }).activate(w.intent(c)), /changed after it was built/);
  assert.equal((globalThis as { changed?: boolean }).changed, undefined, 'and it never ran');
  writeFileSync(file, code);
});

test('if the folder can’t be trusted, nothing is claimed or published until it is put right', async () => {
  const { c, words } = await approved(), file = join(w.delivery, 'pointer.json'), pointer = readFileSync(file), i = w.intent(c);
  const last = JSON.parse(readFileSync(join(w.delivery, 'records', JSON.parse(pointer.toString()).record), 'utf8'));
  // Damaged, and then an older copy put back, as from a backup.
  for (const bad of ['{', JSON.stringify(last.previous)]) {
    writeFileSync(file, bad);
    assert.equal((await w.copy(c.id)).serving, null);
    refused(await kit().activate(i), /can’t read what Test site serves/);
    assert.deepEqual(await kit().operation(i.operationId), { status: 'unknown' });
    await assert.rejects(kit().compare({ recordId: 'tides', destinationId: 'test' }));
  }
  // A folder that has gone isn't the same as publishing that was never set up.
  const lost = (await localPublishing(w.folder, w.database))!;
  assert.equal(await lost.delivery.live(), null);
  await assert.rejects(w.as('kit', { delivery: lost.delivery }).releases('test'), /not known/);
  writeFileSync(file, pointer);
  writeFileSync(join(w.delivery, 'writer.lock'), '');
  assert.deepEqual(await kit().operation(i.operationId), { status: 'unknown' }, 'nobody can tell who has the folder');
  unlinkSync(join(w.delivery, 'writer.lock'));
  assert.deepEqual(await kit().activate(i), { status: 'applied' });
  assert.match(await page(), words);
});

test('a freeze or an approval whose answer was lost can be repeated or looked up, and happens once', async () => {
  await w.edit('jo', 'tides', { title: 'High tides' });
  const ask = { operationId: w.op(), destinationId: 'test', expectedGeneration: await w.generation(), changes: [w.change('tides', 'title', 'High tides')], note: '' };
  const one = await w.as('jo').freeze(ask), two = await w.as('jo').freeze(ask);
  assert.deepEqual(two, one);
  const id = (one as { candidateId: string }).candidateId;
  assert.deepEqual(await w.as('jo').operation(ask.operationId), { status: 'applied', candidateId: id });
  refused(await w.as('jo').freeze({ ...ask, note: 'Changed' }), /already settled/);
  const c = await w.copy(id), i = w.intent(c);
  assert.deepEqual([await kit().approve(i), await kit().approve(i)], [{ status: 'applied' }, { status: 'applied' }]);
  assert.equal((await w.admin.query('SELECT FROM releases.approvals WHERE candidate = $1', [id])).rowCount, 1);
  assert.deepEqual(await w.as('jo').operation(i.operationId), { status: 'not-applied' }, 'an ID belongs to whoever sent it');
  assert.deepEqual(await kit().operation(i.operationId), { status: 'applied', candidateId: id });
});
