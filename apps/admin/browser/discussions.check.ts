import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from './open.ts';
import { stand, type Stand } from './example-server.ts';

/** TRANSPORT DOUBLE. The discussions of one entry over example-server.ts, with invented people and a server that is only the few lines below. Its real rules are in apps/server/test/draft-threads.test.ts. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, site: Stand;
before(async () => { site = await stand('gallery'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); site?.stop(); });
beforeEach(() => { site.begin(); offer(true); begin(); });

const offer = (discussions: boolean) => { site.says['GET /api/installation'] = [{ owner: false, site: { id: site.id, name: site.name, digest: 'example' }, tool: 'pnpm wiblet', discussions }, 200]; };
type Event = { action: string; text: string | null; by: string; to: string | null; op: string };
type Thread = { fieldId: string; threadId: string; epoch: string; revision: number; events: Event[] };
const people = [{ id: 'u-ada', name: 'Ada Example' }, { id: 'u-jo', name: 'Jo Example' }], AT = '2027-01-02T10:00:00Z';
let threads: Thread[], revision: number, changed: boolean, readable: boolean;
const main = () => site.collections.find(c => c.main)!, entry = () => Object.entries(site.content.entries).find(([, e]) => e.collection === main().id)![0], fields = () => main().fields.map(f => f.id);
const resolved = (t: Thread) => t.events.findLast(e => e.action === 'resolve' || e.action === 'reopen')?.action === 'resolve', given = (t: Thread) => t.events.findLast(e => e.action === 'assign')?.to ?? null;
function begin() {
  [threads, revision, changed, readable] = [[], 1, false, true];
  site.on['/api/discussions'] = ({ action, draftId, input }: any) => {
    if (!readable) return { status: 'denied' };
    if (action === 'list') return { status: 'ok', context: 'c'.repeat(64), revision, more: false, fields: Object.fromEntries(fields().map(f => [f, { epoch: `epoch-${f}`, people }])),
      discussions: threads.filter(() => draftId === entry()).map(t => ({ fieldId: t.fieldId, threadId: t.threadId, epoch: t.epoch, revision: t.revision, version: t.events.length, text: t.events[0]!.text, at: AT, resolved: resolved(t), detached: t.revision !== revision, changed, assignee: people.find(p => p.id === given(t)) ?? null })) };
    const t = threads.find(t => t.threadId === input.threadId);
    if (action === 'read') return t ? { status: 'ok', version: t.events.length, resolved: resolved(t), detached: t.revision !== revision, assigned: !!given(t), assignedToMe: false,
      events: t.events.map(e => ({ action: e.action, mine: e.by === 'Jo Example', text: e.text })), written: t.events.map(e => ({ by: e.by, agent: false, at: AT, to: people.find(p => p.id === e.to)?.name ?? null })) } : { status: 'missing' };
    const before = t?.events.findIndex(e => e.op === input.operationId) ?? -1;
    if (before >= 0) return { status: 'saved', version: before + 1 };
    if ((t?.events.length ?? 0) !== input.version || action === 'open' && input.revision !== revision) return { status: 'stale' };
    const event = { action, text: input.text ?? null, by: 'Jo Example', to: input.assignee ?? null, op: input.operationId };
    if (t) t.events.push(event); else threads.unshift({ fieldId: input.fieldId, threadId: input.threadId, epoch: input.epoch, revision, events: [event] });
    return { status: 'saved', version: input.version + 1 };
  };
}
const began = (text: string, more: Partial<Thread> = {}): Thread => ({ fieldId: fields()[0]!, threadId: `t-${threads.length}`, epoch: `epoch-${fields()[0]}`, revision: 1, events: [{ action: 'open', text, by: 'Ada Example', to: null, op: 'first' }], ...more });
const sent = (action: string) => site.posts.filter(p => p.path === '/api/discussions' && p.body.action === action).map(p => p.body.input);

async function open(size = { width: 1280, height: 800 }) {
  const context = await browser.newContext({ viewport: size }), page: Page = await context.newPage(), errors: string[] = []; page.setDefaultTimeout(8000);
  page.on('pageerror', (e: Error) => errors.push(e.message)); await page.goto(`${site.url}#/exhibitions/${entry()}`); const more = page.getByRole('button', { name: /^More for/ }).first(); await more.waitFor();
  const dialog = page.getByRole('dialog', { name: 'Discussions' });
  const talk = async () => { await more.press('Enter'); await page.getByRole('button', { name: 'Discussions', exact: true }).press('Enter'); await dialog.waitFor(); };
  const shot = async (name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
  const here = () => page.evaluate("document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent");
  return { page, dialog, more, talk, shot, here, errors, close: () => context.close() };
}

test('the menu has them only while the server offers them, and nothing is asked for before they are opened', async () => {
  offer(false); const a = await open(); await a.more.press('Enter'); await a.page.getByRole('group').getByRole('button').first().waitFor(); assert.equal(await a.page.getByRole('button', { name: 'Discussions', exact: true }).count(), 0); await a.close();
  offer(true); const b = await open(); assert.equal(site.posts.filter(p => p.path === '/api/discussions').length, 0); await b.talk(); await b.dialog.getByText('Nothing is being discussed here.').waitFor(); await b.close();
});

test('someone starts one by keyboard, asks a person, replies, resolves and opens it again', async () => {
  const { page, dialog, talk, shot, here, errors, close } = await open(); await talk();
  await dialog.getByRole('button', { name: 'Start' }).press('Enter'); await dialog.getByText('Write something first.').waitFor(); assert.equal(sent('open').length, 0);
  await dialog.getByLabel('About').selectOption(fields()[1]!); await dialog.getByLabel('What you want to say').fill('Shorter, please'); await shot('discussions-start'); await dialog.getByRole('button', { name: 'Start' }).press('Enter');
  const label = main().fields[1]!.label; await dialog.getByRole('heading', { name: label }).waitFor(); assert.equal(await here(), label, 'the keyboard is at the new one');
  assert.deepEqual([sent('open')[0].fieldId, sent('open')[0].revision, sent('open')[0].version], [fields()[1], 1, 0]);
  await dialog.getByLabel('Ask someone to take this on').selectOption('u-ada'); await dialog.getByRole('button', { name: 'Ask', exact: true }).press('Enter'); await dialog.getByText('asked Ada Example to take this on').waitFor(); await dialog.getByText('For Ada Example').waitFor();
  await dialog.getByLabel('Reply').fill('Two lines will do'); await dialog.getByRole('button', { name: 'Send' }).press('Enter'); await dialog.getByText('Two lines will do').waitFor(); await page.waitForFunction("document.activeElement.tagName === 'TEXTAREA'"); assert.equal(await dialog.getByLabel('Reply').inputValue(), ''); await shot('discussions-one');
  await dialog.getByRole('button', { name: 'Resolve' }).press('Enter'); await dialog.getByText('resolved this').waitFor(); await dialog.getByRole('button', { name: 'All discussions' }).press('Enter');
  await dialog.getByRole('region', { name: 'Resolved' }).getByRole('button').press('Enter'); await dialog.getByRole('button', { name: 'Open again' }).press('Enter'); await dialog.getByText('opened this again').waitFor();
  assert.deepEqual(['assign', 'reply', 'resolve', 'reopen'].map(a => sent(a)[0].version), [1, 2, 3, 4]); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' }); assert.match(String(await here()), /^More for/); assert.deepEqual(errors, []); await close();
});

test('a lost answer is sent again as the same request, also after the page was read again', async () => {
  threads = [began('First')]; const b = await open(); await b.talk(); await b.dialog.getByRole('button', { name: /First/ }).press('Enter'); await b.dialog.getByLabel('Reply').fill('Once only');
  // Only the reply itself is lost: the double does it and answers with a fault.
  const real = site.on['/api/discussions']!; let lose = true; site.on['/api/discussions'] = body => { const said = real(body); if (body.action === 'reply' && lose) { lose = false; return { status: 'odd' }; } return said; };
  await b.dialog.getByRole('button', { name: 'Send' }).press('Enter'); await b.dialog.getByText(/may or may not have been done/).waitFor(); await b.page.evaluate("dispatchEvent(new Event('focus'))"); await b.dialog.getByRole('listitem').getByText('Once only').waitFor();
  assert.equal(await b.dialog.getByLabel('Reply').inputValue(), 'Once only'); await b.dialog.getByRole('button', { name: 'Try again' }).press('Enter'); await b.page.waitForFunction("document.querySelector('.wb-talk textarea').value === ''");
  assert.equal(sent('reply').length, 2); assert.deepEqual(sent('reply')[0], sent('reply')[1]); assert.equal(threads[0]!.events.length, 2); await b.close();
});

test('what changed meanwhile is read again and keeps the words, and closing keeps them too', async () => {
  threads = [began('First')]; const { page, dialog, talk, close } = await open(); await talk(); await dialog.getByLabel('What you want to say').fill('Not sent yet'); revision = 2;
  await dialog.getByRole('button', { name: 'Start' }).press('Enter'); await dialog.getByText('This changed meanwhile, so nothing was sent.').waitFor(); assert.equal(await dialog.getByLabel('What you want to say').inputValue(), 'Not sent yet');
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' }); await talk(); assert.equal(await dialog.getByLabel('What you want to say').inputValue(), 'Not sent yet');
  await dialog.getByRole('button', { name: 'Start' }).press('Enter'); await dialog.getByLabel('Reply').waitFor(); assert.deepEqual(sent('open').map(i => i.revision), [1, 2]); assert.equal(threads.length, 2); await close();
});

test('words are only ever text, a changed field is said, and a refusal leaves nothing on the screen', async () => {
  threads = [began('Look <img src=x onerror="window.hurt=1"> [here](javascript:alert(1))')]; revision = 3; changed = true; const { page, dialog, talk, shot, errors, close } = await open(); await talk();
  await dialog.getByText('The field has changed since').waitFor(); await dialog.getByRole('button', { name: /Look/ }).press('Enter'); await dialog.getByText('The field has changed since this began').waitFor();
  await dialog.getByRole('listitem').getByText('<img src=x').waitFor(); assert.equal(await dialog.locator('img, a').count(), 0); assert.equal(await page.evaluate('window.hurt'), undefined); await shot('discussions-changed');
  readable = false; await page.evaluate("dispatchEvent(new Event('focus'))"); await dialog.getByText('You can’t read the discussions here now.').waitFor(); assert.equal(await dialog.getByText('Look').count(), 0); assert.deepEqual(errors, []); await close();
});

test('no answer can be asked for again, and a session that is over ends the Workbench', async () => {
  const { page, dialog, talk, close } = await open(); site.says['POST /api/discussions'] = 503; await talk(); await dialog.getByRole('button', { name: 'Try again' }).waitFor(); delete site.says['POST /api/discussions'];
  await dialog.getByRole('button', { name: 'Try again' }).press('Enter'); await dialog.getByText('Nothing is being discussed here.').waitFor(); site.says['POST /api/discussions'] = 401; await page.evaluate("dispatchEvent(new Event('focus'))"); await page.getByText('Your session has ended.').waitFor(); await close();
});

test('at 320 pixels nothing is wider than the screen', async () => {
  threads = [began(`Long ${'word'.repeat(60)}`)]; const { page, dialog, talk, shot, close } = await open({ width: 320, height: 640 }); await talk(); await dialog.getByRole('button', { name: /Long/ }).waitFor(); await shot('discussions-phone');
  const fits = () => page.evaluate("(d => d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth <= innerWidth)(document.querySelector('.wb-dialog'))");
  assert.ok(await fits()); await dialog.getByRole('button', { name: /Long/ }).press('Enter'); await dialog.getByLabel('Reply').waitFor(); assert.ok(await fits()); await shot('discussions-phone-one'); await close();
});

test('erased words are said to be erased, in the list and in the discussion, and it can go on', async () => {
  threads = [began('Gone', { events: [{ action: 'open', text: null, by: 'Ada Example', to: null, op: 'first' }, { action: 'assign', text: null, by: 'Ada Example', to: 'u-jo', op: 'second' }] })];
  const { dialog, talk, errors, close } = await open(); await talk();
  await dialog.getByRole('button', { name: /What was written here has been erased\./ }).press('Enter');
  await dialog.getByRole('list', { name: 'What was said' }).waitFor(); assert.equal(await dialog.getByText('What was written here has been erased.').count(), 1, 'not for a step that never had words');
  await dialog.getByLabel('Reply', { exact: true }).fill('Still here'); await dialog.getByRole('button', { name: 'Send' }).press('Enter'); await dialog.getByText('Still here').first().waitFor();
  assert.deepEqual(errors, []); await close();
});
