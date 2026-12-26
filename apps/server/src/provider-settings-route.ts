// Mount only in the Test owner router, before request body parsing.
import { providerSession, providerActions } from './provider-settings.ts';

export function providerSettingsRoute(...args: Parameters<typeof providerSession>) {
  const session = providerSession(...args);
  const origin = args[2];
  const headers = { 'cache-control': 'no-store' };
  return async (request: Request) => {
    if (!providerActions.some(action => request.url === origin + '/api/plugins/email/' + action)) return;
    try {
      if (request.method !== 'POST' || request.headers.get('origin') !== origin ||
          request.headers.has('authorization') || request.headers.has('content-encoding') ||
          request.headers.get('content-type') !== 'application/json' || !request.body ||
          request.signal.aborted) throw Error();
      const reader = request.body.getReader();
      const bytes = Buffer.alloc(192);
      let count = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (count + value.length > bytes.length) {
            void reader.cancel().catch(() => {});
            throw Error();
          }
          bytes.set(value, count);
          count += value.length;
        }
      } finally { reader.releaseLock(); }
      const wire = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, count));
      return Response.json(await session(request, wire), { headers });
    } catch {
      return Response.json({ status: 'unavailable' }, { status: 403, headers });
    }
  };
}
