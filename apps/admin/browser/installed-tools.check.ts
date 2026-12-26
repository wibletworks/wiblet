import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from './open.ts';
import { stand, type Stand } from './example-server.ts';

/** TRANSPORT DOUBLE. Forms in the Workbench of an installation, over example-server.ts with invented replies. No session, grant or submission here is real. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, site: Stand;
before(async () => { site = await stand('gallery'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); site?.stop(); });
beforeEach(() => site.begin());

const FORMS = 'a'.repeat(64), REF = '00000000-0000-4000-8000-00000000000';
const forms = { revision: FORMS };
const offer = (more: object) => { site.tools = { v: 1, actor: 'u-jo', ...more }; };
const entry = { page: 'one', actions: [], read: { id: 'forms.read', version: 1, right: 'read', available: true }, tabs: ['new', 'open'], tabDetails: [{ id: 'new', label: 'New', tone: 'busy' }, { id: 'open', label: 'Open', tone: 'draft' }] };
const menu = { v: 1, status: 'ok', plugin: 'forms', title: 'Forms', icon: 'form', place: 'visitors', stage: { at: 'test', of: ['test'] }, settings: false, things: { one: 'form', many: 'Forms' },
  groups: [{ items: [{ ...entry, thing: 'enquiry', label: 'Workshop enquiry' }, { ...entry, thing: 'question', label: 'Quick question' }] }] };
const rows = (q: any, projection: string, values: object[]) => ({ v: 1, status: 'ok', stage: 'test', thing: q.thing, page: 'one', cursor: null, projection, rows: values });
const readForms = (q: any): object => q.action === 'menu' ? menu : q.action === 'records' ? rows(q, 'summary', [1, 2].map(n => ({ ref: REF + n, version: n, values: { state: 'new' } })))
  : rows(q, 'detail', [{ ref: q.ref, version: Number(q.ref.at(-1)), values: { state: 'new', message: 'May I <b>bring</b> a friend?' } }]);
function answers() {
  site.on['/api/plugins/forms/read'] = readForms;
}
const WIDE = { width: 1280, height: 800 }, PHONE = { width: 320, height: 640 };
async function open(at = '', size = WIDE) {
  const context = await browser.newContext({ viewport: size }), page: Page = await context.newPage(), errors: string[] = []; page.setDefaultTimeout(8000);
  page.on('pageerror', (e: Error) => errors.push(e.message)); await page.goto(`${site.url}${at}`); await page.locator('h1').first().waitFor();
  const place = (name: string) => page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true });
  /** The installation is read again at once, as when someone comes back to the window. */
  const look = () => page.evaluate("dispatchEvent(new Event('focus'))");
  const shot = async (name: string) => { if (process.env.WIBLET_SHOTS) await page.screenshot({ path: join(process.env.WIBLET_SHOTS, `${name}.png`) }); };
  return { page, errors, place, look, shot, close: () => context.close() };
}
const sent = (path: string) => site.posts.filter(p => p.path === path);

test('Forms isn’t listed without an offer, and its address says so in place of another screen', async () => {
  answers(); const { page, place, errors, close } = await open('#/home'); await place('Pages').waitFor();
  assert.equal(await place('Forms').count(), 0);
  await page.evaluate("location.hash = '#/plugins/forms?stage=test'"); await page.getByText('Forms isn’t available to you now.').waitFor();
  assert.equal(sent('/api/plugins/forms/read').length, 0, 'nothing was asked for'); assert.deepEqual(errors, []); await close();
});

test('an offer for somebody else is no offer', async () => {
  answers(); site.tools = { v: 1, actor: 'u-kit', forms }; const { place, close } = await open('#/home'); await place('Pages').waitFor();
  assert.equal(await place('Forms').count(), 0); await close();
});

