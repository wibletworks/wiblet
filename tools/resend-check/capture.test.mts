import assert from 'node:assert/strict';
import test from 'node:test';
import { captureLab } from './capture.mts';

test('configuration, explicit selection and a local Test capture keep delivery off', async () => {
  const lab = captureLab('test');
  const base = { v: 1, status: 'ok', stage: 'test', service: 'email.transactional', major: 1,
    provider: 'Resend', configured: false, selected: false, delivery: 'off' };
  assert.deepEqual(lab.status('owner'), base);
  assert.equal(lab.change('owner', 1, 'select'), false);
  assert.equal(lab.change('owner', 1, 'configure'), true);
  assert.deepEqual(lab.status('owner'), { ...base, configured: true });
  assert.equal(await lab.test('owner', 2, 'before'), 'off');
  assert.equal(lab.change('owner', 2, 'select'), true);
  assert.deepEqual(lab.status('owner'), { ...base, configured: true, selected: true });
  assert.equal(await lab.test('owner', 3, 'before'), 'off');
  assert.deepEqual(await Promise.all([lab.test('owner', 3, 'one'), lab.test('owner', 3, 'one')]), ['captured', 'pending']);
  assert.equal(await lab.test('owner', 3, 'one'), 'captured');
  const message = { from: 'hello@example.invalid', to: ['desk@example.invalid'],
    subject: '[test] New enquiry', text: '[test] A new enquiry is ready to read in Wiblet.' };
  assert.deepEqual(lab.captures('owner'), [message]);
  lab.captures('owner')[0].to = [];
  assert.deepEqual(lab.captures('owner'), [message]);
  assert.deepEqual(lab.captures('editor'), []);
});

test('revocation wins in the preparation gap even if the same choice is restored', async () => {
  const lab = captureLab('test');
  lab.change('owner', 1, 'configure');
  lab.change('owner', 2, 'select');
  const pending = lab.test('owner', 3, 'paused');
  assert.equal(lab.change('owner', 3, 'revoke'), true);
  assert.equal(lab.change('owner', 3, 'select'), false);
  assert.equal(lab.change('owner', 4, 'select'), true);
  assert.equal(await pending, 'held');
  assert.equal(await lab.test('owner', 5, 'paused'), 'held');
  assert.equal(await lab.test('owner', 3, 'stale'), 'denied');
  assert.deepEqual(lab.captures('owner'), []);
  assert.equal(await lab.test('owner', 5, 'new'), 'captured');
  assert.equal(lab.change('owner', 5, 'clear'), true);
  assert.equal(await lab.test('owner', 6, 'new'), 'captured');
  assert.equal(lab.captures('owner').length, 1);
});

test('stage and owner restrictions precede deduplication and no arbitrary content is accepted', async () => {
  for (const stage of ['dev', 'production'] as const) {
    const lab = captureLab(stage);
    assert.equal(lab.change('owner', 1, 'configure'), false);
    assert.equal(await lab.test('owner', 1, 'one'), 'denied');
    assert.deepEqual(lab.captures('owner'), []);
  }
  const lab = captureLab('test');
  assert.deepEqual(lab.status('editor'), { v: 1, status: 'denied' });
  assert.equal(lab.revision('editor'), undefined);
  assert.equal(lab.change('editor', 1, 'configure'), false);
  assert.equal(await lab.test('editor', 1, 'one'), 'denied');
  assert.equal(await lab.test('owner', 1, 'mail@example.invalid'), 'denied');
  lab.change('owner', 1, 'configure');
  lab.change('owner', 2, 'select');
  for (let n = 0; n < 30; n++) assert.equal(await lab.test('owner', 3, String(n)), 'captured');
  assert.equal(await lab.test('owner', 3, 'overflow'), 'full');
  assert.equal(lab.captures('owner').length, 30);
});

test('status hides mismatched evidence, inspector errors and a concurrent owner change', () => {
  const unavailable = { v: 1, status: 'unavailable' };
  for (const inspect of [() => ({ status: 'ok', extra: 'unexpected' }), () => { throw Error('internal'); }])
    assert.deepEqual(captureLab('test', inspect).status('owner'), unavailable);
  const stale = captureLab('test').status('owner');
  const lab = captureLab('test', () => { lab.change('owner', 1, 'configure'); return stale; });
  assert.deepEqual(lab.status('owner'), unavailable);
});
