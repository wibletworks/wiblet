import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { adminPool, identityPool } from '../src/database.ts';
import { SITE } from '../src/fixture.ts';
import { addPerson } from '../src/identity.ts';
import { compose, fixtureLogin, localState } from '../src/local.ts';
import { choose, noteEvery, saved, says, sign, state } from './editor.ts';

// Two people writing one description. No doubles, as in journey.check.ts, whose local copy this shares: run one file at a time.
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

const root = fileURLToPath(new URL('../../../', import.meta.url)), command = join(root, 'apps/server/src/local.ts'), dir = join(root, '.wiblet-local/journey/');
const env = { ...process.env, WIBLET_LOCAL_COPY: '1' };
const said: string[] = [];
let server: ChildProcess | undefined, browser: any;

/** Asleep until SIGUSR2. Then the process dies as it is about to answer a save, which it has committed. */
const DIES = `--import=data:text/javascript,${encodeURIComponent(`import { ServerResponse } from 'node:http';
const { writeHead } = ServerResponse.prototype; let armed = false;
process.on('SIGUSR2', () => { armed = true; console.log('armed'); });
ServerResponse.prototype.writeHead = function (...all) {
  if (armed && this.req.method === 'POST' && this.req.url.endsWith('/draft')) process.kill(process.pid, 'SIGKILL');
  return writeHead.apply(this, all);
};`)}`;
async function start(port: string): Promise<string> {
  server = spawn('node', [DIES, command, 'start'], { cwd: root, env: { ...env, PORT: port } });
  let now = '';
  server.stderr!.on('data', d => said.push(String(d)));
  return new Promise((ok, no) => {
    server!.once('close', code => no(new Error(`the server ended with ${code}: ${said.join('')}`)));
    server!.stdout!.on('data', d => { said.push(String(d)); now += d; const url = /Local Workbench: (http:\/\/\S+)\n/.exec(now); if (url) ok(url[1]!); });
  });
}
/** Ends the server and PostgreSQL. A server that was killed didn’t stop its database. */
async function stop() {
  if (server && server.exitCode === null && server.signalCode === null) { const closed = once(server, 'close'); server.kill('SIGINT'); await closed; }
  compose(await localState(dir), 'stop', 'db');
}
after(async () => { await browser?.close(); await stop(); });
const local = async (what: string) => said.push((await promisify(execFile)('node', [command, what], { cwd: root, env })).stdout);
const asOwner = async (statement: string, values: unknown[]) => { const admin = adminPool((await localState(dir)).database); try { return await admin.query(statement, values); } finally { await admin.end(); } };
const until = async (what: string, done: () => Promise<boolean> | boolean, ms = 45_000) => { for (const end = Date.now() + ms; !await done(); await delay(50)) assert.ok(Date.now() < end, `never: ${what}`); };
const shot = async (page: any, name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };

