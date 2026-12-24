import { test } from 'node:test';
import assert from 'node:assert/strict';
import { served } from '../example/fixture.ts';
import { moved } from './still.ts';
import { example, justThis, open, other, says, shot, state, unfold, visit } from './open.ts';

const opens = (page: any) => page.getByRole('textbox', { name: 'Opens', exact: true });
const button = (page: any, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const status = (page: any, text: string) => page.getByRole('heading', { level: 2, name: text }).waitFor();
const be = async (page: any, name: string) => { await example('example/actor', { name }); await page.reload(); };
/** Correct the date, send only that, and end on the fixed copy as Kit. */
async function toCopy(page: any) {
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await state(page, 'Saved');
  await justThis(page, 'Opens');
  await button(page, 'Send 1 change for approval').click();
  await status(page, 'Waiting for approval');
  await be(page, 'Kit');
  await status(page, 'Waiting for approval');
}

test('correct only the date, have it approved and publish it to the test site', async () => {
  const { page, frame, errors, close } = await open();
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
  await state(page, 'Saved');
  await justThis(page, 'Opens');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  await page.getByRole('region', { name: 'Tides' }).getByText('1 of 3 changes go out').waitFor();
  await page.getByText('Left out: Cover image by Tom and Description by Ana.').waitFor(); // Without opening anything.
  await unfold(page);
  assert.equal(await page.getByRole('checkbox', { name: 'Opens' }).isChecked(), true);
  assert.equal(await page.getByRole('checkbox', { name: 'Cover image' }).isChecked(), false);
  assert.match(await page.getByRole('main').innerText(), /Everything else stays in the draft\./);
  await shot(page, 'review');
  await button(page, 'Send 1 change for approval').click();
  await status(page, 'Waiting for approval');
  assert.equal(await button(page, /^Approve/).count(), 0, 'an editor isn’t offered approval');
  await page.getByText('A reviewer needs to approve this.').waitFor();
  assert.match(await visit('/exhibitions/tides'), /5 February/);

  await be(page, 'Kit');
  await frame.getByText('12 February').waitFor();
  assert.match(await frame.locator('.text').innerText(), /one for each day/, 'the fixed copy keeps the served description');
  const part = (name: string) => page.getByRole('region', { name, exact: true }).innerText();
  assert.match(await part('What goes out'), /Fri 5 Feb 2027\s+Fri 12 Feb 2027/); assert.match(await part('Left out'), /2 other draft changes are left out/);
  assert.match(await part('Exact copy'), /Review rules p1/, 'an approval covers the rules, so they are shown');
  await shot(page, 'copy');
  await button(page, 'Approve this copy for Test site').press('Enter');
  await status(page, 'Approved, not published');
  assert.match(await visit('/exhibitions/tides'), /5 February/, 'approval publishes nothing');
  await button(page, 'Publish to Test site').press('Enter');
  await status(page, 'Published and checked');
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'H2', 'focus lands on the result');
  await shot(page, 'published');

  for (const path of ['/', '/exhibitions', '/exhibitions/tides']) assert.match(await visit(path), /12 February/, path);
  const html = await visit('/exhibitions/tides');
  assert.match(html, /one for each day/);
  assert.doesNotMatch(html, /still being decided|red sea|data-wb/);
  assert.match(await visit('/exhibitions/banks'), /5 February/);
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await frame.getByText('still being decided').waitFor();
  assert.deepEqual(errors, []);
  await close();
});

test('a lost publish reply is looked up and sent once', async () => {
  const { page, close } = await open();
  await toCopy(page);
  await button(page, /^Approve/).click(); await status(page, 'Approved, not published');
  let sent = 0;
  page.on('request', (r: any) => { if (r.url().endsWith('/activate')) sent++; });
  await example('example/release-fault', { fault: 'lose-reply' });
  await button(page, 'Publish to Test site').click();
  await status(page, 'Published and checked');
  assert.equal(sent, 1);
  await close();
});

test('an unknown outcome survives a reload and is settled before anything else', async () => {
  const { page, close } = await open();
  await toCopy(page);
  await button(page, /^Approve/).click(); await status(page, 'Approved, not published');
  await example('example/release-fault', { fault: 'lose-reply' });
  await page.route('**/api/release/operation', (r: any) => r.abort());
  await button(page, 'Publish to Test site').click();
  await status(page, 'Don’t know if it was published');
  assert.equal(await button(page, /^Publish/).count(), 0);
  await shot(page, 'unknown');
  await page.reload();
  await status(page, 'Don’t know if it was published');
  await page.unroute('**/api/release/operation');
  await button(page, 'Find out').click();
  await status(page, 'Published and checked');
  await close();
});

test('stopping before the switch leaves the site alone and says so', async () => {
  const { page, close } = await open();
  await toCopy(page);
  await button(page, /^Approve/).click(); await status(page, 'Approved, not published');
  await example('example/release-fault', { fault: 'stop-before-switch' });
  await button(page, 'Publish to Test site').click();
  await page.getByRole('alert').getByText(/wasn’t published/).waitFor();
  assert.match(await visit('/exhibitions/tides'), /5 February/);
  await button(page, 'Publish to Test site').waitFor();
  await close();
});

test('a page that didn’t change is named, and checking again is the only offer', async () => {
  const { page, close } = await open();
  await toCopy(page);
  await button(page, /^Approve/).click(); await status(page, 'Approved, not published');
  await example('example/stuck', { path: '/exhibitions' });
  await button(page, 'Publish to Test site').click();
  await status(page, 'Published, but a page doesn’t match');
  await page.getByText(/The switch did happen/).waitFor();
  await page.getByText(/^Not everything matches, /).waitFor();
  await shot(page, 'mismatch');
  assert.equal(await button(page, /^Publish/).count(), 0);
  // A server that contradicts itself must not turn this into a success.
  await page.route('**/api/release/candidate', async (r: any) => { const response = await r.fetch(), body = await response.json(); body.candidate.activation.check.state = 'matched'; await r.fulfill({ response, json: body }); });
  await page.reload();
  await status(page, 'Published, but a page doesn’t match');
  assert.equal(await page.getByText(/Published and checked|Every page matches/).count(), 0);
  await page.unroute('**/api/release/candidate');
  await example('example/stuck', {});
  await button(page, 'Check again').click();
  await status(page, 'Published and checked');
  await close();
});

for (const width of [390, 320]) test(`at ${width}px, a result that takes more words pushes no step down`, async () => {
  const { page, close } = await open({ width, height: 844 });
  await page.evaluate(() => { location.hash = '#/review/tides'; });
  await page.getByRole('checkbox', { name: 'Everything in Tides', exact: true }).waitFor(); await unfold(page); await page.getByRole('checkbox', { name: 'Description', exact: true }).check();
  await button(page, 'Send 1 change for approval').click(); await status(page, 'Waiting for approval'); await be(page, 'Kit'); await status(page, 'Waiting for approval');
  await button(page, /^Approve/).click(); await status(page, 'Approved, not published');
  const top = async () => (await page.getByRole('heading', { name: 'How far it is' }).boundingBox()).y, before = await top();
  await example('example/stuck', { path: '/exhibitions/tides' });
  await button(page, 'Publish to Test site').click(); await status(page, 'Published, but a page doesn’t match');
  await shot(page, `long-result-${width}`);
  assert.equal(await top(), before);
  await close();
});

test('a copy that changes no page offers no check that can’t achieve anything', async () => {
  const { page, close } = await open();
  await toCopy(page);
  await button(page, /^Approve/).click(); await status(page, 'Approved, not published');
  await page.route('**/api/release/candidate', async (r: any) => {
    const response = await r.fetch(), body = await response.json();
    body.candidate.pages = []; if (body.candidate.activation) body.candidate.activation.check.pages = [];
    await r.fulfill({ response, json: body });
  });
  await button(page, 'Publish to Test site').press('Enter');
  await status(page, 'Published, with no page to check');
  await shot(page, 'no-page');
  assert.equal(await button(page, /Check (again|the pages)|Checking/).count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'H2', 'the keyboard is on the result');
  await close();
});

