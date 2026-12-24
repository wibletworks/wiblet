import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECK, desk, round, VERSION, type Look } from '../../../tools/phone-controls/phone-controls.mts';
import { forServing } from '../src/database.ts';
import { addRunner, endRunner } from '../src/releases/reports.ts';
import { serve } from '../src/serve.ts';
import { ORDER, stagesWorld, type StagesWorld } from './stages-world.ts';
import { SITE } from './release-world.ts';

// The example runner against the real server. Only its browser is a stand-in, so nothing here says whether it finds a control: browser/phone-controls.check.ts does.
let w: StagesWorld, server: Awaited<ReturnType<typeof serve>>, token = '', told: string[] = [];
before(async () => {
  w = await stagesWorld('phone'); await w.drafts(); await w.publish(await w.frozen('production', w.everything()));
  const entry = join(mkdtempSync(join(tmpdir(), 'wiblet-phone-')), 'main.ts'); writeFileSync(entry, '');
  server = await serve({ port: 0, secret: w.state.secret, database: forServing(w.database), site: SITE, entry, publishing: ORDER.map(id => w.stage(id)) });
  await w.terms('production', { needs: { [CHECK]: VERSION } }); token = (await addRunner(w.admin, SITE, CHECK))!;
});
after(async () => { await server?.stop(); await w?.stop(); });
const go = async (look: Look, again = false, at = server.origin) => { told = []; await round(desk(at, token, 10), look, line => { told.push(line); }, again); };
const state = async (id: string) => (await w.copy(id)).reports![0]!.state;
const never: Look = () => { throw new Error('it was looked at'); };

test('it gets each changed page with its pictures, and its yes lets the copy out', async () => {
  const c = await w.correct('production', 'closes', '2027-07-01'), seen: string[] = [];
  await go(async (paths, get) => {
    for (const path of paths) { const page = (await get(path))!, html = page.bytes.toString(); seen.push(path); assert.match(html, /1 July/); for (const [, src] of html.matchAll(/src="([^"]+)"/g)) assert.match((await get(src!))!.type, /^image\//); }
    assert.equal(await get('/nothing'), null);
    return [];
  });
  assert.deepEqual(seen, c.pages.map(p => p.path)); assert.deepEqual(told, [`${c.id}: passed, ${seen.length} pages`]);
  await go(never); assert.deepEqual(told, []);
  await w.publish(await w.copy(c.id));
});

test('what it finds holds the copy, and it looks again only when told to', async () => {
  const c = await w.correct('production', 'closes', '2027-07-02');
  await go(async () => [{ path: '/exhibitions/tides', what: `“Book\n a visit” is cut off${' '.repeat(400)}` }]);
  assert.deepEqual((await w.copy(c.id)).reports![0]!.said[0]!.found, [{ path: '/exhibitions/tides', what: '“Book a visit” is cut off' }]);
  await go(never); assert.deepEqual(told, []);
  await go(async () => [], true);
  assert.equal(await state(c.id), 'unstable');
});

test('a page it couldn’t open is no fault of the site, and an older version of it says nothing', async () => {
  const c = await w.correct('production', 'closes', '2027-07-03');
  await go(async () => { throw new Error('the browser stopped\nsecret'); });
  assert.deepEqual([told, await state(c.id)], [[`${c.id}: couldn’t be looked at, so nothing is reported. the browser stopped`], 'missing']);
  await w.terms('production', { needs: { [CHECK]: '2' } });
  await go(never);
  assert.match(told[0]!, /needs version 2 of this check, and this is version 1\. Not looked at/);
  await w.terms('production', { needs: { [CHECK]: VERSION } });
  // The rules change while it looks.
  await go(async () => { await w.terms('production', { search: false }); return []; });
  assert.match(told[0]!, /not reported, because it or the rules changed meanwhile/); assert.equal(await state(c.id), 'missing');
});

test('an answer that got lost is asked for again, and counts once', async () => {
  const c = await w.correct('production', 'closes', '2027-07-04'); let lost = 0;
  const wire = createServer((req, res) => {
    let body = ''; req.on('data', d => { body += d; }).on('end', async () => {
      const r = await fetch(server.origin + req.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: String(req.headers.authorization) }, body });
      if (req.url!.endsWith('/report') && !lost++) return void res.destroy();
      res.writeHead(r.status, { 'content-type': 'application/json' }).end(await r.text());
    });
  });
  await new Promise<void>(ok => wire.listen(0, '127.0.0.1', ok));
  await go(async () => [], false, `http://127.0.0.1:${(wire.address() as { port: number }).port}`);
  wire.close(); wire.closeAllConnections();
  const { reports } = await w.copy(c.id);
  assert.deepEqual([lost >= 2, reports![0]!.state, reports![0]!.said.length], [true, 'passed', 1]);
});

test('it stops when its token is no good, or is for another check', async () => {
  const mine = token; token = (await addRunner(w.admin, SITE, 'links'))!;
  await assert.rejects(go(never), /This token is for the check links/);
  await endRunner(w.admin, SITE, CHECK); token = mine;
  await assert.rejects(go(never), /doesn’t take this token/);
  await assert.rejects(go(never, false, 'http://127.0.0.1:1'), /Wiblet doesn’t answer/);
  await assert.rejects(go(never, false, server.origin.replace('127.0.0.1', 'localhost')), /with 127\.0\.0\.1 and not localhost/);
});
