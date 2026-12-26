import test from 'node:test';
import assert from 'node:assert/strict';
import { formsRoot, formsAt, installedFormsSlot } from '../connected/installed-forms-slot.ts';

test('recognize only canonical installed Test Forms routes including selected entries', () => {
  for (const address of [formsRoot, '#/plugins/forms/one/question?stage=test',
    '#/plugins/forms/one/question?open=00000000-0000-4000-8000-000000000001&stage=test']) assert.ok(formsAt(address));
  for (const address of [undefined, '#/plugins/forms', '#/plugins/forms?stage=dev', '#/plugins/forms?stage=test/foo',
    '#/plugins/forms/one/question?stage=production', '#/plugins/forms/one/question?stage=test&stage=test',
    '#/plugins/forms/one/question?open=bad&stage=test', '#/plugins/other?stage=test']) assert.ok(!formsAt(address));
});

test('no sidebar during discovery, after withdrawal or with a denied menu', async () => {
  const signal = new AbortController();
  const actor = { actor: 'owner', revision: 'a'.repeat(64), withdrawn: signal.signal, current: () => true, lost: assert.fail };
  let answer!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { answer = resolve; });
  const slot = installedFormsSlot(actor, async () => pending);
  assert.equal(slot.get(), null);
  let changed = 0;
  slot.subscribe(() => changed++);
  signal.abort();
  assert.equal(changed, 1);
  answer(new Response(null, { status: 401 }));
  await slot.ready;
  assert.equal(slot.get(), null);
  assert.equal(changed, 1);
  let sent = 0;
  await installedFormsSlot(actor, async () => { sent++; throw Error(); }).ready;
  assert.equal(sent, 0);
  const denied = installedFormsSlot({ ...actor, withdrawn: new AbortController().signal }, async () => new Response(null, { status: 403 }));
  await denied.ready;
  assert.equal(denied.get(), null);
});

test('advertise only after valid discovery and clear a displayed grant on withdrawal', async () => {
  const items = ['enquiry', 'question'].map(thing => ({ page: 'one', thing, label: thing,
    read: { id: 'forms.read', version: 1, right: 'read', available: true }, actions: [],
    tabs: ['new'], tabDetails: [{ id: 'new', label: 'New', tone: 'busy' }] }));
  const menu = { v: 1, status: 'ok', plugin: 'forms', title: 'Forms', icon: 'form', place: 'visitors',
    stage: { at: 'test', of: ['test'] }, settings: false, things: { one: 'form', many: 'Forms' }, groups: [{ items }] };
  const headers = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
  for (const cause of ['withdraw', 'denied', 'expired']) {
    const grant = new AbortController();
    let calls = 0, lost = 0;
    const access = { actor: 'reader', revision: 'b'.repeat(64), withdrawn: grant.signal, current: () => true, lost: () => lost++ };
    const slot = installedFormsSlot(access, async (_, init) => {
      assert.equal(new Headers(init.headers).get('x-forms-revision'), access.revision);
      if (++calls === 1) return new Response(JSON.stringify(menu), { headers });
      return new Response('{"v":1,"status":"denied"}', { status: cause === 'expired' ? 401 : 200, headers });
    });
    assert.equal(slot.get(), null);
    await slot.ready;
    const host = slot.get()!;
    assert.ok(host?.current());
    if (cause === 'withdraw') grant.abort();
    else await assert.rejects(host.read('{"v":1,"action":"menu","stage":"test"}', new AbortController().signal));
    assert.equal(slot.get(), null);
    assert.ok(host.withdrawn.aborted);
    assert.equal(lost, cause === 'expired' ? 1 : 0);
  }
});