test('a different date can go out while the draft keeps its own, and the clash is raised later', async () => {
  const { page, frame, close } = await open();
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' });
  await page.reload();
  await frame.getByText('19 February').waitFor();
  await opens(page).click();
  await justThis(page, 'Opens');
  await unfold(page);
  await other(page, 'Opens');
  await page.getByRole('textbox', { name: 'Opens to send out' }).fill('12 fe');
  assert.equal(await button(page, 'Send 1 change for approval').isDisabled(), true);
  await page.getByRole('textbox', { name: 'Opens to send out' }).fill('12 feb'); await page.keyboard.press('Enter');
  await page.getByText('The draft keeps Fri 19 Feb 2027.').waitFor();
  await shot(page, 'three-values');
  await button(page, 'Send 1 change for approval').click();
  await status(page, 'Waiting for approval');
  await be(page, 'Kit');
  await button(page, /^Approve/).click(); await button(page, 'Publish to Test site').click();
  await status(page, 'Published and checked');
  assert.match(await visit('/exhibitions/tides'), /12 February/);

  await page.getByRole('link', { name: 'Review changes' }).click();
  await unfold(page);
  await page.getByRole('checkbox', { name: 'Opens' }).check();
  await page.getByText(/Choose which one goes out/).first().waitFor();
  assert.equal(await button(page, 'Send 1 change for approval').isDisabled(), true);
  await page.getByRole('button', { name: /^Replace it with Fri 19 Feb 2027/ }).click();
  assert.equal(await button(page, 'Send 1 change for approval').isEnabled(), true);
  await close();
});

/** The review screen with nothing ticked and every change in sight. */
async function toReview(page: any) {
  await page.getByRole('link', { name: 'Review changes' }).first().click();
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  await unfold(page);
}

test('losing sight of the live site keeps what was ticked and written', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await page.getByLabel(/Note for the reviewer/).fill('Before Friday, please.');
  await page.route('**/api/served', (r: any) => r.abort());
  await page.getByText('Can’t read what is served').waitFor({ timeout: 9000 });
  assert.equal(await page.getByRole('checkbox', { name: 'Description' }).isChecked(), true);
  assert.equal(await page.getByLabel(/Note for the reviewer/).inputValue(), 'Before Friday, please.');
  await close();
});

test('a copy that may have been made is looked up after a reload, not made twice', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await page.route('**/api/release/operation', (r: any) => r.abort());
  await example('example/release-fault', { fault: 'lose-reply' });
  await button(page, 'Send 1 change for approval').click();
  await button(page, 'Find out').waitFor();
  await page.reload();
  await button(page, 'Find out').waitFor();
  assert.equal(await button(page, /^Send/).isDisabled(), true);
  await page.route('**/api/release/compare', (r: any) => r.abort());
  await page.reload();
  await page.getByText(/Couldn’t compare/).waitFor();
  await page.getByText(/may or may not have been made/).waitFor();
  await page.unroute('**/api/release/compare'); await page.unroute('**/api/release/operation');
  await button(page, 'Find out').click();
  await status(page, 'Waiting for approval');
  assert.equal((await example('api/release/candidate', { candidateId: 'c-1' })).status, 'ok');
  assert.equal((await example('api/release/candidate', { candidateId: 'c-2' })).status, 'missing');
  await toReview(page);
  await button(page, /^Send/).waitFor();
  await close();
});

test('leaving while a copy is being made doesn’t pull anyone back', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await page.route('**/api/release/freeze', async (r: any) => { const response = await r.fetch(); await new Promise(go => setTimeout(go, 800)); await r.fulfill({ response }); });
  const answered = page.waitForResponse('**/api/release/freeze');
  await button(page, 'Send 1 change for approval').click();
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await answered; await page.waitForTimeout(200);
  assert.match(page.url(), /#\/exhibitions\/tides$/);
  await toReview(page).catch(() => {}); // The copy is found and opened from here.
  await status(page, 'Waiting for approval');
  await close();
});

/** Another person takes one value live. */
async function release(value: string, n: string) {
  await example('example/actor', { name: 'Kit' }); await example('example/independent', { on: false });
  const { serving } = await example('api/release/compare', { recordId: 'tides', destinationId: 'test' });
  const made = await example('api/release/freeze', { operationId: `f${n}`, destinationId: 'test', expectedGeneration: serving.generation, note: '', changes: [{ recordId: 'tides', fieldId: 'opens', value }] });
  const { candidate } = await example('api/release/candidate', { candidateId: made.candidateId });
  const intent = { candidateId: candidate.id, digest: candidate.digest, destinationId: 'test', expectedGeneration: serving.generation, policyVersion: candidate.policyVersion };
  assert.equal((await example('api/release/approve', { ...intent, operationId: `a${n}` })).status, 'applied');
  assert.equal((await example('api/release/activate', { ...intent, operationId: `p${n}` })).status, 'applied');
  await example('example/actor', { name: 'Jo' }); await example('example/independent', { on: true });
}

test('a refusal stays readable after the comparison is refreshed', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await release('2027-02-12', '1');
  await button(page, 'Send 1 change for approval').click();
  await page.getByText(/built on t-2/).waitFor();
  await page.getByRole('alert').getByText(/now serves t-2/).waitFor();
  await close();
});

test('nothing can be sent from a comparison that couldn’t be refreshed', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await page.route('**/api/release/compare', (r: any) => r.abort());
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'closes', value: '2027-05-01' });
  await page.locator('.wb-notice').getByText(/Couldn’t compare/).waitFor({ timeout: 9000 });
  await page.locator('.wb-notice').getByText(/This list may be out of date/).waitFor();
  await shot(page, 'stale');
  assert.equal(await button(page, 'Send 1 change for approval').isDisabled(), true);
  await page.unroute('**/api/release/compare');
  await button(page, 'Compare again').click();
  await page.getByRole('checkbox', { name: 'Closes' }).waitFor();
  assert.equal(await button(page, 'Send 1 change for approval').isEnabled(), true);
  await close();
});

test('a slow comparison doesn’t replace a newer one', async () => {
  const { page, close } = await open();
  await toReview(page);
  let n = 0, read = () => {};
  const old = new Promise<void>(go => { read = go; });
  await page.route('**/api/release/compare', async (r: any) => { const slow = !n++; const response = await r.fetch(); if (slow) { read(); await new Promise(go => setTimeout(go, 6000)); } await r.fulfill({ response }).catch(() => {}); });
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'closes', value: '2027-05-01' });
  await old; // The slow answer now holds 1 May for certain.
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'closes', value: '2027-06-01' });
  await page.getByText('Tue 1 Jun 2027').waitFor({ timeout: 9000 });
  await page.waitForTimeout(6000);
  assert.equal(await page.getByText('Tue 1 Jun 2027').count(), 1);
  await close();
});

test('ticks don’t follow a draft that changed, and a vanished row leaves nothing stuck', async () => {
  const { page, close } = await open();
  await example('example/edit', { actor: 'Jo', draftId: 'tides', fieldId: 'opens', value: '2027-02-12' });
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Opens' }).check();
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' });
  await page.locator('.wb-notice').getByText(/changed in the draft after you ticked them.*Tides: Opens/).waitFor({ timeout: 9000 });
  await shot(page, 'unticked');
  assert.equal(await page.getByRole('checkbox', { name: 'Opens' }).isChecked(), false);

  await page.getByRole('checkbox', { name: 'Opens' }).check();
  await other(page, 'Opens');
  await page.getByRole('textbox', { name: 'Opens to send out' }).fill('12 fe');
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-05' });
  await page.getByRole('checkbox', { name: 'Opens' }).waitFor({ state: 'detached', timeout: 9000 });
  await page.getByRole('checkbox', { name: 'Description' }).check();
  assert.equal(await button(page, 'Send 1 change for approval').isEnabled(), true);
  await close();
});

test('buttons that disappear hand the keyboard on', async () => {
  const { page, close } = await open();
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' });
  await release('2027-02-12', '1');
  await toReview(page);
  const on = () => page.evaluate(() => { const e = document.activeElement as HTMLElement; return document.getElementById(e.getAttribute('aria-labelledby') ?? '')?.textContent ?? e.getAttribute('aria-label') ?? (e as HTMLInputElement).labels?.[0]?.textContent ?? e.tagName; });
  await page.getByRole('checkbox', { name: 'Opens' }).check();
  await other(page, 'Opens');
  assert.equal(await on(), 'Opens to send out');
  await other(page, 'Opens', 'Use the draft’s date');
  assert.equal(await on(), 'Opens');
  await page.getByRole('button', { name: /^Leave/ }).press('Space');
  assert.equal(await on(), 'Opens');
  assert.equal(await page.getByRole('checkbox', { name: 'Opens' }).isChecked(), false);
  await page.route('**/api/release/compare', (r: any) => r.abort());
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'closes', value: '2027-05-01' });
  await button(page, 'Compare again').waitFor({ timeout: 9000 });
  await page.unroute('**/api/release/compare');
  await button(page, 'Compare again').press('Enter');
  await button(page, 'Compare again').waitFor({ state: 'detached' });
  assert.equal(await on(), 'Send for approval');
  await close();
});