/** Jo has a new exhibition with this description, Kit may edit it too, and both have it open. */
async function together(name: string, words: string) {
  if (server) await stop();
  await local('fixture'); await local('allow-create'); await local('add-choices'); await local('make-owner');
  const url = await start('0'), stamp = Date.now(), title = `${name} ${stamp}`, jo = fixtureLogin(dir), state = await localState(dir), accounts = identityPool(state.database);
  const kit = { name: 'Kit Example', email: `kit-${stamp}@example.test`, password: randomBytes(24).toString('base64url') };
  const kitId = await addPerson(accounts, state.secret, kit).finally(() => accounts.end());
  const joId: string = (await asOwner('SELECT id FROM identity."user" WHERE email = $1', [jo.email])).rows[0].id;
  browser ??= await chromium.launch();
  const problems: string[] = [];
  /** A person at the real Workbench. Nothing sent or answered is changed on the way, only noted. */
  const arrive = async (who: { email: string; password: string }, at = url) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await context.newPage();
    const sent: { operationId: string; body: any }[] = [], heard: Promise<string>[] = [], status: string[] = [];
    await context.exposeBinding('noteStatus', (_: unknown, text: string) => { status.push(text); });
    await context.addInitScript(noteEvery);
    page.on('request', (q: any) => { if (q.method() === 'POST' && q.url().endsWith('/draft')) sent.push(JSON.parse(q.postData())); });
    page.on('response', (r: any) => { if (new URL(r.url()).pathname.startsWith('/api/exhibitions')) heard.push(r.text().catch(() => '')); });
    page.setDefaultTimeout(20_000); page.on('pageerror', (e: Error) => problems.push(e.message)); page.on('dialog', (d: any) => d.accept().catch(() => {}));
    await page.goto(at); await page.getByLabel('Email').fill(who.email);
    await page.getByLabel('Password').fill(who.password).catch(() => { throw new Error('the password could not be typed'); }); // Its own message quotes what was typed.
    await page.getByRole('button', { name: 'Sign in' }).click(); await page.getByRole('navigation', { name: 'Admin' }).waitFor();
    const about = page.getByRole('textbox', { name: 'Description', exact: true });
    return {
      page, about, sent, status, says: (text: string) => says(page, text), heard: async () => (await Promise.all(heard)).join('\n'),
      /** Put the caret after some words, by the text and not by the mouse, and type. */
      async write(after: string, words: string) {
        await about.focus(); await about.evaluate((e: any, after: string) => { const at = e.value.indexOf(after) + after.length; e.setSelectionRange(at, at); }, after); await page.keyboard.type(words);
      },
      /** Select a word and type another. */
      async replace(word: string, by: string) {
        await about.focus(); await about.evaluate((e: any, word: string) => { const at = e.value.indexOf(word); e.setSelectionRange(at, at + word.length); }, word); await page.keyboard.type(by);
      },
      has: async (words: string) => { await until(`“${words}” on the page`, async () => await about.count() === 1 && await about.inputValue() === words); await saved(page); await page.frameLocator('iframe').getByText(words, { exact: true }).first().waitFor(); },
      reach: async (name: string) => { for (let i = 0; i < 60; i++) { if (await page.evaluate(() => { const e = (globalThis as any).document.activeElement; return e.getAttribute('aria-label') ?? e.innerText?.replace(/\s+/g, ' '); }) === name) return; await page.keyboard.press('Tab'); } assert.fail(`${name} was never reached`); },
    };
  };
  const a = await arrive(jo);
  await a.page.getByRole('button', { name: 'New exhibition' }).click(); await a.page.getByLabel('Title of the new exhibition').fill(title); await a.page.getByRole('button', { name: 'Create exhibition' }).click();
  await a.page.locator('.wb-bar h1').getByText(title, { exact: true }).waitFor();
  const id: string = new URL(a.page.url()).hash.split('/').at(-1)!, address = `${url}#/exhibitions/${id}`;
  await a.about.fill(words); await a.has(words);
  await asOwner(`INSERT INTO draft_grants SELECT $1, $2, $3, action, field FROM unnest('{read,save}'::text[]) action, unnest('{title,opens,closes,summary}'::text[]) field`, [SITE, id, kitId]);
  const b = await arrive(kit, address); await b.has(words);
  /** Every edit PostgreSQL holds for this exhibition, oldest first, whoever may see it. */
  const edits = async (): Promise<{ actor: string; operation: string; body: any; revision: number }[]> =>
    (await asOwner('SELECT e.actor, e.operation, e.body, e.revision::int AS revision FROM edits e JOIN site_drafts d ON d.draft = e.draft WHERE d.site = $1 AND d.name = $2 ORDER BY e.revision', [SITE, id])).rows;
  /** Runs `during` while no save of this draft can go on. Saves queue in the order they came. */
  const whileLocked = async (during: (waiting: (count: number) => Promise<void>) => Promise<void>) => {
    const admin = adminPool((await localState(dir)).database), holder = await admin.connect();
    const waiting = (count: number) => until(`${count} saves waiting`, async () => (await admin.query("SELECT FROM pg_stat_activity WHERE usename = 'wiblet_drafts' AND query LIKE '%save_draft%' AND wait_event_type = 'Lock'")).rowCount === count, 5000);
    try {
      await holder.query('BEGIN'); await holder.query('SELECT FROM drafts WHERE id = (SELECT draft FROM site_drafts WHERE site = $1 AND name = $2) FOR UPDATE', [SITE, id]);
      await during(waiting);
    } finally { await holder.query('ROLLBACK').catch(() => {}); holder.release(); await admin.end(); }
  };
  /** Both pages show it, and it is what PostgreSQL holds. */
  const agree = async (words: string) => { await a.has(words); await b.has(words); assert.equal((await edits()).at(-1)!.body.summary, words); };
  return {
    url, address, id, jo, kit, joId, kitId, a, b, arrive, edits, whileLocked, agree, again: async () => assert.equal(await start(new URL(url).port), url),
    /** The server dies after PostgreSQL has committed a save and before anyone is told. */
    dieBeforeAnswer: async (write: () => Promise<void>) => {
      const from = said.length; server!.kill('SIGUSR2'); await until('armed', () => said.slice(from).join('').includes('armed'));
      await write(); if (!server!.signalCode) await once(server!, 'close'); assert.equal(server!.signalCode, 'SIGKILL');
    },
    end: () => { assert.deepEqual(problems, []); assert.ok(![jo.password, kit.password].some(p => said.join('').includes(p)), 'sign-in details are never printed'); },
  };
}
const by = (all: { actor: string; body: any }[]) => all.map(e => [e.actor, e.body.summary]);

