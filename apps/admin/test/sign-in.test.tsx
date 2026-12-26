import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SignIn, submitSignIn } from '../connected/sign-in.tsx';

test('ordinary sign-in labels the optional code and explains setup and lost access', () => {
  const html = renderToStaticMarkup(<SignIn note="" what="" onIn={() => {}} />);
  const input = html.match(/<label>Authenticator code(<input[^>]+>)/)?.[1];
  assert.ok(input);
  for (const attr of ['type="text"', 'inputMode="numeric"', 'autoComplete="one-time-code"', 'pattern="[0-9]{6}"', 'aria-describedby="code-help"'])
    assert.ok(input.includes(attr), attr);
  assert.doesNotMatch(input, /required|value=/);
  assert.match(html, /id="code-help".*leave this blank/);
  assert.match(html, /Lost your authenticator\?/);
  assert.match(html, /They check that it’s you/);
});

function attempt(value: string, status = 200) {
  const fields: Record<string, { value: string }> = {
    email: { value: 'jo@example.test' }, password: { value: 'synthetic' }, authenticator: { value },
  };
  const form = { elements: { namedItem: (name: string) => fields[name] } } as unknown as HTMLFormElement;
  const calls: unknown[] = [];
  const result = submitSignIn(form, async (path, init) => {
    calls.push([path, init?.method, init?.credentials, init?.cache, JSON.parse(String(init?.body))]);
    return new Response(null, { status });
  });
  assert.equal(fields.authenticator!.value, '');
  assert.equal(result.withCode, value !== '');
  return { calls, pending: result.pending };
}

test('the form preserves leading zeros, never retries without proof and omits blank codes', async () => {
  const ordinary = { email: 'jo@example.test', password: 'synthetic' };
  for (const [code, status, outcome] of [['', 200, 'in'], ['001234', 200, 'in'], ['001234', 401, 'refused'],
    ['001234', 429, 'wait'], ['001234', 500, 'unknown']] as const) {
    const { calls, pending } = attempt(code, status);
    assert.equal(await pending, outcome);
    assert.deepEqual(calls, [['/api/auth/sign-in/email', 'POST', 'same-origin', 'no-store',
      code ? { ...ordinary, authenticator: code } : ordinary]]);
  }
});

test('malformed codes cannot be sent even without browser validation', async () => {
  for (const code of ['12345', '1234567', '12 345', 'abcdef', '１２３４５６']) {
    const { calls, pending } = attempt(code);
    assert.equal(await pending, 'refused');
    assert.deepEqual(calls, []);
  }
});