/** What has the keyboard, by the name a person would hear. */
const holding = (page: any) => page.evaluate(() => { const e = document.activeElement as HTMLElement; return document.getElementById(e.getAttribute('aria-labelledby') ?? '')?.textContent ?? e.getAttribute('aria-label') ?? (e as HTMLInputElement).labels?.[0]?.textContent ?? (e === document.body ? 'BODY' : e.textContent); });
/** Decides how each comparison is answered from here on, and says when one has been. */
async function comparing(page: any) {
  const how = { fail: false, denied: false, wait: 0 };
  await page.route('**/api/release/compare', async (r: any) => {
    const { fail, denied, wait } = { ...how };
    if (wait) await new Promise(go => setTimeout(go, wait));
    if (fail) return r.abort().catch(() => {});
    return (denied ? r.fulfill({ contentType: 'application/json', body: 'null' }) : r.continue()).catch(() => {});
  });
  /** Press, wait for the answer, and give the screen a moment to do the wrong thing. */
  const press = async (name: string, meanwhile?: () => Promise<void>) => {
    const answered = Promise.race([page.waitForEvent('requestfailed', { predicate: (r: any) => r.url().endsWith('/compare') }), page.waitForResponse('**/api/release/compare')]);
    await button(page, name).press('Enter');
    await meanwhile?.();
    await answered; await page.waitForTimeout(150);
  };
  return { how, press };
}
const elsewhere = (value: string) => example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'closes', value });

test('Compare again keeps the keyboard until it works, and never takes it from someone who moved on', async () => {
  const { page, close } = await open();
  await toReview(page);
  const { how, press } = await comparing(page);
  how.fail = true;
  await elsewhere('2027-05-01');
  await button(page, 'Compare again').waitFor({ timeout: 9000 });
  await press('Compare again');
  assert.equal(await holding(page), 'Compare again', 'failed again');
  how.wait = 700;
  await press('Compare again');
  assert.equal(await holding(page), 'Compare again', 'failed again, slowly');
  const note = page.getByLabel(/Note for the reviewer/);
  await press('Compare again', () => note.focus());
  assert.match(await holding(page), /^Note for the reviewer/, 'failed after they moved on');
  how.fail = false;
  await press('Compare again', async () => { await note.focus(); await page.keyboard.type('Before'); });
  await button(page, 'Compare again').waitFor({ state: 'detached' });
  await page.keyboard.type(' Friday');
  assert.equal(await note.inputValue(), 'Before Friday', 'worked after they moved on');

  how.fail = true; how.wait = 0;
  await elsewhere('2027-05-02');
  await button(page, 'Compare again').waitFor({ timeout: 9000 });
  how.fail = false; how.wait = 700;
  await press('Compare again');
  await button(page, 'Compare again').waitFor({ state: 'detached' });
  assert.equal(await holding(page), 'Send for approval', 'worked, slowly');
  await close();
});

test('every repeated comparison says it is trying and then gives a new answer', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByLabel(/Note for the reviewer/).fill('Kept');
  const { how, press } = await comparing(page);
  how.fail = true;
  await elsewhere('2027-05-01');
  const region = (role: string) => page.getByRole(role).filter({ hasText: /compare|Comparing/ });
  /** What the live region says over time. A region replaced or left unchanged would tell a screen reader nothing new. */
  const listen = async (role: string) => {
    await region(role).evaluate((e: any) => { e.said = []; new MutationObserver(() => e.said.push(e.querySelector('p')?.innerText ?? e.innerText)).observe(e, { childList: true, characterData: true, subtree: true }); });
    return () => region(role).evaluate((e: any) => e.said.splice(0) as string[]);
  };
  await button(page, 'Compare again').waitFor({ timeout: 9000 });
  let said = await listen('alert');
  how.wait = 300;
  for (const again of [/tried again and got no answer/, /tried again 2 times and got no answer/, /tried again 3 times and got no answer/]) {
    await press('Compare again');
    const now = await said();
    assert.match(now[0] ?? '', /Comparing again/); assert.match(now.at(-1) ?? '', again);
    assert.match(now.at(-1)!, /may be out of date/);
    assert.equal(await holding(page), 'Compare again');
  }
  await shot(page, 'tried-again');
  assert.equal(await button(page, /^Send/).getAttribute('aria-disabled'), 'true');
  // A refresh nobody asked for isn’t counted as theirs.
  how.wait = 0;
  const failed = page.waitForEvent('requestfailed', { predicate: (r: any) => r.url().endsWith('/compare'), timeout: 9000 });
  await elsewhere('2027-05-02'); await failed; await page.waitForTimeout(150);
  assert.deepEqual(await said(), []);

  how.fail = false; how.denied = true;
  await press('Compare again');
  await page.getByText('You can’t compare with this destination.').waitFor();
  assert.doesNotMatch(await region('status').innerText(), /tried again/, 'a different answer starts its own count');
  said = await listen('status');
  how.wait = 300;
  await press('Try again');
  const now = await said();
  assert.match(now[0] ?? '', /Comparing again/); assert.match(now.at(-1) ?? '', /tried again and you still can’t/);
  how.denied = false;
  await press('Try again');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  assert.equal(await page.getByLabel(/Note for the reviewer/).inputValue(), 'Kept');
  how.fail = true; how.wait = 0;
  await elsewhere('2027-05-03');
  await button(page, 'Compare again').waitFor({ timeout: 9000 });
  assert.doesNotMatch(await region('alert').innerText(), /tried again/, 'and so does a new failure');
  await close();
});

test('regaining access keeps only the draft-change notices that still apply', async () => {
  const { page, close } = await open();
  await example('example/edit', { actor: 'Jo', draftId: 'tides', fieldId: 'opens', value: '2027-02-12' });
  await page.evaluate(() => { location.hash = '#/review/tides/opens'; });
  const box = (name: string) => page.getByRole('checkbox', { name });
  const notice = page.locator('.wb-notice').filter({ hasText: 'after you ticked' });
  await unfold(page);
  await box('Opens').waitFor({ timeout: 9000 });
  assert.equal(await box('Opens').isChecked(), true);
  await box('Description').check();
  await page.getByLabel(/Note for the reviewer/).fill('Kept');
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' });
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'summary', value: 'Forty drawings.' });
  await notice.getByText(/Tides: Opens/).waitFor({ timeout: 9000 });
  await notice.getByText(/Tides: Description/).waitFor({ timeout: 9000 });

  const { how, press } = await comparing(page);
  how.denied = true;
  await elsewhere('2027-05-01');
  await button(page, 'Try again').waitFor({ timeout: 9000 });
  assert.doesNotMatch(await page.getByRole('main').innerText(), /Tides|Opens|Description|2027/, 'nothing of the list is left');
  // While they are out, the description goes back to what is served. There is nothing left to look at or tick.
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'summary', value: served.tides!.summary });
  how.denied = false;
  await press('Try again');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  assert.match(await notice.innerText(), /Tides: Opens/, 'still not dealt with');
  assert.doesNotMatch(await notice.innerText(), /Description/, 'no longer different');
  assert.equal(await box('Opens').isChecked(), false, 'a change they were told about isn’t ticked for them');
  assert.equal(await page.getByLabel(/Note for the reviewer/).inputValue(), 'Kept');
  assert.equal(await holding(page), 'Choose what goes in');
  await box('Opens').check();
  assert.equal(await notice.count(), 0);
  await close();
});

test('nothing is ticked for anyone after access was lost, so no unseen value can go out', async () => {
  const { page, close } = await open();
  await example('example/edit', { actor: 'Jo', draftId: 'tides', fieldId: 'opens', value: '2027-02-12' });
  const { how, press } = await comparing(page);
  how.denied = true;
  await page.evaluate(() => { location.hash = '#/review/tides/opens'; });
  await button(page, 'Try again').waitFor({ timeout: 9000 });
  how.denied = false;
  await press('Try again');
  const box = page.getByRole('checkbox', { name: 'Opens' });
  await unfold(page); await box.waitFor();
  assert.equal(await box.isChecked(), true, 'the first list ever shown still starts from what they came to send');
  how.denied = true;
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' });
  await button(page, 'Try again').waitFor({ timeout: 9000 });
  how.denied = false;
  await press('Try again');
  await box.waitFor();
  assert.equal(await box.isChecked(), false);
  await page.getByRole('region', { name: 'Tides' }).getByText(/, staying in the draft$/).waitFor();
  await button(page, /^Send 0 changes/).waitFor();
  await close();
});

