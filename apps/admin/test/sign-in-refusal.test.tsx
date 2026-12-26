import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pause, root } from './least-dom.ts';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { SignIn } from '../connected/sign-in.tsx';

test('a refused sign-in gives the ordinary alert unless the person entered a code', async t => {
  const page = root();
  let submit: EventListener | undefined;
  Object.assign(page, { addEventListener(type: string, listener: EventListener, capture?: boolean) {
    if (type === 'submit' && !capture) submit = listener;
  } });
  const view = createRoot(page);
  t.after(() => view.unmount());
  const send = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }));
  flushSync(() => view.render(<SignIn note="" what="" onIn={() => assert.fail('refused')} />));
  const form = page.find('form')!;
  const fields = { email: { value: 'jo@example.test' }, password: { value: 'synthetic' }, authenticator: { value: '' } };
  Object.assign(form, { elements: { namedItem: (name: keyof typeof fields) => fields[name] } });
  for (const [code, message] of [
    ['', 'That email and password don’t match an account.'],
    ['001234', 'Check your email and password. Try a fresh code.'],
  ] as const) {
    fields.authenticator.value = code;
    submit!({ type: 'submit', target: form, preventDefault() {} } as unknown as Event);
    const alert = () => page.find('p', 'role', 'alert')?.textContent;
    for (let i = 0; i < 30 && alert() !== message; i++) await pause();
    assert.equal(alert(), message);
    assert.match(page.find('p', 'id', 'code-help')!.textContent, /must enter its current six digits/);
    assert.equal(fields.authenticator.value, '');
  }
  assert.equal(send.mock.callCount(), 2);
});