test('two people write one description at once and through two outages, and both keep every word', { timeout: 280_000 }, async () => {
  const { a, b, jo, joId, kitId, address, arrive, edits, whileLocked, agree, again, dieBeforeAnswer, end } = await together('Ebb', 'Pencil on card. Forty sheets.');

  // 1. Different places, at the same moment. Kit’s is stored first, so Jo’s save is refused as out of date and both are put together.
  let had = await edits();
  await whileLocked(async waiting => { await b.write('Forty sheets.', ' Framed in oak.'); await waiting(1); await a.write('Pencil', ' and ink'); await waiting(2); });
  await agree('Pencil and ink on card. Forty sheets. Framed in oak.');
  let now = await edits();
  assert.deepEqual(by(now.slice(had.length)), [[kitId, 'Pencil on card. Forty sheets. Framed in oak.'], [joId, 'Pencil and ink on card. Forty sheets. Framed in oak.']]);
  await a.page.locator('[data-field=summary]').getByRole('status').getByText('Someone else also changed this. Both edits were put together here.').waitFor(); // Said aloud, and kept in the sign.
  await sign(a.page, 'summary', /^Someone else also changed this\. Both edits were put together here\./);
  assert.equal(await a.about.evaluate((e: any) => e === e.ownerDocument.activeElement && e.value.slice(0, e.selectionStart)), 'Pencil and ink', 'the caret is where Jo was typing');
  // Added at one place, by both.
  had = now; await whileLocked(async waiting => { await b.write('in oak.', ' Glazed.'); await waiting(1); await a.write('in oak.', ' Unsigned.'); await waiting(2); });
  await agree('Pencil and ink on card. Forty sheets. Framed in oak. Glazed. Unsigned.'); now = await edits(); assert.equal(now.length, had.length + 2);
  await shot(a.page, 'text-together');

  // 2. The server and PostgreSQL stop before either save lands. Both go on writing.
  had = now; let from = a.sent.length; await stop();
  await a.write('Forty', ' large'); await b.write('', 'New work. '); for (const p of [a, b]) await p.says('No answer from the server');
  await again(); await agree('New work. Pencil and ink on card. Forty large sheets. Framed in oak. Glazed. Unsigned.');
  now = await edits(); assert.deepEqual(now.slice(had.length).map(e => e.actor).sort(), [joId, kitId].sort(), 'one edit each');

  // 3. Jo’s save is committed, and the server dies before it answers. PostgreSQL stops too. Jo writes more, not knowing, and Kit writes elsewhere.
  had = now; from = a.sent.length; const seen = a.status.length;
  await dieBeforeAnswer(() => a.write('oak.', ' On loan.')); await a.says('No answer from the server');
  assert.deepEqual(by((await edits()).slice(had.length)), [[joId, 'New work. Pencil and ink on card. Forty large sheets. Framed in oak. On loan. Glazed. Unsigned.']], 'it was stored');
  await stop(); await a.page.keyboard.type(' Until June.'); await b.write('sheets', ' of card'); await b.says('No answer from the server');
  assert.doesNotMatch(a.status.slice(seen).join(' | ').replace(/^[^|]*Saved[^|]*\|/, ''), /Saved/, 'nothing says saved before an answer');
  await again(); await agree('New work. Pencil and ink on card. Forty large sheets of card. Framed in oak. On loan. Until June. Glazed. Unsigned.');
  now = await edits(); assert.equal(now.length, had.length + 3, 'Jo’s first save once, then one each');
  const [first, repeat] = a.sent.slice(from); assert.deepEqual(repeat, first, 'the same request again');

  // 4. The same word. Nobody’s is replaced until Jo says, by keyboard.
  had = now; await whileLocked(async waiting => { await b.replace('oak', 'ash'); await waiting(1); await a.replace('oak', 'pine'); await waiting(2); });
  const both = a.page.getByRole('group', { name: 'Two values for Description' }); await both.waitFor(); await a.says('Description has two values.'); await state(a.page, 'Not saved');
  assert.deepEqual(await a.about.evaluate((e: any) => [e === e.ownerDocument.activeElement, /pine/.test(e.value)]), [true, true], 'the question takes neither the keyboard nor Jo’s words from the text');
  assert.deepEqual((await edits()).slice(had.length).map(e => [e.actor, /ash/.test(e.body.summary)]), [[kitId, true]]); await shot(a.page, 'text-asks');
  await choose(a.page, 'Description'); await a.page.keyboard.press('Tab'); await a.page.keyboard.press('Tab'); await a.page.keyboard.press('Enter'); await both.waitFor({ state: 'detached' });
  const last = 'New work. Pencil and ink on card. Forty large sheets of card. Framed in ash. On loan. Until June. Glazed. Unsigned.';
  await agree(last); now = await edits(); assert.equal(now.length, had.length + 1, 'keeping Kit’s sends nothing');

  // 5. A browser that never knew any of it, after another restart, shows the same. Every edit is one operation somebody sent.
  await stop(); await again(); const fresh = await arrive(jo, address); await fresh.has(last); await agree(last);
  assert.deepEqual(await edits(), now); assert.equal(fresh.sent.length, 0);
  assert.equal(new Set(now.map(e => e.operation)).size, now.length); assert.deepEqual(now.map(e => e.revision), now.map((_, i) => i + 1));
  const sent = [...a.sent, ...b.sent].map(s => s.operationId); for (const e of now.slice(1)) assert.ok(sent.includes(e.operation));
  end();
});