/**
 * Send Description, hold the reply after the server has acted, and end access to the comparison meanwhile.
 * `reply` lets it through; `sent` counts what left the browser.
 */
async function lostWhileSending(page: any) {
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await page.getByLabel(/Note for the reviewer/).fill('Kept');
  const access = await comparing(page);
  let sent = 0, reply = (_: 'answer' | 'nothing') => {};
  const held = new Promise<'answer' | 'nothing'>(go => { reply = go; });
  let acted = () => {};
  const arrived = new Promise<void>(go => { acted = go; });
  await page.route('**/api/release/freeze', async (r: any) => {
    sent++;
    const response = await r.fetch(); acted();
    await (await held === 'answer' ? r.fulfill({ response }) : r.abort()).catch(() => {});
  });
  await button(page, /^Send 1 change/).press('Enter');
  await arrived;
  await endAccess(page, access.how);
  return { ...access, sent: () => sent, reply };
}
/** The next look at the draft finds a change, and the comparison that follows is refused. */
async function endAccess(page: any, how: { denied: boolean }) {
  how.denied = true;
  await elsewhere(`2027-05-${String(++day).padStart(2, '0')}`);
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await button(page, 'Try again').waitFor();
}
let day = 0;
const main = (page: any) => page.getByRole('main').innerText();
const nothingShown = async (page: any) => assert.doesNotMatch(await main(page), /Tides|Description|Forty|2027|Which order|serves|t-1/, 'nothing of the comparison');

test('a copy made as access ended: the reply arrives after access is back', async () => {
  const { page, close } = await open();
  const { how, press, sent, reply } = await lostWhileSending(page);
  how.denied = false;
  await press('Try again');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0, 'no selection comes back');
  assert.equal(await page.getByRole('checkbox', { name: 'Description' }).isDisabled(), true);
  await button(page, /^Making a fixed copy/).press('Enter');
  await page.waitForTimeout(100);
  assert.equal(sent(), 1);
  reply('answer');
  await status(page, 'Waiting for approval');
  assert.equal(sent(), 1);
  assert.equal((await example('api/release/candidate', { candidateId: 'c-2' })).status, 'missing');
  await close();
});

test('a copy whose reply is lost as access ended stays an open question until it is answered', async () => {
  const { page, close } = await open();
  await page.route('**/api/release/operation', (r: any) => r.abort());
  const { how, press, sent, reply } = await lostWhileSending(page);
  reply('nothing');
  await button(page, 'Find out').waitFor();
  await nothingShown(page);
  how.denied = false;
  await press('Try again');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  await page.getByText(/may or may not have been made/).waitFor();
  assert.equal(await button(page, /^Send/).isDisabled(), true, 'no second copy is offered');
  await endAccess(page, how);
  await page.reload();
  await button(page, 'Find out').waitFor();
  await page.unroute('**/api/release/operation');
  await button(page, 'Find out').click();
  await status(page, 'Waiting for approval');
  assert.equal(sent(), 1);
  assert.equal((await example('api/release/candidate', { candidateId: 'c-2' })).status, 'missing');
  await close();
});

test('a copy refused as access ended says it wasn’t made, without the server’s reason', async () => {
  const { page, close } = await open();
  await toReview(page);
  await example('example/thread', { id: 'q9', recordId: 'tides', fieldId: 'summary', message: 'Which order do they hang in?' });
  const { how, press, sent, reply } = await lostWhileSending(page);
  reply('answer');
  await page.getByText(/The copy wasn’t made/).waitFor();
  await page.waitForTimeout(150);
  await nothingShown(page);
  how.denied = false;
  await press('Try again');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  assert.doesNotMatch(await main(page), /Which order/, 'nor does it come back');
  assert.match(await main(page), /The copy wasn’t made/);
  assert.equal(await page.getByLabel(/Note for the reviewer/).inputValue(), 'Kept');
  assert.equal(sent(), 1);
  await close();
});

test('a refusal that arrives after access is back doesn’t bring the server’s old reason with it', async () => {
  const { page, close } = await open();
  await toReview(page);
  await example('example/thread', { id: 'q9', recordId: 'tides', fieldId: 'summary', message: 'Which order do they hang in?' });
  const { how, press, sent, reply } = await lostWhileSending(page);
  how.denied = false;
  await press('Try again');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  reply('answer');
  await page.getByText(/The copy wasn’t made/).waitFor();
  assert.doesNotMatch(await main(page), /Which order/);
  assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0);
  assert.equal(sent(), 1);
  await close();
});

test('a refusal already on screen goes when access does', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await example('example/thread', { id: 'q9', recordId: 'tides', fieldId: 'summary', message: 'Which order do they hang in?' });
  await button(page, /^Send 1 change/).click();
  await page.locator('.wb-notice').getByText(/Which order/).waitFor();
  const { how, press } = await comparing(page);
  await endAccess(page, how);
  await nothingShown(page);
  how.denied = false;
  await press('Try again');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  assert.doesNotMatch(await main(page), /Which order/);
  await close();
});

test('a copy made as access ended: the reply arrives while access is gone', async () => {
  const { page, close } = await open();
  const { sent, reply } = await lostWhileSending(page);
  await nothingShown(page);
  assert.match(await main(page), /copy was being made when access ended/, 'an open request is not hidden');
  await page.route('**/api/release/candidate', (r: any) => r.fulfill({ contentType: 'application/json', body: '{"status":"denied"}' }));
  reply('answer');
  await status(page, 'No access');
  await nothingShown(page);
  assert.equal(sent(), 1);
  await close();
});

test('being told sending isn’t allowed checks at once whether the list still is', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  const { how } = await comparing(page);
  await page.route('**/api/release/freeze', (r: any) => r.fulfill({ contentType: 'application/json', body: '{"status":"denied"}' }));
  await button(page, /^Send 1 change/).click();
  await page.getByText(/don’t have permission to prepare/).waitFor();
  await page.waitForTimeout(150);
  assert.equal(await page.getByRole('checkbox', { name: 'Description' }).isChecked(), true, 'still allowed to look');
  how.denied = true;
  await button(page, /^Send 1 change/).click();
  await button(page, 'Try again').waitFor();
  await nothingShown(page);
  assert.match(await main(page), /don’t have permission to prepare/);
  await close();
});

test('after a refusal nothing more is sent until the list has been read again', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  const { how } = await comparing(page);
  let sent = 0, go = () => {};
  const held = new Promise<void>(done => { go = done; });
  await page.route('**/api/release/freeze', (r: any) => { sent++; return r.fulfill({ contentType: 'application/json', body: '{"status":"denied"}' }); });
  await page.route('**/api/release/compare', async (r: any) => { await held; await r.fallback(); });
  how.denied = true;
  await button(page, /^Send 1 change/).press('Enter');
  await page.getByText(/don’t have permission to prepare/).waitFor();
  await button(page, /^Send 1 change/).press('Enter');
  await page.waitForTimeout(150);
  assert.equal(sent, 1, 'the old list can’t be sent');
  assert.match(await main(page), /Reading the list again/);
  go();
  await button(page, 'Try again').waitFor();
  await nothingShown(page);
  how.denied = false;
  await button(page, 'Try again').click();
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await button(page, /^Send 1 change/).click();
  await page.waitForTimeout(150);
  assert.equal(sent, 2, 'and sending works again after a fresh list');
  await close();
});

test('after a lookup shows no copy was made nothing is sent until the list has been read again', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  let sent = 0, go = () => {};
  const held = new Promise<void>(done => { go = done; });
  await page.route('**/api/release/freeze', (r: any) => { sent++; return r.abort(); });
  await page.route('**/api/release/compare', async (r: any) => { await held; await r.fallback(); });
  await button(page, /^Send 1 change/).press('Enter');
  await page.getByText(/The copy wasn’t made/).waitFor();
  await button(page, /^Send 1 change/).press('Enter');
  await page.waitForTimeout(150);
  assert.equal(sent, 1);
  go();
  await page.getByText(/This makes a fixed copy built on/).waitFor();
  await button(page, /^Send 1 change/).press('Enter');
  await page.waitForTimeout(150);
  assert.equal(sent, 2, 'a person may choose to send again');
  await close();
});

