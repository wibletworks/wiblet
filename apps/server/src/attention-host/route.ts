// The review queue for signed-in people. Mount only in the Test owner router, before anything reads the body.
import type { View } from '../../../../internal/operations/attention.ts';
import { alias, type operator } from '../attention/queue.ts';

export type Desk = {
  /** The bounded page that `inbox` gives for this person. */
  list(): Promise<View[] | null>;
  /** One resource, through `operator`. The desk decides which, never the browser. */
  review(resource: string): ReturnType<typeof operator> | null;
};
const PATH = '/api/reviews/', actions = ['status', 'request', 'acknowledge', 'handled'] as const;
const LIMIT = 256;

async function body(request: Request): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body!) {
    if ((size += chunk.length) > LIMIT) throw Error('Too long');
    chunks.push(chunk);
  }
  const sent = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks)));
  if (!sent || typeof sent !== 'object' || Array.isArray(sent)) throw Error('Not an object');
  return sent;
}

/** `open` checks this request's own session and answers `null` without one. Every refusal looks alike: a hidden review, a
 * withdrawn right, a lost race and a failed store are one answer, and the browser's next step for each is to look again. */
export function reviewRoute(origin: string, open: (request: Request) => Promise<Desk | null>) {
  const headers = { 'cache-control': 'private, no-store' };
  return async (request: Request): Promise<Response | undefined> => {
    if (!request.url.startsWith(origin + PATH)) return;
    const name = request.url.slice((origin + PATH).length), action = actions.find(a => a === name);
    if (name !== 'list' && !action) return;
    try {
      if (request.method !== 'POST' || request.headers.get('origin') !== origin || request.headers.has('authorization') ||
          request.headers.has('content-encoding') || request.headers.get('content-type') !== 'application/json' || !request.body) throw Error('Not ours');
      const desk = await open(request);
      if (!desk) throw Error('Signed out');
      const sent = await body(request);
      if (!action) {
        const reviews = Object.keys(sent).length ? null : await desk.list();
        if (reviews) return Response.json({ status: 'ok', reviews }, { headers });
      } else if (alias(sent.resource)) {
        // A status names its resource only here. A change repeats it in the command, and the queue compares the two.
        const { resource, ...rest } = sent;
        const review = await desk.review(resource)?.(action, action === 'status' ? rest : sent);
        if (review) return Response.json({ status: 'ok', review }, { headers });
      }
    } catch {}
    return Response.json({ status: 'unavailable' }, { status: 403, headers });
  };
}