test('someone who may no longer save reaches nobody with what they type, and without the right to read keeps nothing', { timeout: 150_000 }, async () => {
  const { a, b, id, joId, kitId, address, edits, end } = await together('Rip', 'Pencil on card. Forty sheets.');
  const mine = 'Quartz', withdraw = (action: string) => asOwner('DELETE FROM draft_grants WHERE site = $1 AND name = $2 AND actor = $3 AND action = $4', [SITE, id, kitId, action]);
  const nowhere = async () => { assert.ok(!(await a.heard()).includes(mine)); assert.ok(!JSON.stringify(await edits()).includes(mine)); assert.ok(!(await a.about.inputValue()).includes(mine)); };

  // Kit’s save is on its way when the right to save ends. It is kept back that long, and passed on as it was.
  const had = await edits(); let release!: () => void; const ended = new Promise<void>(ok => { release = ok; });
  await b.page.route('**/draft', async (route: any) => { if (route.request().method() === 'POST') await ended; await route.continue(); });
  const from = b.sent.length; await b.write('card.', ` ${mine}.`); await until('Kit’s save sent', () => b.sent.length > from); await withdraw('save'); release();
  await b.says('Not saved, read only'); await state(b.page, 'Not saved'); assert.match(await b.about.inputValue(), new RegExp(mine), 'still there for Kit to copy');
  assert.deepEqual(await edits(), had, 'nothing was stored');
  // Jo goes on. Kit sees that apart from the refused words, not mixed with them, and nothing of Kit’s reaches Jo.
  await a.write('sheets.', ' Framed.'); await a.has('Pencil on card. Forty sheets. Framed.');
  await sign(b.page, 'summary', 'You can’t change this now, so what you wrote here isn’t saved.');
  await b.page.getByRole('group', { name: 'Your change to Description' }).getByText(/You can’t change this now, so your value isn’t saved: Pencil on card\. Quartz\. Forty sheets\.\. The draft has Pencil on card\. Forty sheets\. Framed\./).waitFor();
  assert.equal(await b.page.getByText('The text here was updated.').count(), 0, 'Kit’s words are still the ones in the box');
  assert.deepEqual(by((await edits()).slice(had.length)), [[joId, 'Pencil on card. Forty sheets. Framed.']]); await nowhere(); await shot(b.page, 'text-refused');

  // The right to read ends too. Nothing is left on Kit’s page or in the tab, and opening it again brings nothing back.
  const holds = async () => (await Promise.all(b.page.frames().map((f: any) => f.content()))).join('\n') + (await b.page.locator('input, textarea').evaluateAll((all: any[]) => all.map(e => e.value))).join('\n')
    + await b.page.evaluate(() => { const w = globalThis as any; return JSON.stringify([{ ...w.sessionStorage }, { ...w.localStorage }, w.history.state]); });
  assert.match(await holds(), new RegExp(mine), 'the check can find it');
  await withdraw('read'); await b.says('No access');
  for (const look of ['at once', 'opened again']) { assert.doesNotMatch(await holds(), /Quartz|Pencil|Forty|Framed/, look); if (look === 'at once') { await b.page.goto('about:blank'); await b.page.goto(address); await b.says('No access'); } }
  await nowhere(); await a.has('Pencil on card. Forty sheets. Framed.'); end();
});