test('Forms opens from the sidebar by keyboard, for someone who owns nothing, and its message is only ever text', async () => {
  answers(); offer({ forms }); const { page, place, errors, shot, close } = await open('#/home');
  await place('Forms').press('Enter'); await page.getByRole('link', { name: 'Quick question' }).waitFor(); await page.getByRole('link', { name: /Submission 1/ }).waitFor(); assert.equal(await place('Forms').getAttribute('aria-current'), 'page'); await shot('forms');
  await page.getByRole('link', { name: 'Quick question' }).press('Enter'); await page.getByRole('heading', { level: 1, name: 'Quick question' }).waitFor(); assert.equal(await page.evaluate('location.hash'), '#/plugins/forms/one/question?stage=test');
  await page.getByRole('link', { name: /Submission 2/ }).press('Enter'); await page.getByText('May I <b>bring</b> a friend?').waitFor(); await shot('forms-open');
  await page.reload(); await page.getByText('May I <b>bring</b> a friend?').waitFor();
  await page.getByRole('button', { name: 'Close' }).press('Enter'); await page.getByText('May I <b>bring</b> a friend?').waitFor({ state: 'detached' });
  await page.getByRole('link', { name: /^Open/ }).press('Enter'); await page.waitForFunction("location.hash.includes('tab=open')");
  assert.deepEqual(errors, []); await close();
});

test('what visitors wrote goes from the screen as soon as the offer does, and as soon as nobody can say that it stands', async () => {
  for (const end of ['withdrawn', 'unread'] as const) {
    site.begin(); answers(); offer({ forms }); const { page, place, look, errors, close } = await open(`#/plugins/forms/one/question?open=${REF}1&stage=test`); await page.getByText('May I <b>bring</b> a friend?').waitFor();
    if (end === 'withdrawn') offer({}); else site.says['GET /api/installation'] = 500;
    await look(); await page.getByText('Forms isn’t available to you now.').waitFor(); assert.equal(await page.getByText('a friend?').count(), 0); assert.equal(await place('Forms').count(), 0);
    delete site.says['GET /api/installation']; offer({ forms: { revision: 'e'.repeat(64) } }); await look(); await page.getByText('May I <b>bring</b> a friend?').waitFor();
    assert.deepEqual(errors, []); await close();
  }
});

test('Forms that didn’t answer can be asked for again', async () => {
  answers(); offer({ forms }); site.says['POST /api/plugins/forms/read'] = 503; const { page, place, close } = await open('#/plugins/forms?stage=test');
  await page.getByText('Forms isn’t available to you now.').waitFor(); assert.equal(await place('Forms').count(), 0);
  delete site.says['POST /api/plugins/forms/read']; await page.getByRole('button', { name: 'Try again' }).press('Enter'); await place('Forms').waitFor(); await page.getByRole('link', { name: /Submission 1/ }).waitFor(); await close();
});

test('a session that is over leads to signing in', async () => {
  for (const [path, at, more] of [['/api/plugins/forms/read', '#/plugins/forms?stage=test', { forms }]] as const) {
    site.begin(); answers(); offer(more); site.says[`POST ${path}`] = 401; site.says['GET /api/installation'] = [{ owner: false, site: { id: site.id, name: site.name, digest: 'example' }, tool: 'pnpm wiblet', testTools: site.tools }, 200];
    const { page, look, close } = await open(at); await page.locator('.wb-empty').first().waitFor(); site.says['GET /api/installation'] = 401; await look(); await page.getByText('Your session has ended.').waitFor(); await close();
  }
});

test('at 320 pixels nothing is wider than the screen', async () => {
  answers(); offer({ forms });
  for (const [at, words] of [['#/plugins/forms?stage=test', 'Submission 1'], [`#/plugins/forms/one/question?open=${REF}1&stage=test`, 'May I']]) {
    const { page, shot, close } = await open(at, PHONE); await page.getByText(words!).first().waitFor(); await shot(`phone-${words}`);
    assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), at); await close();
  }
});
