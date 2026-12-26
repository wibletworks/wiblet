import test from 'node:test';
import assert from 'node:assert/strict';
import { seoTransport } from '../connected/seo-transport.ts';

const asked = { installation: 'i-1', site: 's-1', workspace: 'main', stage: 'test', destination: 'test', release: 't-3', limit: 20, cursor: null } as const;
const json = (value: unknown, status = 200, type = 'application/json') => new Response(JSON.stringify(value), { status, headers: { 'content-type': type } });
const over = (send: () => Promise<Response>) => {
  const seen = { sent: 0, lost: 0, refused: 0 }, stop = new AbortController();
  return { seen, stop, link: seoTransport({ revision: 'b'.repeat(64), withdrawn: stop.signal, lost: () => seen.lost++, refused: () => seen.refused++, send: () => { seen.sent++; return send(); } }) };
};

test('each question goes to its own address with the revision, and its answer comes back whole', async () => {
  const sent: [string, RequestInit][] = [];
  const link = seoTransport({ revision: 'b'.repeat(64), withdrawn: new AbortController().signal, lost: assert.fail, refused: assert.fail, send: async (path, init) => { sent.push([path, init]); return json({ status: 'conflict' }); } });
  for (const what of ['pages', 'audit', 'inspect', 'edit', 'siteAudit'] as const) assert.deepEqual(await link[what](asked as never), { status: 'conflict' });
  assert.deepEqual(sent.map(([path]) => path), ['/api/release/seo-pages', '/api/seo/audit', '/api/seo/inspect', '/api/seo/edit', '/api/seo/site-audit']);
  for (const [, init] of sent) {
    assert.equal(new Headers(init.headers).get('x-seo-revision'), 'b'.repeat(64)); assert.equal(init.body, JSON.stringify(asked));
    assert.deepEqual([init.method, init.mode, init.credentials, init.cache, init.redirect], ['POST', 'same-origin', 'same-origin', 'no-store', 'error']);
  }
});

test('a session that is over and a refusal are told apart, and nothing is sent twice', async () => {
  for (const [status, lost, refused] of [[401, 1, 0], [403, 0, 1], [500, 0, 0]] as const) {
    const { link, seen } = over(async () => json({ status: 'ok' }, status));
    await assert.rejects(link.edit({} as never)); assert.deepEqual(seen, { sent: 1, lost, refused });
  }
});

test('an answer that isn’t one is no answer', async () => {
  for (const r of [() => json(null), () => json({ status: 'fine' }), () => json({ status: 'ok' }, 200, 'text/html'), () => new Response('{', { headers: { 'content-type': 'application/json' } }), () => new Response(new Uint8Array([0xff]), { headers: { 'content-type': 'application/json' } })])
    await assert.rejects(over(async () => r()).link.pages(asked));
});

test('nothing is sent or given back once it is withdrawn', async () => {
  let answer!: (r: Response) => void;
  const { link, stop, seen } = over(() => new Promise(ok => { answer = ok; })), late = link.pages(asked);
  stop.abort(); answer(json({ status: 'ok' })); await assert.rejects(late);
  await assert.rejects(link.pages(asked)); assert.equal(seen.sent, 1);
});