test('undoing a date someone else has changed since keeps theirs, even if the page hasn’t heard', { timeout: 150_000 }, async () => {
  const { a, b, joId, kitId, edits, whileLocked, end } = await together('Bore', 'Pencil on card.');
  const opens = (p: typeof a) => p.page.getByRole('textbox', { name: 'Opens', exact: true }), stored = async () => (await edits()).at(-1)!;
  const set = async (p: typeof a, typed: string) => {
    await opens(p).focus(); await p.page.keyboard.press('ControlOrMeta+a'); await p.page.keyboard.type(typed);
    assert.equal(await opens(p).inputValue(), typed, 'the keyboard replaced the date before committing');
    await p.page.keyboard.press('Enter');
  };
  /** By keyboard: along from the field to its menu, which says what Undo would do and has the keyboard on it. */
  const reachUndo = async (p: typeof a, about: string) => {
    await p.reach('More for Opens'); await p.page.keyboard.press('Enter');
    const words = p.page.getByRole('group', { name: 'Opens', exact: true }).getByText(about); await words.waitFor();
    assert.equal(await p.page.evaluate(() => (globalThis as any).document.activeElement.innerText), 'Undo my change'); return words;
  };
  const shows = (p: typeof a, day: string) => until(`${day} on the page`, async () => await opens(p).count() === 1 && await opens(p).inputValue() === day);
  await set(a, '5 feb 2027'); await until('Jo’s first date', async () => (await stored()).body.opens === '2027-02-05'); await a.page.getByRole('textbox', { name: 'Closes', exact: true }).focus();
  await set(a, '12 feb 2027'); await until('Jo’s second date', async () => (await stored()).body.opens === '2027-02-12'); await saved(a.page);

  // Undone with nobody in between, it is a new edit.
  await reachUndo(a, 'Undo puts back Fri 5 Feb 2027.'); await a.page.keyboard.press('Enter');
  await until('the first date again', async () => (await stored()).body.opens === '2027-02-05'); await shows(b, 'Fri 5 Feb 2027');
  await a.page.getByRole('textbox', { name: 'Closes', exact: true }).focus(); await set(a, '12 feb 2027'); await shows(b, 'Fri 12 Feb 2027'); await saved(a.page);

  // Kit’s change and Jo’s undo meet at the database, Kit’s first.
  const had = await edits(), words = await reachUndo(a, 'Undo puts back Fri 5 Feb 2027.');
  await whileLocked(async waiting => { await set(b, '19 feb 2027'); await waiting(1); assert.ok(await words.isVisible(), 'Jo’s page hasn’t heard'); await a.page.keyboard.press('Enter'); await waiting(2); });
  const both = a.page.getByRole('group', { name: 'Two values for Opens' }); await both.waitFor();
  await both.getByText('Someone else changed this after you, so nothing was undone. The draft has their value until you choose.').waitFor();
  await a.says('Opens has two values.'); await state(a.page, 'Not saved'); await shot(a.page, 'undo-asks');
  assert.equal(await opens(a).evaluate((e: any) => e === e.ownerDocument.activeElement), true, 'the keyboard is back in the field, and the question leaves it there');
  assert.deepEqual((await edits()).slice(had.length).map(e => [e.actor, e.body.opens]), [[kitId, '2027-02-19']]);
  await choose(a.page, 'Opens'); await a.reach('Fri 19 Feb 2027 Keep theirs, already in the draft'); await a.page.keyboard.press('Enter'); await shows(a, 'Fri 19 Feb 2027');
  assert.equal(await opens(a).evaluate((e: any) => e === e.ownerDocument.activeElement), true, 'and then back in the field');

  // Kit’s next change has already arrived when Jo tries.
  await a.page.getByRole('textbox', { name: 'Closes', exact: true }).focus(); await set(a, '26 feb 2027'); await shows(b, 'Fri 26 Feb 2027'); await set(b, '5 mar 2027'); await shows(a, 'Fri 5 Mar 2027');
  const before = await edits(); await reachUndo(a, 'Someone else has changed this since you did. Undo shows you both values first.'); await a.page.keyboard.press('Enter'); await both.waitFor();
  assert.equal(await both.evaluate((e: any) => e === e.ownerDocument.activeElement), true, 'the keyboard is on the two values, which Jo asked for'); await delay(1500); assert.deepEqual(await edits(), before, 'nothing was written');
  await a.reach('Fri 19 Feb 2027 Put back what was there before your change'); await a.page.keyboard.press('Enter');
  await until('Jo’s choice', async () => (await stored()).body.opens === '2027-02-19'); await shows(b, 'Fri 19 Feb 2027');
  assert.deepEqual((await edits()).slice(before.length).map(e => [e.actor, e.body.summary]), [[joId, 'Pencil on card.']]); end();
});
