import test from 'node:test';
import assert from 'node:assert/strict';
import { installedFormsTransport } from '../connected/installed-forms-transport.ts';

const headers = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
const revision = 'c'.repeat(64);
const menu = '{"v":1,"stage":"test","action":"menu"}';
const signal = new AbortController().signal;

test('fixed same-origin cookie request and strict compact UTF-8 across chunks', async () => {
  const wire = '{"status":"ok","label":"Qué"}', bytes = new TextEncoder().encode(wire);
  const host = installedFormsTransport(revision, () => true, assert.fail, async (path, init) => {
    assert.equal(path, '/api/plugins/forms/read');
    assert.deepEqual({ ...init, signal: undefined }, { body: menu, signal: undefined, method: 'POST',
      credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { 'content-type': 'application/json', 'x-forms-revision': revision } });
    return new Response(new ReadableStream({ start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    } }), { headers });
  });
  assert.equal(await host.read(menu, signal), wire);
});

test('reject cacheable, redirected, malformed, oversized, non-JSON and stale replies without exposing text', async () => {
  let lost = 0, active = true;
  const redirected = Object.defineProperty(new Response('{}', { headers }), 'redirected', { value: true });
  for (const response of [redirected, new Response('{}', { headers: { 'content-type': 'application/json' } }),
    new Response('{}', { headers: { 'cache-control': 'no-store' } }),
    new Response('{"private":0,"private":1}', { headers }), new Response(Uint8Array.of(34, 255, 34), { headers }),
    new Response(JSON.stringify('é'.repeat(65536)), { headers }), new Response('{}', { headers, status: 401 }),
    new Response('{}', { headers, status: 403 })]) {
    const host = installedFormsTransport(revision, () => active, () => lost++, async () => response);
    await assert.rejects(host.read(menu, signal), /^Error: Unavailable$/);
  }
  const stale = installedFormsTransport(revision, () => active, () => lost++, async () => {
    active = false;
    return new Response('{}', { headers, status: 401 });
  });
  await assert.rejects(stale.read(menu, signal), /Unavailable/);
  assert.equal(lost, 1);
});

test('abort during streaming cancels the pending body and discards partial data', async () => {
  let cancelled = false;
  const abort = new AbortController();
  const host = installedFormsTransport(revision, () => true, assert.fail, async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{}')); },
    cancel() { cancelled = true; },
  }), { headers }));
  const reading = host.read(menu, abort.signal);
  await new Promise(resolve => setImmediate(resolve));
  abort.abort();
  await assert.rejects(reading, /Unavailable/);
  assert.equal(cancelled, true);
});