/** Every comparison waits for the test. What a real answer says is fixed when it was asked for, so a late one is old. */
async function asking(page: any) {
  const asks: ((how: 'ok' | 'denied' | 'fail') => Promise<void>)[] = [];
  await page.route('**/api/release/compare', async (r: any) => {
    const response = await r.fetch();
    asks.push(async how => {
      await (how === 'ok' ? r.fulfill({ response }) : how === 'denied' ? r.fulfill({ contentType: 'application/json', body: 'null' }) : r.abort());
      await page.waitForTimeout(150);
    });
  });
  const until = async (n: number) => { for (let i = 0; asks.length < n && i < 60; i++) await page.waitForTimeout(100); assert.equal(asks.length, n, 'comparisons asked for'); };
  return { asks, until };
}
const list = (page: any) => page.getByRole('heading', { name: 'Choose what goes in' });
/** Count copies asked for; answer each with what the server would say to someone not allowed. */
async function refusing(page: any) {
  const sent = { n: 0 };
  await page.route('**/api/release/freeze', (r: any) => { sent.n++; return r.fulfill({ contentType: 'application/json', body: '{"status":"denied"}' }); });
  return sent;
}
const draftMoves = async (page: any) => { await elsewhere(`2027-05-${String(++day).padStart(2, '0')}`); await page.evaluate(() => dispatchEvent(new Event('focus'))); };

test('no access stays no access when the next try gets no answer', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  const { how, press } = await comparing(page);
  await endAccess(page, how);
  how.denied = false; how.fail = true;
  how.wait = 400;
  await press('Try again', async () => { await page.getByText(/You can’t compare with this destination\. Comparing again/).waitFor(); });
  how.wait = 0;
  const first = await main(page);
  assert.match(first, /You can’t compare with this destination/);
  assert.match(first, /got no answer/, 'and it doesn’t claim to have been refused again');
  await nothingShown(page);
  await press('Try again');
  assert.match(await main(page), /You can’t compare with this destination/);
  assert.notEqual(await main(page), first, 'each try answers in new words');
  how.fail = false;
  await press('Try again');
  await list(page).waitFor();
  assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0);
  assert.doesNotMatch(await main(page), /You can’t compare/);
  await close();
});

test('a denial counts although a later comparison has not answered, and only a fresh answer ends it', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  const { asks, until } = await asking(page);
  await draftMoves(page); await until(1);
  await draftMoves(page); await until(2);
  await asks[0]!('denied');
  await nothingShown(page);
  assert.match(await main(page), /You can’t compare with this destination/);
  await asks[1]!('ok');
  await nothingShown(page);
  await until(3);
  await asks[2]!('ok');
  await list(page).waitFor();
  assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0);
  await close();
});

test('a comparison overtaken by a later answer changes nothing, whatever it says', async () => {
  const { page, close } = await open();
  await toReview(page);
  const { asks, until } = await asking(page);
  await draftMoves(page); await until(1);
  await draftMoves(page); await until(2);
  await asks[1]!('ok');
  await page.getByRole('checkbox', { name: 'Description' }).check();
  const before = await main(page);
  await asks[0]!('denied');
  assert.equal(await main(page), before);
  assert.equal(await page.getByRole('checkbox', { name: 'Description' }).isChecked(), true);
  await close();
});

test('nothing is sent while a comparison is out, even one nobody asked for', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  const sent = await refusing(page);
  const { asks, until } = await asking(page);
  await draftMoves(page); await until(1);
  await button(page, /^Send 1 change/).press('Enter');
  await page.waitForTimeout(150);
  assert.equal(sent.n, 0);
  assert.match(await main(page), /Reading the list again/);
  await asks[0]!('ok');
  assert.equal(await page.getByRole('checkbox', { name: 'Description' }).isChecked(), true);
  await button(page, /^Send 1 change/).press('Enter');
  await until(2);
  assert.equal(sent.n, 1);
  await close();
});

test('a first comparison that never answers can be asked for again', async () => {
  const { page, close } = await open();
  const { asks, until } = await asking(page);
  await page.goto(page.url().replace(/#.*/, '#/review/tides'));
  await until(1);
  await button(page, 'Try again').press('Enter'); await until(2);
  assert.equal(await holding(page), 'Try again');
  const once = await page.getByRole('main').getByRole('status').innerText();
  await button(page, 'Try again').press('Enter'); await until(3);
  assert.notEqual(await page.getByRole('main').getByRole('status').innerText(), once, 'a second press says something new');
  await asks[0]!('ok');
  assert.equal(await list(page).count(), 0, 'an overtaken answer isn’t shown');
  await asks[2]!('ok');
  await list(page).waitFor();
  await asks[1]!('fail');
  assert.equal(await list(page).count(), 1);
  assert.doesNotMatch(await main(page), /Couldn’t compare/);
  await close();
});

test('a list that never comes back after a refusal can be asked for again, and only the list', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await page.getByLabel(/Note for the reviewer/).fill('Kept');
  const sent = await refusing(page);
  const { asks, until } = await asking(page);
  await button(page, /^Send 1 change/).press('Enter'); await until(1);
  await button(page, 'Compare again').press('Enter'); await until(2);
  assert.equal(await holding(page), 'Compare again');
  await button(page, /^Send 1 change/).press('Enter');
  await asks[0]!('ok');
  await button(page, /^Send 1 change/).press('Enter');
  await page.waitForTimeout(150);
  assert.equal(sent.n, 1, 'neither the retry nor an overtaken answer lets anything out');
  await button(page, 'Compare again').press('Enter'); await until(3);
  await asks[2]!('ok');
  assert.equal(await holding(page), 'Send for approval', 'the keyboard goes where the button led');
  assert.equal(await button(page, 'Compare again').count(), 0);
  assert.equal(await page.getByRole('checkbox', { name: 'Description' }).isChecked(), true);
  assert.equal(await page.getByLabel(/Note for the reviewer/).inputValue(), 'Kept');
  await button(page, /^Send 1 change/).press('Enter'); await until(4);
  assert.equal(sent.n, 2, 'a person may send from the fresh list');
  await close();
});

test('retrying a hung comparison leaves an open question open', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  let sent = 0;
  await page.route('**/api/release/freeze', async (r: any) => { sent++; await r.fetch(); await r.abort(); });
  await page.route('**/api/release/operation', (r: any) => r.abort());
  await button(page, /^Send 1 change/).press('Enter');
  await button(page, 'Find out').waitFor();
  const { asks, until } = await asking(page);
  await draftMoves(page); await until(1);
  await button(page, 'Compare again').press('Enter'); await until(2);
  await asks[0]!('denied');
  await nothingShown(page);
  await button(page, 'Find out').waitFor();
  await asks[1]!('fail');
  assert.match(await main(page), /You can’t compare with this destination[\s\S]*may or may not have been made/);
  await page.unroute('**/api/release/operation');
  await button(page, 'Find out').click();
  await status(page, 'Waiting for approval');
  assert.equal(sent, 1);
  await close();
});

/** On a copy that couldn’t be opened, with every further read waiting for the test. Two presses of Look again are out. */
async function lookingTwice(page: any) {
  await toCopy(page);
  await page.route('**/api/release/candidate', (r: any) => r.abort());
  await page.reload();
  await status(page, 'Can’t open this copy');
  await page.unroute('**/api/release/candidate');
  const asks: ((how: 'ok' | 'denied' | 'fail') => Promise<void>)[] = [];
  await page.route('**/api/release/candidate', async (r: any) => {
    const response = await r.fetch();
    asks.push(async how => {
      await (how === 'ok' ? r.fulfill({ response }) : how === 'denied' ? r.fulfill({ contentType: 'application/json', body: '{"status":"denied"}' }) : r.abort());
      await page.waitForTimeout(150);
    });
  });
  const until = async (n: number) => { for (let i = 0; asks.length < n && i < 60; i++) await page.waitForTimeout(100); assert.equal(asks.length, n); };
  await button(page, 'Look again').click(); await until(1);
  await button(page, 'Look again').click(); await until(2);
  return { asks, until };
}
const noCopy = async (page: any) => { assert.match(await main(page), /No access/); assert.doesNotMatch(await main(page), /Tides|12 Feb|Approve|Fingerprint/); };

test('no access to a copy stays no access when a later read gets no answer', async () => {
  const { page, close } = await open();
  const { asks } = await lookingTwice(page);
  await asks[0]!('denied');
  await noCopy(page);
  await asks[1]!('fail');
  await noCopy(page);
  await page.unroute('**/api/release/candidate');
  await page.reload();
  await status(page, 'Waiting for approval');
  await close();
});

test('a copy asked for before access was refused isn’t shown until it is asked for afresh', async () => {
  const { page, close } = await open();
  const { asks, until } = await lookingTwice(page);
  await asks[0]!('denied');
  await asks[1]!('ok');
  await noCopy(page);
  await until(3);
  await asks[2]!('ok');
  await status(page, 'Waiting for approval');
  await button(page, /^Approve/).waitFor();
  await close();
});

