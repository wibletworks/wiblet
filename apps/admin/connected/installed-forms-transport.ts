// One transport per route and authorization revision. The screen owns invalidation,
// including removal of an answer which has already reached the DOM.
type Send = (path: string, init: RequestInit) => Promise<Response>;
const fail = (): never => { throw new Error('Unavailable'); };
export function installedFormsTransport(revision: string, current: () => boolean, lost: () => void,
  send: Send = (path, init) => fetch(path, init)) {
  async function read(request: string, signal: AbortSignal): Promise<string> {
    const stop = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    const live = () => !stop.aborted && current();
    let response: Response | undefined;
    try {
      if (!live() || !/^[a-f0-9]{64}$/.test(revision) || new TextEncoder().encode(request).length > 2048) return fail();
      response = await send('/api/plugins/forms/read', {
        method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
        redirect: 'error', headers: { 'content-type': 'application/json', 'x-forms-revision': revision }, body: request, signal: stop,
      });
      if (!live() || response.redirected) return fail();
      if (response.status === 401) { lost(); return fail(); }
      const h = response.headers;
      if (response.status !== 200 || !response.body ||
        !/^application\/json(?:;\s*charset=utf-8)?$/i.test(h.get('content-type') ?? '') ||
        !h.get('cache-control')?.split(',').some(value => value.trim().toLowerCase() === 'no-store')) return fail();
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      let text = '', bytes = 0;
      // Cancel a pending body read on navigation even if no further chunk arrives.
      const cancel = () => { void reader.cancel().catch(() => {}); };
      stop.addEventListener('abort', cancel, { once: true });
      try {
        for (;;) {
          const part = await reader.read();
          if (!live()) return fail();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 131072) return fail();
          text += decoder.decode(part.value, { stream: true });
        }
        text += decoder.decode();
        const reply = JSON.parse(text);
        if (!live() || JSON.stringify(reply) !== text || reply?.status !== 'ok') return fail();
        return text;
      } finally {
        stop.removeEventListener('abort', cancel);
        reader.releaseLock();
      }
    } catch {
      void response?.body?.cancel().catch(() => {});
      return fail();
    }
  }
  return { current, read };
}
