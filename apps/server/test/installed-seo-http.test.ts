import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { installedSeoRequest } from '../src/serve.ts';
import { SignedOut } from '../src/database.ts';
import { SEO_BODY } from '../src/seo/human-pages.ts';

const origin = 'https://localhost:8443', revision = 'b'.repeat(64);
const owner = { id: 'current', actor: 'kit', name: 'Kit' };
const identity = { async current(headers: Headers) { return headers.get('cookie') === 'id=current' ? owner : null; } };
function request(url: string, changed: Record<string, string[]> = {}, body = Buffer.from('{}'), method = 'POST') {
  return Object.assign(Readable.from([body]), { url, method, headersDistinct: {
    origin: [origin], cookie: ['id=current'], 'content-type': ['application/json'], 'x-seo-revision': [revision], ...changed
  } }) as unknown as IncomingMessage;
}

test('all five human Test SEO actions carry the actual session and revision separately from the input', async () => {
  for (const path of ['/api/release/seo-pages', '/api/seo/audit', '/api/seo/inspect', '/api/seo/edit', '/api/seo/site-audit']) {
    const input = { actor: 'other', sponsor: 'other', release: 'other' };
    const result = await installedSeoRequest(request(path, {}, Buffer.from(JSON.stringify(input))), identity, {
      async answer(session, target, stamp, payload) {
        assert.equal(session, owner); assert.equal(target, path); assert.equal(stamp, revision);
        assert.deepEqual(payload, input);
        return { ok: true };
      }
    }, origin);
    assert.deepEqual(result, { status: 200, answer: { ok: true } });
  }
});

test('ambiguous headers, alternate targets, invalid and oversized bodies never reach an action', async () => {
  const path = '/api/seo/edit';
  const send = (req: IncomingMessage) => installedSeoRequest(req, identity, { async answer() { assert.fail(); } }, origin);
  for (const req of [request(path + '?x'), request('/api/release/seo'), request(path, {}, undefined, 'GET'),
    request(path, { authorization: ['Bearer x'] }), request(path, { cookie: ['id=current', 'id=other'] }),
    request(path, { 'content-encoding': ['gzip'] }), request(path, { origin: ['https://other.test'] }),
    request(path, { 'x-seo-revision': [revision, revision] }), request(path, { 'x-seo-revision': ['bad'] }),
    request(path, { 'content-type': ['text/plain'] })]) assert.equal((await send(req)).status, 403);
  assert.equal((await send(request(path, {}, Buffer.alloc(SEO_BODY + 1)))).status, 413);
  assert.equal((await send(request(path, {}, Buffer.from([34, 255, 34])))).status, 400);
  await assert.rejects(send(request(path, { cookie: ['id=old'] })), SignedOut);
});

test('withdrawal stays denied and uncertain failures reach the server error boundary', async () => {
  const send = (answer: () => Promise<undefined>) => installedSeoRequest(request('/api/seo/inspect'), identity, { answer }, origin);
  assert.equal((await send(async () => undefined)).status, 403);
  await assert.rejects(send(async () => { throw Error('unavailable'); }), /unavailable/);
});
