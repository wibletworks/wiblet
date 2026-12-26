import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from './open.ts';
import { stand, type Stand } from './example-server.ts';

/** TRANSPORT DOUBLE. Forms and SEO in the Workbench of an installation, over example-server.ts with invented replies. No session, grant, release or submission here is real. */
const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');
let browser: any, site: Stand;
before(async () => { site = await stand('gallery'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); site?.stop(); });
beforeEach(() => site.begin());

const FORMS = 'a'.repeat(64), SEO = 'b'.repeat(64), REF = '00000000-0000-4000-8000-00000000000';
const forms = { revision: FORMS }, seo = { revision: SEO, installation: 'i-1', release: 't-1', fields: [{ path: '/', field: 'description' }] };
const offer = (more: object) => { site.tools = { v: 1, actor: 'u-jo', ...more }; };
const entry = { page: 'one', actions: [], read: { id: 'forms.read', version: 1, right: 'read', available: true }, tabs: ['new', 'open'], tabDetails: [{ id: 'new', label: 'New', tone: 'busy' }, { id: 'open', label: 'Open', tone: 'draft' }] };
const menu = { v: 1, status: 'ok', plugin: 'forms', title: 'Forms', icon: 'form', place: 'visitors', stage: { at: 'test', of: ['test'] }, settings: false, things: { one: 'form', many: 'Forms' },
  groups: [{ items: [{ ...entry, thing: 'enquiry', label: 'Workshop enquiry' }, { ...entry, thing: 'question', label: 'Quick question' }] }] };
const rows = (q: any, projection: string, values: object[]) => ({ v: 1, status: 'ok', stage: 'test', thing: q.thing, page: 'one', cursor: null, projection, rows: values });
const readForms = (q: any): object => q.action === 'menu' ? menu : q.action === 'records' ? rows(q, 'summary', [1, 2].map(n => ({ ref: REF + n, version: n, values: { state: 'new' } })))
  : rows(q, 'detail', [{ ref: q.ref, version: Number(q.ref.at(-1)), values: { state: 'new', message: 'May I <b>bring</b> a friend?' } }]);
const page = (path: string, label: string, findings: string[]) => ({ path, label, address: `http://127.0.0.1:4322${path}`, title: label, description: null, preferred: null, links: 1, depth: 0, listing: 'private', broken: 0, imagesWithoutAlt: 0, invalidJson: 0, outgoing: [], findings });
const none = { total: 0, paths: [] };
const pages = (body: any) => ({ status: 'ok', stage: 'test', serving: { releaseId: body.release, generation: 1 }, bundle: 'c'.repeat(64), policy: 1, receipt: body.cursor ? 'r-2' : 'r-1', next: body.cursor ? null : 'd'.repeat(64),
  counts: { pages: 2, affected: 2, findings: 2 }, pages: [body.cursor ? page('/visit', 'Visit', ['description-missing']) : page('/', 'Home', ['description-missing'])] });
const report = (body: any) => ({ status: 'ok', result: { release: body.release, stage: 'test', path: body.path, address: `http://127.0.0.1:4322${body.path}`, bundle: 'c'.repeat(64), policy: 1, title: 'Home', description: null, preferred: null, listing: 'private', sitemap: 'excluded',
  graph: { depth: 0, incoming: none, outgoing: none, broken: 0 }, sameTitle: none, sameDescription: none, structured: { scripts: 0, invalidJson: 0 }, imagesWithoutAlt: 0, actions: [] } });
const whole = (body: any) => ({ status: 'ok', receipt: 'r-9', release: body.release, bundle: 'c'.repeat(64), policy: 1, stage: 'test', next: null,
  counts: { pages: 2, affected: 1, findings: 1, high: 0, matching: 1, byIssue: { orphan: 1 }, links: 1, broken: 0, unreachable: 1 },
  rows: [{ path: '/visit', code: 'orphan', priority: 'review', reason: 'No incoming links', action: 'Link here from a relevant page that visitors can reach from Home.', field: null, depth: null, incoming: 0, outgoing: 1, occurrences: 1, preferredPath: null, duplicatePath: null, linkPositions: [], imagePositions: [] }] });
