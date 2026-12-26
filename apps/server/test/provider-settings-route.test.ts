import test from 'node:test';
import assert from 'node:assert/strict';
import { settingsKit } from './provider-settings-kit.ts';

test('bounded Test settings mount authenticates and consumes the original body', async () => {
  const { route, state, audit } = settingsKit();
  const origin = 'https://admin.invalid';
  const call = (action: string, body: string, extra = {}) => route(new Request(origin + '/api/plugins/email/' + action,
    { method: 'POST', body, headers: { origin, 'content-type': 'application/json', ...extra } }));
  const input = '{"stage":"test"}';
  assert.equal(await call('other', input), undefined);
  for (const response of [await call('status', input.padEnd(193)), await call('status', input, { authorization: '' }),
    await call('status', input, { origin: 'https://other.invalid' }), await call('status', '{"stage":"production"}')]) {
    assert.equal(response?.status, 403);
    assert.equal(response?.headers.get('cache-control'), 'no-store');
  }
  assert.equal(audit.length, 0);
  let expected: string | undefined;
  for (const action of ['status', 'configure', 'select', 'withdraw']) {
    const response = await call(action, JSON.stringify({ stage: 'test', expected }));
    assert.equal(response?.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const result = await response.json() as Record<string, string | boolean>;
    assert.equal(result.provider, 'resend');
    assert.equal(result.delivery, 'off');
    assert.equal(result.selected, action === 'select');
    expected = String(result.revision);
  }
  state.owner = false;
  assert.equal((await call('status', input))?.status, 403);
});
