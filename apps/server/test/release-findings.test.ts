import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { stagesWorld, type StagesWorld } from './stages-world.ts';

// Each goes on from the one before. Production is open and may be listed. Test is private.
let w: StagesWorld;
before(async () => { w = await stagesWorld('findings'); await w.drafts(); });
after(async () => { await w?.stop(); });
const brief = (c: Candidate) => c.findings!.map(f => [f.kind, f.state, f.stops ?? false, f.address ?? '', f.on]);
/** The site with something more in the head of a page, for each record’s own page or for all. */
const drawn = (html: string, only = 'true') => w.redesign(code => code.replace("const draw = (path: string, records: Records, look: Look) => renderSite(path, ordered(records), 'public', look).html;",
  `const draw = (path: string, records: Records, look: Look) => { const { html } = renderSite(path, ordered(records), 'public', look); return ${only} ? html.replace('</title>', () => '</title>' + ${JSON.stringify(html)}) : html; };`));
const redrawn = async (id: 'test' | 'production', design: Awaited<ReturnType<typeof drawn>>) => w.made(await w.freeze(id, [], { design: design.id }, w.as('jo', { all: { design } })));
const NOINDEX = '<meta name="robots" content="noindex">';

test('an ordinary release has nothing wrong with it', async () => {
  const c = await w.frozen('production', w.everything());
  // An empty site has a list that links to a home page it doesn’t have.
  assert.deepEqual([brief(c), c.blockers], [[['link', 'fixed', false, '/', 1]], []]);
  await w.publish(c);
  assert.deepEqual((await w.correct('production', 'closes', '2027-04-30')).findings, []);
});

test('an accidental noindex stops a copy for Production, for whoever approves and however often, and not one for Test', async () => {
  const design = await drawn(NOINDEX, "path === '/exhibitions/tides'"), t = await w.frozen('test', w.everything());
  // Nobody can list a private stage, whatever its other setting says.
  await w.publish(t); await w.terms('test', { search: true }); const hidden = await redrawn('test', design); assert.deepEqual(hidden.findings, []); await w.publish(hidden); await w.terms('test', { search: false });
  const c = await redrawn('production', design);
  assert.deepEqual(brief(c), [['hidden', 'new', true, '', 1]]);
  assert.deepEqual(c.blockers.map(b => b.message), ['Search engines may list /exhibitions/tides now, and this copy would ask them to stay away.']);
  for (const act of ['approve', 'activate'] as const) assert.match(((await w.as('kit')[act](w.intent(c))) as { message: string }).message, /^Search engines may list \/exhibitions\/tides now/);
  assert.equal((await w.live('production')).releaseId, 'p-1');
  // It says something about each stage: where nobody may list anything, nothing is lost.
  await w.terms('production', { search: false });
  assert.deepEqual((await w.copy(c.id)).findings, []);
  await w.publish(await w.copy(c.id));
  await w.terms('production', { search: true });
  // Now it is there already, and holds up nothing that has nothing to do with it.
  const d = await w.correct('production', 'closes', '2027-05-01');
  assert.deepEqual([brief(d), d.blockers], [[['hidden', 'there', false, '', 1]], []]);
  await w.publish(d);
  const back = await w.made(await w.as('jo').restore({ operationId: w.op(), destinationId: 'production', expectedGeneration: 3, releaseId: 'p-1', part: 'all', removes: [], note: '' }));
  assert.deepEqual(brief(back), [['hidden', 'fixed', false, '', 1]]);
  await w.publish(back);
});

test('an old broken link stays said and never holds up an unrelated correction, nor does a new one', async () => {
  const link = await redrawn('production', await drawn('<a href="/plan-your-visit">Plan</a>'));
  assert.deepEqual([brief(link), link.blockers], [[['link', 'new', false, '/plan-your-visit', 4]], []]);
  await w.publish(link);
  const c = await w.correct('production', 'closes', '2027-05-02');
  assert.deepEqual([brief(c), c.blockers], [[['link', 'there', false, '/plan-your-visit', 4]], []]);
  await w.publish(c);
});

test('an empty stage takes a design with an old gap, says so, and holds up the next gap', async () => {
  const one = async (icon: string, records: Parameters<typeof w.freeze>[1]) => { const design = await drawn(`<link rel="icon" href="/${icon}.png">`); return w.made(await w.freeze('dev', records, { design: design.id }, w.as('jo', { all: { design } }))); };
  const first = await one('icon', w.everything());
  assert.deepEqual([brief(first).filter(f => f[0] === 'file'), first.blockers], [[['file', 'new', false, '/icon.png', 4]], []]);
  await w.publish(first);
  const next = await one('other', []);
  assert.deepEqual([brief(next).filter(f => f[0] === 'file'), next.blockers.length], [[['file', 'new', true, '/other.png', 4], ['file', 'fixed', false, '/icon.png', 4]], 1]);
});