function answers() {
  site.on['/api/plugins/forms/read'] = readForms;
  site.on['/api/release/seo-pages'] = pages; site.on['/api/seo/audit'] = report; site.on['/api/seo/site-audit'] = whole;
  site.on['/api/seo/inspect'] = body => ({ status: 'ok', result: { field: body.field, mode: 'inherit', value: null, revision: '1' } });
  site.on['/api/seo/edit'] = body => ({ status: 'ok', result: { field: body.field, mode: body.mode, value: body.value, revision: '2' } });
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

test('neither is listed without an offer, and its address says so in place of another screen', async () => {
  answers(); const { page, place, errors, close } = await open('#/home'); await place('Pages').waitFor();
  assert.equal(await place('Forms').count(), 0); assert.equal(await place('SEO').count(), 0);
  for (const [at, name] of [['#/plugins/forms?stage=test', 'Forms'], ['#/seo', 'SEO']]) { await page.evaluate(`location.hash = '${at}'`); await page.getByText(`${name} isn’t available to you now.`).waitFor(); }
  assert.equal(sent('/api/plugins/forms/read').length + sent('/api/release/seo-pages').length, 0, 'nothing was asked for'); assert.deepEqual(errors, []); await close();
});

test('an offer for somebody else is no offer', async () => {
  answers(); site.tools = { v: 1, actor: 'u-kit', forms, seo }; const { place, close } = await open('#/home'); await place('Pages').waitFor();
  assert.equal(await place('Forms').count(), 0); assert.equal(await place('SEO').count(), 0); await close();
});

test('Forms opens from the sidebar by keyboard, for someone who owns nothing, and its message is only ever text', async () => {
  answers(); offer({ forms }); const { page, place, errors, shot, close } = await open('#/home');
  await place('Forms').press('Enter'); await page.getByRole('link', { name: 'Quick question' }).waitFor(); await page.getByRole('link', { name: /Submission 1/ }).waitFor(); assert.equal(await place('Forms').getAttribute('aria-current'), 'page'); await shot('forms');
  assert.equal(await place('SEO').count(), 0);
  // Forms starts on this form already, so its first list looks the same as the one that replaces it. A key on that one would be lost with it.
  const start = await page.getByRole('link', { name: /Submission 2/ }).elementHandle();
  await page.getByRole('link', { name: 'Quick question' }).press('Enter'); await start.waitForElementState('hidden');
  await page.getByRole('heading', { level: 1, name: 'Quick question' }).waitFor(); assert.equal(await page.evaluate('location.hash'), '#/plugins/forms/one/question?stage=test');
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

test('SEO opens from the sidebar, only what may be written has an editor, and a save says what it did', async () => {
  answers(); offer({ seo }); const { page, place, errors, shot, close } = await open('#/home');
  await place('SEO').press('Enter'); await page.getByRole('heading', { level: 1, name: 'Page checks' }).waitFor(); await shot('seo');
  assert.deepEqual(sent('/api/release/seo-pages')[0]!.body, { installation: 'i-1', site: site.id, workspace: 'main', stage: 'test', destination: 'test', release: 't-1', limit: 20, cursor: null });
  await page.getByRole('button', { name: 'Review title' }).press('Enter'); await page.getByText('Draft title').waitFor(); assert.equal(await page.getByRole('button', { name: 'Save draft' }).count(), 0);
  await page.getByRole('button', { name: 'Review description' }).press('Enter'); await page.getByRole('region', { name: 'Page details' }).getByLabel('Source').selectOption('override'); await page.getByLabel('Search description').fill('Current exhibitions'); await shot('seo-edit');
  await page.getByRole('button', { name: 'Save draft' }).press('Enter'); await page.getByText(/^Draft saved/).waitFor();
  const [saved, ...more] = sent('/api/seo/edit'); assert.equal(more.length, 0); assert.equal(saved!.body.value, 'Current exhibitions'); assert.equal(saved!.body.expected, '1');
  await page.getByRole('button', { name: 'Check whole site' }).press('Enter'); await page.getByText(/^1 matching finding/).waitFor(); assert.equal(sent('/api/seo/site-audit')[0]!.body.release, 't-1'); await shot('seo-whole');
  await page.getByRole('button', { name: 'Inspect page on /visit' }).press('Enter'); await page.getByRole('region', { name: 'Page details' }).getByText('/visit').first().waitFor();
  await page.getByRole('button', { name: 'Next set' }).press('Enter'); await page.getByRole('group', { name: '/visit' }).waitFor(); await page.getByRole('button', { name: 'Back to the first set' }).press('Enter'); await page.getByRole('group', { name: '/', exact: true }).waitFor();
  assert.deepEqual(errors, []); await close();
});

test('another release takes the old report away, a lost answer doesn’t, and a refusal shows nothing', async () => {
  answers(); offer({ seo }); const { page, look, close } = await open('#/seo'); await page.getByText(/t-1/).first().waitFor();
  site.says['GET /api/installation'] = 500; await look(); await page.waitForTimeout(300); await page.getByText(/t-1/).first().waitFor(); delete site.says['GET /api/installation'];
  offer({ seo: { ...seo, revision: 'f'.repeat(64), release: 't-2' } }); await look(); await page.getByText(/t-2/).first().waitFor(); assert.equal(await page.getByText(/t-1/).count(), 0);
  site.says['POST /api/seo/audit'] = 403; await page.getByRole('button', { name: 'Review title' }).press('Enter'); await page.getByText('The page checks aren’t available.').waitFor(); assert.equal(await page.getByText(/t-2/).count(), 0);
  delete site.says['POST /api/seo/audit']; await page.getByRole('button', { name: 'Try again' }).press('Enter'); await page.getByText(/t-2/).first().waitFor(); await close();
});

test('a session that is over leads to signing in, from either', async () => {
  for (const [path, at, more] of [['/api/plugins/forms/read', '#/plugins/forms?stage=test', { forms }], ['/api/release/seo-pages', '#/seo', { seo }]] as const) {
    site.begin(); answers(); offer(more); site.says[`POST ${path}`] = 401; site.says['GET /api/installation'] = [{ owner: false, site: { id: site.id, name: site.name, digest: 'example' }, tool: 'pnpm wiblet', testTools: site.tools }, 200];
    const { page, look, close } = await open(at); await page.locator('.wb-empty').first().waitFor(); site.says['GET /api/installation'] = 401; await look(); await page.getByText('Your session has ended.').waitFor(); await close();
  }
});

test('at 320 pixels nothing is wider than the screen', async () => {
  answers(); offer({ forms, seo });
  for (const [at, words] of [['#/plugins/forms?stage=test', 'Submission 1'], [`#/plugins/forms/one/question?open=${REF}1&stage=test`, 'May I'], ['#/seo', 'Page checks']]) {
    const { page, shot, close } = await open(at, PHONE); await page.getByText(words!).first().waitFor(); await shot(`phone-${words}`);
    assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), at); await close();
  }
});