test('Send stays where it is when a comparison starts, is retried and ends', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  const { asks, until } = await asking(page);
  const top = async () => (await button(page, /^Send 1 change/).boundingBox()).y;
  // Ana’s first change adds a row above. After that only the comparison itself can move anything.
  await draftMoves(page); await until(1); await asks[0]!('ok');
  const before = await top();
  await draftMoves(page); await until(2);
  await button(page, 'Compare again').waitFor();
  assert.equal(await top(), before, 'a click meant for Compare again must not find Send there a moment later');
  await button(page, 'Compare again').press('Enter'); await until(3);
  assert.equal(await top(), before);
  await asks[2]!('ok');
  assert.equal(await top(), before);
  await close();
});

test('an open question on a copy can be followed up once access is back, without a reload', async () => {
  const { page, close } = await open();
  await toCopy(page);
  let sent = 0;
  await page.route('**/api/release/approve', async (r: any) => { sent++; await r.fetch(); await r.abort(); });
  await page.route('**/api/release/operation', (r: any) => r.abort());
  await button(page, /^Approve/).click();
  await status(page, 'Don’t know if it was approved');
  await page.route('**/api/release/candidate', (r: any) => r.fulfill({ contentType: 'application/json', body: '{"status":"denied"}' }));
  await page.reload();
  await status(page, 'No access');
  await page.getByText(/may or may not have happened/).waitFor();
  await button(page, 'Look again').click();
  await page.waitForTimeout(150);
  await status(page, 'No access');
  await page.unroute('**/api/release/candidate'); await page.unroute('**/api/release/operation');
  await button(page, 'Look again').click();
  await status(page, 'Approved, not published');
  assert.equal(sent, 1);
  await close();
});

test('Look again keeps the keyboard until the copy opens, then moves to its heading unless they left', async () => {
  const { page, close } = await open();
  await toCopy(page);
  for (const [answer, before] of [['denied', 'No access'], ['fail', 'Can’t open this copy']] as const) {
    for (const leaves of [false, true]) {
      await page.route('**/api/release/candidate', (r: any) => answer === 'fail' ? r.abort() : r.fulfill({ contentType: 'application/json', body: '{"status":"denied"}' }));
      await page.reload();
      await status(page, before);
      await button(page, 'Look again').press('Enter');
      await page.waitForTimeout(150);
      assert.equal(await holding(page), 'Look again', `${answer}, again`);
      await page.unroute('**/api/release/candidate');
      if (leaves) await page.route('**/api/release/candidate', async (r: any) => { await page.waitForTimeout(300); await r.continue(); });
      await button(page, 'Look again').press('Enter');
      if (leaves) await page.getByRole('link', { name: 'Back to the draft' }).focus();
      await status(page, 'Waiting for approval');
      assert.equal(await holding(page), leaves ? 'Back to the draft' : 'Waiting for approval', answer);
      await page.unroute('**/api/release/candidate');
    }
  }
  await close();
});

test('Compare again hands the keyboard on when something else removes it', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await page.getByLabel(/Note for the reviewer/).fill('Kept');
  const { how, press } = await comparing(page);
  how.fail = true;
  await elsewhere('2027-05-01');
  await button(page, 'Compare again').waitFor({ timeout: 9000 });
  await button(page, 'Compare again').focus();
  how.fail = false;
  await elsewhere('2027-05-02');
  await button(page, 'Compare again').waitFor({ state: 'detached', timeout: 9000 });
  assert.equal(await holding(page), 'Send for approval', 'the list refreshed by itself');
  how.fail = true;
  await elsewhere('2027-05-03');
  await button(page, 'Compare again').waitFor({ timeout: 9000 });
  how.fail = false; how.denied = true;
  await press('Compare again');
  await page.getByText('You can’t compare with this destination.').waitFor();
  assert.equal(await holding(page), 'Try again', 'access ended');
  how.denied = false;
  await press('Try again');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  assert.equal(await page.getByRole('checkbox', { name: 'Description' }).isChecked(), false, 'ticks don’t outlive access');
  assert.equal(await page.getByLabel(/Note for the reviewer/).inputValue(), 'Kept', 'the note does');
  await close();
});

test('Try again keeps the keyboard until there is a list, then moves to it unless they left', async () => {
  const { page, close } = await open();
  const { how, press } = await comparing(page);
  how.fail = true;
  await page.getByRole('link', { name: 'Review changes' }).first().click();
  await button(page, 'Try again').waitFor();
  await press('Try again');
  assert.equal(await holding(page), 'Try again', 'failed again');
  assert.doesNotMatch(await page.getByRole('main').innerText(), /this list/, 'there is no list to be out of date');
  how.fail = false; how.wait = 700;
  await press('Try again');
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  assert.equal(await holding(page), 'Choose what goes in', 'worked, slowly');

  how.fail = true; how.wait = 0;
  await page.reload();
  await button(page, 'Try again').waitFor();
  how.fail = false; how.wait = 700;
  await press('Try again', () => page.getByRole('link', { name: 'Back to the draft' }).focus());
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  assert.equal(await holding(page), 'Back to the draft', 'worked after they moved on');
  await close();
});

test('Send keeps the keyboard while it works and when it is refused', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  let sent = 0;
  await page.route('**/api/release/freeze', async (r: any) => { sent++; await new Promise(go => setTimeout(go, 500)); await r.continue(); });
  await example('example/thread', { id: 'q9', recordId: 'tides', fieldId: 'summary', message: 'Which order do they hang in?' });
  await button(page, /^Send 1 change/).press('Enter');
  await page.waitForTimeout(150);
  assert.match(await holding(page), /^Making a fixed copy/);
  await page.keyboard.press('Enter'); await page.keyboard.press('Space');
  await page.locator('.wb-notice').getByText(/Which order/).first().waitFor();
  await page.waitForTimeout(150);
  assert.match(await holding(page), /^Send 1 change/, 'refused');
  assert.equal(sent, 1);
  await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  assert.equal(sent, 1, 'blocked now, so it does nothing');
  await close();
});

test('losing the list while writing the note leaves the keyboard on the reason', async () => {
  const { page, close } = await open();
  await toReview(page);
  const { how } = await comparing(page);
  how.denied = true;
  await page.getByLabel(/Note for the reviewer/).focus();
  await elsewhere('2027-05-01');
  await button(page, 'Try again').waitFor({ timeout: 9000 });
  assert.match(await holding(page), /^You can’t compare with this destination/);
  await close();
});

test('Find out keeps the keyboard until it is answered', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await page.route('**/api/release/operation', async (r: any) => { await new Promise(go => setTimeout(go, 300)); await r.abort().catch(() => {}); });
  await example('example/release-fault', { fault: 'stop-before-switch' });
  await button(page, 'Send 1 change for approval').click();
  await button(page, 'Find out').waitFor();
  const failed = page.waitForEvent('requestfailed');
  await button(page, 'Find out').press('Enter');
  await failed; await page.waitForTimeout(150);
  assert.equal(await holding(page), 'Find out', 'still unknown');
  await page.unroute('**/api/release/operation');
  await button(page, 'Find out').press('Enter');
  await page.getByText(/The copy wasn’t made/).waitFor();
  await page.waitForTimeout(150);
  assert.equal(await holding(page), 'Send for approval', 'answered');
  await close();
});

test('each tick that came off is named until it is dealt with, and so is a change with nothing to send', async () => {
  const { page, close } = await open();
  const notice = page.locator('.wb-notice').filter({ hasText: 'after you ticked' });
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  await page.getByRole('checkbox', { name: 'Cover image' }).check();
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'summary', value: 'Forty drawings.' });
  await notice.getByText(/Tides: Description/).waitFor({ timeout: 9000 });
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'cover', value: { ...(await example('api/draft/read', { draftId: 'tides' })).draft.body.cover, alt: 'Lines.' } });
  await notice.getByText(/Tides: Cover image/).waitFor({ timeout: 9000 });
  assert.match(await notice.innerText(), /Tides: Description/);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  assert.doesNotMatch(await notice.innerText(), /Description/);
  await page.evaluate(() => { location.hash = '#/review/tides/closes'; });
  await unfold(page);
  await page.getByText(/Closes has nothing to send/).waitFor();
  await elsewhere('2027-05-01');
  await page.getByRole('checkbox', { name: 'Closes' }).waitFor({ timeout: 9000 });
  assert.equal(await page.getByText(/nothing to send/).count(), 0, 'it does now');
  await close();
});