test('a missing picture stops the copy that brings it, and a release from before anyone looked doesn’t hold up a correction', async () => {
  const design = await drawn('<link rel="icon" href="/icon.png">'), c = await redrawn('production', design);
  assert.deepEqual(brief(c).filter(f => f[0] === 'file'), [['file', 'new', true, '/icon.png', 4]]);
  assert.match(((await w.as('kit').approve(w.intent(c))) as { message: string }).message, /^On \/ and 3 more pages, a picture or file is missing: \/icon\.png\. This copy doesn’t have it\.$/);
  // As if an older version had published it: the approval and the switch are written by hand, past every question.
  const { rows: [{ bundle }] } = await w.admin.query('SELECT bundle FROM releases.candidates WHERE id = $1', [c.id]), delivery = w.stage('production').delivery;
  const { rows: [{ manifest }] } = await w.admin.query('SELECT manifest FROM releases.bundles WHERE hash = $1', [bundle]), files = new Map((await w.admin.query('SELECT hash, bytes FROM releases.files')).rows.map(f => [f.hash, f.bytes]));
  await delivery.activate({ digest: bundle, manifest: JSON.parse(manifest), files }, { expected: c.base.generation, bundle, operationId: 'older', actor: 'kit', by: 'Kit', at: new Date().toISOString(), approved: { candidateId: c.id, digest: c.digest, approval: '0', policy: c.policyVersion } }, async () => {});
  const d = await w.correct('production', 'closes', '2027-05-03');
  assert.deepEqual([brief(d).filter(f => f[0] === 'file'), d.blockers], [[['file', 'there', false, '/icon.png', 4]], []]);
  await w.publish(d);
});

test('one approval for two stages is offered only if nothing stops either', async () => {
  const b = (await w.between('production', 'test'))!, take = 'source' as const;
  // Its design misses a file. On Production that is old, and on Test it would be new.
  const choices = [...b.choose, ...b.kept].map(({ recordId, fieldId }) => ({ recordId, fieldId, take }));
  assert.match((await w.brought('production', 'test', { choices, design: 'source' })).blockers[0]!.message, /a picture or file is missing: \/icon\.png/);
  await w.publish(await w.brought('production', 'test', { choices, design: 'target' }));
  for (const [html, offered] of [['<meta name="robots" content="none">', false], ['<meta name="robots" content="all">', true]] as const) {
    const design = await drawn(html), p = await redrawn('production', design), t = await redrawn('test', design);
    assert.deepEqual([t.blockers, p.blockers.length, t.together?.id], [[], offered ? 0 : 1, offered ? p.id : undefined]);
  }
});

test('three hundred exhibitions add little to opening and approving a copy', async () => {
  // Three hundred pages as a release holds them, put in the place of one copy’s.
  const c = await w.correct('production', 'closes', '2027-05-04'), size = 300;
  const { rows: [{ manifest: text }] } = await w.admin.query('SELECT b.manifest FROM releases.candidates c JOIN releases.bundles b ON b.hash = c.bundle WHERE c.id = $1', [c.id]), m = JSON.parse(text);
  const { read, readAll, compare } = await import('../src/releases/findings.ts'), { sha256 } = await import('../../../internal/publishing/delivery.ts');
  const page = (await w.admin.query('SELECT bytes FROM releases.files WHERE hash = $1', [m.pages.find((x: any) => x.path === '/exhibitions/tides').file])).rows[0].bytes.toString(), many = (word: string) => Array.from({ length: size }, (_, n) => `${page}<!-- ${word} ${n} -->`);
  for (const word of ['was', 'now']) await w.admin.query('INSERT INTO releases.files SELECT encode(sha256(b), \'hex\'), b FROM (SELECT convert_to(unnest($1::text[]), \'UTF8\') b) x ON CONFLICT DO NOTHING', [many(word)]);
  const of = (word: string) => ({ ...m, pages: [...m.pages, ...many(word).map((html, n) => ({ path: `/exhibitions/e${n}`, label: `E ${n}`, file: sha256(html) }))] });
  const from = w.admin, bytes = async (hashes: string[]) => (await from.query("SELECT json_object_agg(hash, encode(bytes, 'base64')) AS all FROM releases.files WHERE hash = ANY ($1)", [hashes])).rows[0].all;
  const took: number[] = [];
  for (let n = 0; n < 2; n++) { const began = performance.now(), [next, was] = [of('now'), of('was')]; compare(next, was, await readAll([...next.pages, ...was.pages].map(x => x.file), bytes), { listed: true, site: w.sites.production.origin }); took.push(performance.now() - began); }
  assert.ok(read(page)); assert.ok(took[0]! < 1000 && took[1]! < 200, String(took));
  console.log(`# ${size} pages on both sides, read from PostgreSQL: ${took.map(t => Math.round(t)).join(' ms, then ')} ms`);
});
