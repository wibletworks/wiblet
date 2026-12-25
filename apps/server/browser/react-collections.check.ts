import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { importSite } from '../src/import.ts';
import { newClaimCode } from '../src/installation.ts';
import { bare, run, stopDatabase } from '../test/installation-kit.ts';
import { remove } from '../test/parts-project.ts';
import { reactSite } from '../test/react-project.ts';

const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw new Error('Set WIBLET_PLAYWRIGHT to a folder with playwright in its node_modules.');
const { chromium } = createRequire(join(from, 'package.json'))('playwright');

test('an owner makes a collection with the words and picture its React page asks for', async t => {
  const at = reactSite([['about, home,', "about, home, entryPages('/work', Work, { of: works }),"]], `
const works = collection('work');
function Work({ entry }: { entry: CollectionEntry }) {
  return <article><h1>{entry.title}</h1><p>{entry.text('client')}</p>{entry.picture('front')}</article>;
}`);
  t.after(() => remove(at));
  const state = await bare();
  const on = await run(state, fileURLToPath(new URL('../../admin/connected/installed.tsx', import.meta.url)));
  t.after(async () => { await on.stop(); stopDatabase(); });
  const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic words for ada' };
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  await importSite(state.database, at);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.goto(on.origin + '/workbench/');
  await page.getByLabel('Email').fill(ada.email);
  await page.getByLabel('Password').fill(ada.password);
  await press('Sign in');
  for (const name of ['Settings', 'Collections and fields']) {
    await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name, exact: true }).click();
  }
  await press('Make works');
  const dialog = page.getByRole('dialog');
  await dialog.getByText('A picture', { exact: true }).waitFor();
  await press('Make the collection');
  const heading = page.getByRole('heading', { name: 'Works', level: 1 });
  await heading.waitFor();
  await page.reload();
  await heading.waitFor();
  for (const field of ['Client', 'Front']) await page.locator('.wb-rows').getByText(field, { exact: true }).waitFor();
});