test('a question about the cover doesn’t hold up the date, but does hold up the cover', async () => {
  const { page, close } = await open();
  await toReview(page);
  await page.getByRole('checkbox', { name: 'Description' }).check();
  assert.equal(await button(page, 'Send 1 change for approval').isEnabled(), true);
  await page.getByRole('checkbox', { name: 'Cover image' }).check();
  await page.getByText(/whole drawing visible/).first().waitFor();
  assert.equal(await button(page, 'Send 2 changes for approval').isDisabled(), true);
  await close();
});

test('one press includes a whole entry, says whose work that is, and leaves what is blocked for a decision', async () => {
  const { page, errors, close } = await open();
  await example('example/edit', { actor: 'Jo', draftId: 'tides', fieldId: 'opens', value: '2027-02-12' });
  await example('example/edit', { actor: 'Ana', draftId: 'banks', fieldId: 'summary', value: 'Clay, willow and reed.' });
  await page.getByRole('link', { name: 'Review changes' }).first().click();
  const whole = (name: string) => page.getByRole('checkbox', { name, exact: true }), tides = whole('Everything in Tides'), send = (n: number) => button(page, `Send ${n} change${n === 1 ? '' : 's'} for approval`);
  await tides.waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 3, 'one for everything and one for each entry, with the changes folded away');
  await tides.press('Space');
  await send(2).waitFor(); // The cover has an open question, so it isn’t swept in.
  await page.getByRole('region', { name: 'Tides' }).getByText('2 of 3 changes go out').waitFor(); await page.getByText('Left out: Cover image by Tom.').waitFor();
  assert.deepEqual([await tides.isChecked(), await tides.evaluate((e: HTMLInputElement) => e.indeterminate)], [true, false], 'everything that can go is in');
  await page.locator('.wb-notice').getByText('This includes work by Ana: Description. Send it only if they’ve finished.').waitFor();
  await whole('Everything listed').press('Space'); await send(3).waitFor(); await shot(page, 'review-everything');
  await whole('Everything in Banks').press('Space'); await send(2).waitFor();

  // Each one can still be chosen by itself.
  await unfold(page); await page.getByRole('checkbox', { name: 'Description' }).first().uncheck();
  assert.equal(await tides.evaluate((e: HTMLInputElement) => e.indeterminate), true);
  assert.equal(await page.getByText('This includes work by').count(), 0);
  await send(1).click(); await status(page, 'Waiting for approval');
  assert.deepEqual((await example('api/release/candidate', { candidateId: 'c-1' })).candidate.included.map((i: any) => [i.fieldId, i.after]), [['opens', '2027-02-12']]);
  assert.deepEqual(errors, []);
  await close();
});

test('someone finds their own changes ticked, and a colleague’s left out by name', async () => {
  const { page, close } = await open();
  for (const [fieldId, value] of [['title', 'Tides and banks'], ['opens', '2027-02-12'], ['closes', '2027-04-11']]) await example('example/edit', { actor: 'Jo', draftId: 'tides', fieldId, value });
  await example('example/edit', { actor: 'Jo', draftId: 'banks', fieldId: 'title', value: 'Banks and beds' });
  await page.getByRole('link', { name: 'Review changes' }).first().click();
  await page.getByText('3 of 5 changes go out').waitFor();
  await page.getByText('Left out: Cover image by Tom and Description by Ana.').waitFor();
  assert.equal(await page.getByRole('checkbox', { name: 'Everything in Banks' }).isChecked(), false, 'not the entry they came from');
  assert.equal(await page.getByText('This includes work by').count(), 0);
  await shot(page, 'review-own');
  await button(page, 'Send 3 changes for approval').click(); await status(page, 'Waiting for approval');
  await close();
});

test('all of someone’s own changes are ticked when they come to Changes, whichever exhibition they are in', async () => {
  const { page, close } = await open();
  await example('example/edit', { actor: 'Jo', draftId: 'tides', fieldId: 'opens', value: '2027-02-12' });
  await example('example/edit', { actor: 'Jo', draftId: 'banks', fieldId: 'title', value: 'Banks and beds' });
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Changes', exact: true }).click();
  await page.getByText('Left out: Cover image by Tom and Description by Ana.').waitFor();
  assert.deepEqual(await Promise.all(['Tides', 'Banks'].map(n => page.getByRole('checkbox', { name: `Everything in ${n}` }).evaluate((e: any) => [e.checked, e.indeterminate]))), [[false, true], [true, false]]);
  assert.equal(await page.getByText('This includes work by').count(), 0); await shot(page, 'changes-all');
  await page.getByRole('checkbox', { name: 'Everything in Banks' }).uncheck(); await page.goBack(); await page.goForward();
  await button(page, 'Send 1 change for approval').waitFor(); // What was taken out stays out.
  await page.getByRole('checkbox', { name: 'Everything in Banks' }).check();
  await button(page, 'Send 2 changes for approval').click(); await status(page, 'Waiting for approval');
  assert.deepEqual((await example('api/release/candidate', { candidateId: 'c-1' })).candidate.included.map((i: any) => `${i.recordId}.${i.fieldId}`).sort(), ['banks.title', 'tides.opens']);
  await close();
});

test('ticks and the note are there after a look at the draft, and a correction made meanwhile goes too', async () => {
  const { page, close } = await open();
  await example('example/edit', { actor: 'Jo', draftId: 'tides', fieldId: 'opens', value: '2027-02-12' });
  await example('example/edit', { actor: 'Jo', draftId: 'tides', fieldId: 'title', value: 'Tides and banks' });
  await toReview(page);
  const box = (name: string) => page.getByRole('checkbox', { name, exact: true }), note = page.getByLabel(/Note for the reviewer/);
  await box('Title').uncheck(); await box('Description').check(); await note.fill('Before Friday, please.');
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await opens(page).fill('13 feb'); await page.keyboard.press('Enter'); await state(page, 'Saved');
  await toReview(page);
  assert.deepEqual([await box('Opens').isChecked(), await box('Title').isChecked(), await box('Description').isChecked(), await note.inputValue()], [true, false, true, 'Before Friday, please.']);
  await page.getByRole('table', { name: 'Changes in Tides' }).getByText('Sat 13 Feb 2027').waitFor();

  // Someone else’s change to something ticked is said, and has to be ticked again.
  await page.getByRole('link', { name: 'Back to the draft' }).click();
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'summary', value: 'Forty drawings.' });
  await toReview(page);
  await page.locator('.wb-notice').getByText(/changed in the draft after you ticked them.*Tides: Description/).waitFor();
  assert.deepEqual([await box('Opens').isChecked(), await box('Description').isChecked()], [true, false]);

  // Just one field means just that one, whatever was ticked there before.
  await page.getByRole('link', { name: 'Back to the draft' }).click(); await opens(page).click();
  await justThis(page, 'Opens'); await unfold(page); await box('Description').check();
  await page.getByRole('link', { name: 'Back to the draft' }).click(); await opens(page).click();
  await justThis(page, 'Opens'); await button(page, 'Send 1 change for approval').click(); await status(page, 'Waiting for approval');
  // Sending that leaves the wider review as it was. Once that is sent too, there is nothing left to come back to.
  await toReview(page);
  assert.equal(await note.inputValue(), 'Before Friday, please.');
  await button(page, 'Send 1 change for approval').click(); await status(page, 'Waiting for approval');
  await toReview(page);
  assert.equal(await note.inputValue(), '');
  await close();
});

test('an entry opens by itself when something in it needs a decision, and stays open once it has one', async () => {
  const { page, close } = await open();
  await example('example/edit', { actor: 'Ana', draftId: 'tides', fieldId: 'opens', value: '2027-02-19' });
  await release('2027-02-12', '1');
  await page.evaluate(() => { location.hash = '#/review/tides/opens'; });
  await page.getByRole('button', { name: /^Replace it with Fri 19 Feb 2027/ }).press('Space');
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => document.activeElement!.getAttribute('aria-pressed')), 'true', 'the keyboard is where it was');
  await button(page, 'Show changes in Tides').press('Enter');
  assert.equal(await page.getByRole('button', { name: /^Replace it with/ }).count(), 0);
  await button(page, 'Send 1 change for approval').click(); await status(page, 'Waiting for approval');
  await close();
});

test('a copy overtaken by another release can only be started again', async () => {
  const { page, close } = await open();
  await toCopy(page);
  await button(page, /^Approve/).click(); await status(page, 'Approved, not published');
  const first = page.url();
  // Another person releases the description while this copy waits.
  const { serving, differences } = await example('api/release/compare', { recordId: 'tides', destinationId: 'test' });
  const other = await example('api/release/freeze', { operationId: 'x1', destinationId: 'test', expectedGeneration: serving.generation, note: '', changes: differences.filter((d: any) => d.fieldId === 'summary').map((d: any) => ({ recordId: 'tides', fieldId: 'summary', value: d.draft })) });
  const { candidate } = await example('api/release/candidate', { candidateId: other.candidateId });
  await example('example/actor', { name: 'Kit' });
  // The site asks for someone who didn't contribute; Ana wrote the text and Kit prepared this copy, so use the rule for a solo owner.
  await example('example/independent', { on: false });
  const intent = { candidateId: candidate.id, digest: candidate.digest, destinationId: 'test', expectedGeneration: 1, policyVersion: candidate.policyVersion };
  assert.equal((await example('api/release/approve', { ...intent, operationId: 'x2' })).status, 'applied');
  assert.equal((await example('api/release/activate', { ...intent, operationId: 'x3' })).status, 'applied');

  await button(page, 'Publish to Test site').click();
  await page.getByRole('alert').getByText(/has moved on to t-2/).waitFor();
  await status(page, 'Out of date');
  assert.match(await visit('/exhibitions/tides'), /5 February/);
  await shot(page, 'out-of-date');
  await button(page, 'Start again from t-2').click();
  await page.getByRole('heading', { name: 'Choose what goes in' }).waitFor();
  await unfold(page);
  assert.equal(await page.getByRole('checkbox', { name: 'Opens' }).isChecked(), true);
  await button(page, 'Look at the copy before publishing').click(); // Kit may do it all alone by now.
  await status(page, 'Waiting for approval');
  assert.notEqual(page.url(), first);
  await close();
});

/** Kit, on a site that lets one person do every part, with a date of their own to send. */
async function alone(page: any) {
  await example('example/independent', { on: false }); await be(page, 'Kit');
  await opens(page).fill('12 feb'); await page.keyboard.press('Enter'); await state(page, 'Saved');
  await page.getByRole('link', { name: 'Review changes' }).first().click();
  await button(page, 'Publish 1 change to Test site').waitFor();
}

test('one person alone publishes with one press, and nobody else’s work goes with it', async () => {
  const { page, errors, close } = await open();
  await alone(page);
  await page.getByText('Left out: Cover image by Tom and Description by Ana.').waitFor();
  assert.equal(await button(page, /for approval$/).count(), 0);
  const whole = page.getByRole('checkbox', { name: 'Everything in Tides', exact: true });
  await whole.click(); await whole.uncheck(); await page.getByText('Choose at least one change.', { exact: true }).waitFor(); // The reason, in place of what it would do.
  await unfold(page); await page.getByRole('checkbox', { name: 'Opens', exact: true }).check();
  await page.getByText(/^This makes a fixed copy built on t-1, records your approval of it, and publishes exactly that copy\.$/).waitFor();
  await shot(page, 'publish-alone');
  await button(page, 'Publish 1 change to Test site').press('Enter');
  await status(page, 'Published and checked');
  assert.match(await holding(page), /^Published and checked/, 'the keyboard is at the result');
  await page.getByText(/^Kit approved this exact copy for Test site/).waitFor();
  assert.match(await visit('/exhibitions/tides'), /12 February/);
  assert.match(await visit('/exhibitions/tides'), /one for each day of a spring/, 'Ana’s description stays behind');
  assert.deepEqual(errors, []);
  await close();
});

test('one person alone can look at the copy first, and including a colleague’s work names them', async () => {
  const { page, close } = await open();
  await alone(page);
  await page.getByRole('checkbox', { name: 'Everything in Tides', exact: true }).check();
  await page.locator('.wb-notice').getByText(/^This includes work by .*Ana.*Publish it only if they’ve finished\.$/).waitFor();
  await button(page, 'Look at the copy before publishing').click();
  await status(page, 'Waiting for approval');
  assert.match(await visit('/exhibitions/tides'), /5 February/);
  await page.reload(); await status(page, 'Waiting for approval');
  await close();
});

test('a copy started again shows what it sends in place of the draft’s value', async () => {
  const { page, close } = await open();
  await example('example/edit', { actor: 'Jo', draftId: 'tides', fieldId: 'opens', value: '2027-02-26' });
  await page.evaluate(() => { location.hash = '#/review/tides/opens'; });
  await button(page, 'Show changes in Tides').click();
  await other(page, 'Opens');
  await page.getByRole('textbox', { name: 'Opens to send out' }).fill('12 feb'); await page.keyboard.press('Enter');
  await button(page, 'Send 1 change for approval').click(); await status(page, 'Waiting for approval');
  await release('2027-02-19', '1');
  await page.reload(); await button(page, 'Start again from t-2').click();
  await page.getByText('Not as in the draft: Opens.').waitFor();
  await page.getByRole('table', { name: 'Changes in Tides' }).getByText('Going out: Fri 12 Feb 2027').waitFor(); // Open already, without being asked.
  await close();
});

test('a lost answer after Publish is looked up and carries on, but one found later waits for the person', async () => {
  const { page, close } = await open();
  await alone(page);
  await example('example/release-fault', { fault: 'lose-reply' });
  await button(page, 'Publish 1 change to Test site').click();
  await status(page, 'Published and checked');

  await page.goBack(); await page.getByRole('link', { name: 'Back to the draft' }).click();
  await opens(page).fill('13 feb'); await page.keyboard.press('Enter'); await state(page, 'Saved');
  await page.getByRole('link', { name: 'Review changes' }).first().click();
  await example('example/release-fault', { fault: 'lose-reply' });
  await page.route('**/api/release/operation', (r: any) => r.abort());
  await button(page, 'Publish 1 change to Test site').click();
  await page.locator('.wb-notice').getByText('so the copy may or may not have been made. Nothing has been published.').waitFor();
  await page.unroute('**/api/release/operation');
  await button(page, 'Find out').click();
  await status(page, 'Waiting for approval');
  assert.match(await visit('/exhibitions/tides'), /12 February/);
  await close();
});

for (const width of [390, 320]) {
  test(`review and release fit ${width}px`, async () => {
    const { page, frame, close } = await open({ width, height: 844 }, { hasTouch: true, isMobile: true });
    await frame.locator('[data-wb-occurrence^="dates:"]').tap();
    await opens(page).fill('12 feb'); await page.keyboard.press('Enter');
    await state(page, 'Saved');
    await justThis(page, 'Opens');
    const fits = async () => assert.ok(await page.evaluate(() => { const c = document.querySelector('.wb-scroll, .wb-body')!; return document.documentElement.scrollWidth <= innerWidth && c.scrollWidth <= c.clientWidth; }));
    await button(page, 'Send 1 change for approval').scrollIntoViewIfNeeded();
    await fits(); await shot(page, `review-${width}`);
    await unfold(page); await fits();
    await button(page, 'Send 1 change for approval').tap(); await status(page, 'Waiting for approval');
    await be(page, 'Kit');
    await button(page, /^Approve/).tap();
    await status(page, 'Approved, not published');
    await fits(); await shot(page, `copy-${width}`);
    await close();
  });
}

for (const width of [1280, 390, 320]) test(`at ${width}px, ticking, approving and publishing push nothing, and a second press on Approve doesn’t publish`, async () => {
  const { page, close } = await open({ width, height: 844 });
  /** What went up or down of the rows and parts. What is at the end of a row may change its width there. */
  const pushed = async (act: () => Promise<unknown>) => (await moved(page, act)).filter(m => /^(section|div\.wb-setting|div\.wb-ticked|input|h2)/.test(m)).filter(m => { const [from, to] = m.match(/(?<=,)\d+(?= \d+×)/g)!; return from !== to; });
  await page.evaluate(() => { location.hash = '#/review/tides'; });
  const whole = page.getByRole('checkbox', { name: 'Everything in Tides', exact: true }); await whole.waitFor(); await unfold(page);
  const one = page.getByRole('checkbox', { name: 'Description', exact: true });
  for (const act of [() => one.click(), () => one.click(), () => whole.click()]) assert.deepEqual(await pushed(act), []);
  await button(page, 'Send 1 change for approval').click(); await status(page, 'Waiting for approval'); await be(page, 'Kit');
  const approve = button(page, 'Approve this copy for Test site'); await approve.waitFor(); const at = (await approve.boundingBox())!;
  assert.deepEqual(await pushed(async () => { await approve.click(); await status(page, 'Approved, not published'); }), []);
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2); await page.waitForTimeout(300);
  await status(page, 'Approved, not published');
  assert.deepEqual(await pushed(async () => { await button(page, 'Publish to Test site').click(); await status(page, 'Published and checked'); }), []);
  await close();
});
